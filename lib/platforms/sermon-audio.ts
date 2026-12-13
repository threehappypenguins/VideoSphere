import {
  isAllowedDraftThumbnailContentType,
  MAX_DRAFT_THUMBNAIL_BYTES,
} from '@/lib/draft-thumbnail';
import { formatSermonAudioLocalDate } from '@/lib/platforms/sermon-audio-event-types';
import { buildSermonAudioSocialSharingSettings } from '@/lib/platforms/sermon-audio-cross-publish';
import {
  SERMONAUDIO_API_BASE,
  resolveSermonAudioUploadUrl,
  sermonAudioJsonHeaders,
} from '@/lib/platforms/sermon-audio-http';
import {
  shouldUseSermonAudioS3Multipart,
  uploadSermonAudioVideoViaS3,
} from '@/lib/platforms/sermon-audio-s3-upload';
import { getObjectWebStream } from '@/lib/r2';
import { messageFromThrown } from '@/lib/utils/error-message';
import type {
  PlatformUploadError,
  PlatformUploadMetadata,
  PlatformUploadResult,
  PlatformUploadTokens,
} from '@/lib/platforms/types';
import type { SermonAudioCrossPublishSettings } from '@/types';

const SERMONAUDIO_SERMONS_URL = `${SERMONAUDIO_API_BASE}/v2/node/sermons`;
const SERMONAUDIO_MEDIA_URL = `${SERMONAUDIO_API_BASE}/v2/media`;

/** Far-future expiry for SermonAudio API keys (they do not expire). */
export const SERMONAUDIO_TOKEN_EXPIRY = '9999-12-31T00:00:00.000Z';

/** Default delay between SermonAudio processing polls (30 seconds). */
export const SERMONAUDIO_PROCESSING_POLL_INTERVAL_MS = 30_000;

/**
 * Default maximum SermonAudio processing poll attempts (360 × 30s ≈ 3 hours).
 * Long / multi-GB sermons often need well over 60 minutes of post-upload transcoding.
 */
export const SERMONAUDIO_PROCESSING_MAX_ATTEMPTS = 360;

interface UploadToSermonAudioInput {
  videoStream: ReadableStream<Uint8Array>;
  contentLength: number;
  contentType?: string;
  metadata: PlatformUploadMetadata;
  tokens: PlatformUploadTokens;
  /** When set (e.g. distribute deadline), aborts fetch calls so timeouts stop real work. */
  signal?: AbortSignal;
}

interface PollSermonAudioProcessingInput {
  sermonID: string;
  tokens: PlatformUploadTokens;
  /** Delay between poll attempts in milliseconds. Defaults to {@link SERMONAUDIO_PROCESSING_POLL_INTERVAL_MS}. */
  intervalMs?: number;
  /** Maximum poll attempts before rejecting. Defaults to {@link SERMONAUDIO_PROCESSING_MAX_ATTEMPTS}. */
  maxAttempts?: number;
  signal?: AbortSignal;
}

interface PublishSermonAudioInput {
  sermonID: string;
  tokens: PlatformUploadTokens;
  /** Cross Publish settings from draft metadata; sent as `socialSharingSettings` on publish. */
  crossPublish?: SermonAudioCrossPublishSettings;
  /** Draft title used when Cross Publish message fields are empty. */
  defaultTitle?: string;
  /** Draft description used when Cross Publish message fields are empty. */
  defaultDescription?: string;
  /** Unix timestamp (seconds) for publication. Defaults to the current time when omitted. */
  publishTimestamp?: number;
  signal?: AbortSignal;
}

interface SermonCreateResponse {
  sermonID?: string;
}

interface MediaCreateResponse {
  uploadURL?: string;
  guid?: string;
}

interface SermonMediaPayload {
  media?: {
    video?: Array<{
      thumbnailImageURL?: string | null;
      videoCodec?: string | null;
      videoMediaStatus?: string | null;
    }>;
  };
}

/** Result of a non-fatal SermonAudio custom thumbnail upload attempt. */
export type SermonAudioThumbnailUploadResult =
  | { ok: true }
  | {
      ok: false;
      code: string;
      message: string;
      statusCode?: number;
      details?: string;
    };

interface UploadSermonAudioThumbnailInput {
  sermonID: string;
  apiKey: string;
  thumbnailStream: ReadableStream<Uint8Array>;
  contentLength: number;
  contentType: string;
  signal?: AbortSignal;
}

/** Successful terminal `videoMediaStatus` when transcoding finished. */
const SUCCESSFUL_VIDEO_MEDIA_STATUSES = new Set(['ready']);

/** Failed terminal `videoMediaStatus` values from SermonAudio transcoding. */
const FAILED_VIDEO_MEDIA_STATUSES = new Set(['error', 'failed']);

function toError(
  code: string,
  message: string,
  statusCode?: number,
  details?: string
): PlatformUploadResult {
  return {
    ok: false,
    error: {
      code,
      message,
      statusCode,
      details,
    },
  };
}

function toPlatformUploadError(
  code: string,
  message: string,
  statusCode?: number,
  details?: string
): Error & PlatformUploadError {
  const error = new Error(message) as Error & PlatformUploadError;
  error.name = 'PlatformUploadError';
  error.code = code;
  if (statusCode !== undefined) {
    error.statusCode = statusCode;
  }
  if (details !== undefined) {
    error.details = details;
  }
  return error;
}

async function readApiErrorDetails(response: Response): Promise<string | undefined> {
  try {
    return await response.text();
  } catch {
    return undefined;
  }
}

function requireApiKey(tokens: PlatformUploadTokens): string | null {
  const key = tokens.accessToken.trim();
  return key.length > 0 ? key : null;
}

function buildCreateSermonBody(metadata: PlatformUploadMetadata): Record<string, unknown> {
  const fullTitle = metadata.fullTitle?.trim() || metadata.title.trim() || 'Untitled sermon';
  const preachDate = metadata.preachDate?.trim() || formatSermonAudioLocalDate();

  const body: Record<string, unknown> = {
    fullTitle,
    preachDate,
    acceptCopyright: metadata.acceptCopyright ?? true,
  };

  if (metadata.displayTitle?.trim()) body.displayTitle = metadata.displayTitle.trim();
  if (metadata.seriesID != null && Number.isInteger(metadata.seriesID) && metadata.seriesID > 0) {
    body.seriesID = metadata.seriesID;
  } else if (metadata.subtitle?.trim()) {
    body.subtitle = metadata.subtitle.trim();
  }
  if (
    metadata.speakerID != null &&
    Number.isInteger(metadata.speakerID) &&
    metadata.speakerID > 0
  ) {
    body.speakerID = metadata.speakerID;
  } else if (metadata.speakerName?.trim()) {
    body.speakerName = metadata.speakerName.trim();
  }
  if (metadata.eventType?.trim()) body.eventType = metadata.eventType.trim();
  if (metadata.bibleText?.trim()) body.bibleText = metadata.bibleText.trim();
  if (metadata.moreInfoText?.trim()) body.moreInfoText = metadata.moreInfoText.trim();
  if (metadata.keywords?.trim()) body.keywords = metadata.keywords.trim();
  if (metadata.languageCode?.trim()) body.languageCode = metadata.languageCode.trim();

  return body;
}

function isSuccessfulVideoMediaStatus(status: unknown): boolean {
  return (
    typeof status === 'string' && SUCCESSFUL_VIDEO_MEDIA_STATUSES.has(status.trim().toLowerCase())
  );
}

function getVideoMediaFailureStatus(status: unknown): string | null {
  if (typeof status !== 'string') return null;
  const normalized = status.trim().toLowerCase();
  return FAILED_VIDEO_MEDIA_STATUSES.has(normalized) ? normalized : null;
}

function sermonVideoProcessingFailure(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') return null;

  const root = payload as {
    videoMediaStatus?: unknown;
    media?: SermonMediaPayload['media'];
  };

  const rootFailure = getVideoMediaFailureStatus(root.videoMediaStatus);
  if (rootFailure) return rootFailure;

  const video = root.media?.video;
  if (!Array.isArray(video)) return null;

  for (const item of video) {
    if (!item || typeof item !== 'object') continue;
    const failure = getVideoMediaFailureStatus(
      (item as { videoMediaStatus?: unknown }).videoMediaStatus
    );
    if (failure) return failure;
  }

  return null;
}

/**
 * True when SermonAudio reports sermon video is ready for publish (`hasVideo` + `videoMediaStatus: ready`).
 * @param payload - GET sermon JSON body.
 * @returns Whether video processing has reached the publish gate.
 */
function sermonVideoPublishIsReady(payload: unknown): boolean {
  if (payload === null || typeof payload !== 'object') return false;
  const root = payload as { hasVideo?: unknown; videoMediaStatus?: unknown };
  if (root.hasVideo !== true) return false;
  return isSuccessfulVideoMediaStatus(root.videoMediaStatus);
}

/**
 * Resolves JPEG vs PNG for SermonAudio thumbnail binary upload.
 * Prefers draft metadata, then R2 content-type, then key extension.
 * @param metadataCt - Draft `thumbnailContentType` when present.
 * @param r2ContentType - Content-Type from R2 `GetObject`.
 * @param r2Key - R2 object key (extension fallback).
 * @returns Allowed image/jpeg or image/png.
 */
function sermonAudioThumbnailContentType(
  metadataCt: string | undefined,
  r2ContentType: string,
  r2Key: string
): string {
  const meta = metadataCt?.trim().toLowerCase();
  if (meta && isAllowedDraftThumbnailContentType(meta)) {
    return meta;
  }
  const fromR2 = r2ContentType.trim().toLowerCase();
  if (isAllowedDraftThumbnailContentType(fromR2)) {
    return fromR2;
  }
  const ext = r2Key.includes('.') ? (r2Key.split('.').pop()?.toLowerCase() ?? '') : '';
  if (ext === 'png') {
    return 'image/png';
  }
  return 'image/jpeg';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function delayOrAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return delay(ms);
  if (signal.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
    const id = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(id);
      cleanup();
      reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Uploads a custom sermon thumbnail to SermonAudio (encoding options → media slot → binary POST).
 * Failures return `{ ok: false }` so callers can log without aborting the main upload job.
 * @param input - Sermon id, API key, thumbnail stream, content type, and optional abort signal.
 * @returns Success or a structured error with warning codes for logging.
 */
export async function uploadSermonAudioThumbnail(
  input: UploadSermonAudioThumbnailInput
): Promise<SermonAudioThumbnailUploadResult> {
  const sermonID = input.sermonID.trim();
  if (!sermonID) {
    return {
      ok: false,
      code: 'SERMONAUDIO_SERMON_ID_MISSING',
      message: 'SermonAudio sermonID is missing.',
    };
  }

  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 'SERMONAUDIO_API_KEY_MISSING',
      message: 'SermonAudio API key is missing.',
    };
  }

  const { signal } = input;

  try {
    const encodingUrl = `${SERMONAUDIO_SERMONS_URL}/${encodeURIComponent(sermonID)}/encoding_options`;
    const encodingResponse = await fetch(encodingUrl, {
      method: 'PATCH',
      headers: sermonAudioJsonHeaders(apiKey),
      body: JSON.stringify({ videoThumbCustom: true }),
      ...(signal ? { signal } : {}),
    });

    if (!encodingResponse.ok) {
      return {
        ok: false,
        code: 'SERMONAUDIO_THUMBNAIL_ENCODING_OPTIONS_FAILED',
        message: 'Failed to enable custom thumbnail on SermonAudio sermon.',
        statusCode: encodingResponse.status,
        details: await readApiErrorDetails(encodingResponse),
      };
    }

    const mediaResponse = await fetch(SERMONAUDIO_MEDIA_URL, {
      method: 'POST',
      headers: sermonAudioJsonHeaders(apiKey),
      body: JSON.stringify({
        uploadType: 'original-thumbnail',
        sermonID,
      }),
      ...(signal ? { signal } : {}),
    });

    if (!mediaResponse.ok) {
      return {
        ok: false,
        code: 'SERMONAUDIO_THUMBNAIL_UPLOAD_FAILED',
        message: 'Failed to create SermonAudio thumbnail media upload.',
        statusCode: mediaResponse.status,
        details: await readApiErrorDetails(mediaResponse),
      };
    }

    const mediaPayload = (await mediaResponse.json().catch(() => ({}))) as MediaCreateResponse;
    const uploadURL = mediaPayload.uploadURL?.trim();
    if (!uploadURL) {
      return {
        ok: false,
        code: 'SERMONAUDIO_THUMBNAIL_UPLOAD_FAILED',
        message: 'SermonAudio thumbnail media create succeeded but no uploadURL was returned.',
      };
    }

    const validatedUploadURL = resolveSermonAudioUploadUrl(uploadURL);
    if (!validatedUploadURL) {
      return {
        ok: false,
        code: 'SERMONAUDIO_THUMBNAIL_UPLOAD_FAILED',
        message: 'SermonAudio thumbnail media create returned an invalid or untrusted uploadURL.',
      };
    }

    const uploadInit: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: {
        'Content-Type': input.contentType,
        'Content-Length': String(input.contentLength),
      },
      body: input.thumbnailStream,
      duplex: 'half',
      redirect: 'error',
      ...(signal ? { signal } : {}),
    };

    const uploadResponse = await fetch(validatedUploadURL, uploadInit);
    if (!uploadResponse.ok) {
      return {
        ok: false,
        code: 'SERMONAUDIO_THUMBNAIL_UPLOAD_FAILED',
        message: 'SermonAudio thumbnail binary upload failed.',
        statusCode: uploadResponse.status,
        details: await readApiErrorDetails(uploadResponse),
      };
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      code: 'SERMONAUDIO_THUMBNAIL_UPLOAD_FAILED',
      message: 'Unexpected error during SermonAudio thumbnail upload.',
      details: messageFromThrown(error),
    };
  }
}

async function tryUploadSermonAudioThumbnailFromR2(input: {
  sermonID: string;
  apiKey: string;
  thumbnailR2Key: string;
  thumbnailContentType?: string;
  signal?: AbortSignal;
}): Promise<boolean> {
  const { sermonID, apiKey, thumbnailR2Key, thumbnailContentType, signal } = input;

  try {
    const opened = await getObjectWebStream(thumbnailR2Key, { signal });
    if (opened.contentLength > MAX_DRAFT_THUMBNAIL_BYTES) {
      await opened.stream.cancel().catch(() => undefined);
      console.warn(
        `[sermon-audio] Skipping custom thumbnail for sermon ${sermonID}: exceeds max size (${opened.contentLength} bytes).`
      );
      return false;
    }

    const contentType = sermonAudioThumbnailContentType(
      thumbnailContentType,
      opened.contentType,
      thumbnailR2Key
    );

    const result = await uploadSermonAudioThumbnail({
      sermonID,
      apiKey,
      thumbnailStream: opened.stream,
      contentLength: opened.contentLength,
      contentType,
      signal,
    });

    if (result.ok === false) {
      await opened.stream.cancel().catch(() => undefined);
      const statusSuffix = result.statusCode != null ? ` (HTTP ${result.statusCode})` : '';
      const detailsSuffix = result.details ? ` Details: ${result.details}` : '';
      console.warn(
        `[sermon-audio] Custom thumbnail upload failed for sermon ${sermonID} (${result.code}): ${result.message}${statusSuffix}${detailsSuffix}`
      );
      return false;
    }

    return true;
  } catch (error) {
    console.warn(
      `[sermon-audio] Could not read thumbnail from R2 for sermon ${sermonID}; skipping custom thumbnail upload:`,
      messageFromThrown(error)
    );
    return false;
  }
}

/**
 * Creates a SermonAudio sermon record, uploads video media, and returns the sermon id and public URL.
 * @param input - Video stream, metadata, API key tokens, and optional abort signal.
 * @returns Upload result with `platformVideoId` set to the SermonAudio `sermonID`.
 */
export async function uploadToSermonAudio(
  input: UploadToSermonAudioInput
): Promise<PlatformUploadResult> {
  const apiKey = requireApiKey(input.tokens);
  if (!apiKey) {
    return toError('SERMONAUDIO_API_KEY_MISSING', 'SermonAudio API key is missing.');
  }

  if (!input.contentLength || input.contentLength <= 0) {
    return toError(
      'SERMONAUDIO_CONTENT_LENGTH_REQUIRED',
      'SermonAudio uploads require a valid contentLength.'
    );
  }

  const { signal } = input;
  const contentType = input.contentType?.trim() || 'application/octet-stream';

  try {
    const createResponse = await fetch(SERMONAUDIO_SERMONS_URL, {
      method: 'POST',
      headers: sermonAudioJsonHeaders(apiKey),
      body: JSON.stringify(buildCreateSermonBody(input.metadata)),
      ...(signal ? { signal } : {}),
    });

    if (!createResponse.ok) {
      return toError(
        'SERMONAUDIO_CREATE_SERMON_FAILED',
        'Failed to create SermonAudio sermon record.',
        createResponse.status,
        await readApiErrorDetails(createResponse)
      );
    }

    const createPayload = (await createResponse.json().catch(() => ({}))) as SermonCreateResponse;
    const sermonID = createPayload.sermonID?.trim();
    if (!sermonID) {
      return toError(
        'SERMONAUDIO_SERMON_ID_MISSING',
        'SermonAudio create sermon succeeded but no sermonID was returned.'
      );
    }

    const mediaResponse = await fetch(SERMONAUDIO_MEDIA_URL, {
      method: 'POST',
      headers: sermonAudioJsonHeaders(apiKey),
      body: JSON.stringify({
        uploadType: 'original-video',
        sermonID,
      }),
      ...(signal ? { signal } : {}),
    });

    if (!mediaResponse.ok) {
      return toError(
        'SERMONAUDIO_CREATE_MEDIA_FAILED',
        'Failed to create SermonAudio media upload.',
        mediaResponse.status,
        await readApiErrorDetails(mediaResponse)
      );
    }

    const mediaPayload = (await mediaResponse.json().catch(() => ({}))) as MediaCreateResponse;
    const guid = mediaPayload.guid?.trim();

    if (shouldUseSermonAudioS3Multipart(input.contentLength)) {
      if (!guid) {
        return toError(
          'SERMONAUDIO_MEDIA_GUID_MISSING',
          'SermonAudio media create succeeded but no guid was returned for multipart upload.'
        );
      }

      const s3Result = await uploadSermonAudioVideoViaS3({
        apiKey,
        guid,
        videoStream: input.videoStream,
        contentLength: input.contentLength,
        signal,
      });
      if (s3Result.ok !== true) {
        return toError(s3Result.code, s3Result.message, s3Result.statusCode, s3Result.details);
      }
    } else {
      const uploadURL = mediaPayload.uploadURL?.trim();
      if (!uploadURL) {
        return toError(
          'SERMONAUDIO_UPLOAD_URL_MISSING',
          'SermonAudio media create succeeded but no uploadURL was returned.'
        );
      }

      const validatedUploadURL = resolveSermonAudioUploadUrl(uploadURL);
      if (!validatedUploadURL) {
        return toError(
          'SERMONAUDIO_UPLOAD_URL_INVALID',
          'SermonAudio media create returned an invalid or untrusted uploadURL.'
        );
      }

      const uploadInit: RequestInit & { duplex: 'half' } = {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(input.contentLength),
        },
        body: input.videoStream,
        duplex: 'half',
        redirect: 'error',
        ...(signal ? { signal } : {}),
      };

      const uploadResponse = await fetch(validatedUploadURL, uploadInit);
      if (!uploadResponse.ok) {
        return toError(
          'SERMONAUDIO_MEDIA_UPLOAD_FAILED',
          'SermonAudio video upload failed.',
          uploadResponse.status,
          await readApiErrorDetails(uploadResponse)
        );
      }
    }

    const thumbKey = input.metadata.thumbnailR2Key?.trim();
    let sermonAudioCustomThumbnailUploaded = false;
    if (thumbKey) {
      sermonAudioCustomThumbnailUploaded = await tryUploadSermonAudioThumbnailFromR2({
        sermonID,
        apiKey,
        thumbnailR2Key: thumbKey,
        thumbnailContentType: input.metadata.thumbnailContentType,
        signal,
      });
    }

    return {
      ok: true,
      platformVideoId: sermonID,
      platformUrl: `https://www.sermonaudio.com/sermons/${sermonID}`,
      ...(sermonAudioCustomThumbnailUploaded ? { sermonAudioCustomThumbnailUploaded: true } : {}),
    };
  } catch (error) {
    return toError(
      'SERMONAUDIO_UPLOAD_UNEXPECTED',
      'Unexpected error during SermonAudio upload.',
      undefined,
      messageFromThrown(error)
    );
  }
}

/**
 * Polls SermonAudio until sermon video is ready for publish (`hasVideo` and `videoMediaStatus: ready`).
 * @param input - Sermon id, API key tokens, poll tuning, and optional abort signal.
 * @returns Resolves when video is ready.
 * @throws When transcoding fails, polling is aborted, or `maxAttempts` is exceeded.
 */
export async function pollSermonAudioProcessing(
  input: PollSermonAudioProcessingInput
): Promise<void> {
  const apiKey = requireApiKey(input.tokens);
  if (!apiKey) {
    throw toPlatformUploadError('SERMONAUDIO_API_KEY_MISSING', 'SermonAudio API key is missing.');
  }

  const sermonID = input.sermonID.trim();
  if (!sermonID) {
    throw toPlatformUploadError(
      'SERMONAUDIO_SERMON_ID_MISSING',
      'SermonAudio sermonID is missing.'
    );
  }

  const intervalMs = input.intervalMs ?? SERMONAUDIO_PROCESSING_POLL_INTERVAL_MS;
  const maxAttempts = input.maxAttempts ?? SERMONAUDIO_PROCESSING_MAX_ATTEMPTS;
  const pollUrl = `${SERMONAUDIO_SERMONS_URL}/${encodeURIComponent(sermonID)}?allowUnpublished=true`;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (input.signal?.aborted) {
      throw input.signal.reason instanceof Error ? input.signal.reason : new Error('Aborted');
    }

    const response = await fetch(pollUrl, {
      method: 'GET',
      headers: {
        'X-Api-Key': apiKey,
        Accept: 'application/json',
      },
      ...(input.signal ? { signal: input.signal } : {}),
    });

    if (!response.ok) {
      throw toPlatformUploadError(
        'SERMONAUDIO_POLL_FAILED',
        'Failed to poll SermonAudio sermon processing status.',
        response.status,
        await readApiErrorDetails(response)
      );
    }

    const payload = await response.json().catch(() => ({}));
    const processingFailure = sermonVideoProcessingFailure(payload);
    if (processingFailure) {
      throw toPlatformUploadError(
        'SERMONAUDIO_PROCESSING_FAILED',
        'SermonAudio video transcoding failed.',
        undefined,
        `videoMediaStatus: ${processingFailure}`
      );
    }
    if (sermonVideoPublishIsReady(payload)) {
      return;
    }

    if (attempt >= maxAttempts) {
      throw toPlatformUploadError(
        'SERMONAUDIO_PROCESSING_TIMEOUT',
        `SermonAudio video processing did not complete after ${maxAttempts} poll attempts.`
      );
    }

    await delayOrAbort(intervalMs, input.signal);
  }
}

/**
 * Publishes a SermonAudio sermon by PATCHing `publishTimestamp`.
 * When Cross Publish is configured, includes `socialSharingSettings` in the same request.
 * @param input - Sermon id, API key tokens, optional publish time, Cross Publish settings, and abort signal.
 * @throws When the publish request fails.
 */
export async function publishSermonAudio(input: PublishSermonAudioInput): Promise<void> {
  const apiKey = requireApiKey(input.tokens);
  if (!apiKey) {
    throw toPlatformUploadError('SERMONAUDIO_API_KEY_MISSING', 'SermonAudio API key is missing.');
  }

  const sermonID = input.sermonID.trim();
  if (!sermonID) {
    throw toPlatformUploadError(
      'SERMONAUDIO_SERMON_ID_MISSING',
      'SermonAudio sermonID is missing.'
    );
  }

  const publishUrl = `${SERMONAUDIO_SERMONS_URL}/${encodeURIComponent(sermonID)}`;
  const socialSharingSettings = buildSermonAudioSocialSharingSettings(input.crossPublish, {
    defaultTitle: input.defaultTitle,
    defaultDescription: input.defaultDescription,
  });
  const publishBody: Record<string, unknown> = {
    publishTimestamp: input.publishTimestamp ?? Math.floor(Date.now() / 1000),
  };
  if (socialSharingSettings) {
    publishBody.socialSharingSettings = socialSharingSettings;
  }

  const response = await fetch(publishUrl, {
    method: 'PATCH',
    headers: sermonAudioJsonHeaders(apiKey),
    body: JSON.stringify(publishBody),
    ...(input.signal ? { signal: input.signal } : {}),
  });

  if (!response.ok) {
    throw toPlatformUploadError(
      'SERMONAUDIO_PUBLISH_FAILED',
      'Failed to publish SermonAudio sermon.',
      response.status,
      await readApiErrorDetails(response)
    );
  }
}
