/**
 * Let's Church upload adapter and post-upload speaker attribution.
 */

import { randomUUID } from 'crypto';
import { getObjectWebStream } from '@/lib/r2';
import type { PlatformUploadVisibility } from '@/types';
import type {
  PlatformUploadError,
  PlatformUploadMetadata,
  PlatformUploadResult,
  PlatformUploadTokens,
} from '@/lib/platforms/types';
import {
  LETS_CHURCH_API_BASE,
  letsChurchAuthHeaders,
  letsChurchJsonHeaders,
  readLetsChurchApiErrorDetails,
  resolveLetsChurchSignedPartUrl,
} from '@/lib/platforms/lets-church-http';

export {
  LETS_CHURCH_LICENSES,
  LETS_CHURCH_LICENSE_LABELS,
  isLetsChurchLicense,
} from '@/lib/platforms/lets-church-licenses';

/** Far-future expiry for API-key connections (same pattern as SermonAudio). */
export const LETS_CHURCH_TOKEN_EXPIRY = '9999-12-31T23:59:59.000Z';

/** Delay between Let's Church transcriptReady polls. */
export const TRANSCRIPT_POLL_INTERVAL_MS = 15_000;

/**
 * Max transcriptReady poll attempts (~3 hours at {@link TRANSCRIPT_POLL_INTERVAL_MS}).
 * Hour-long / multi-GB sermons often need well over 60 minutes of post-upload
 * transcoding + transcription before `transcriptReady` flips true.
 */
export const TRANSCRIPT_POLL_MAX_ATTEMPTS = 720;

export {
  LETS_CHURCH_SPEAKER_ATTRIBUTION_FAILURE_PREFIX,
  isLetsChurchSpeakerAttributionFailure,
  stripLetsChurchSpeakerAttributionNote,
} from '@/lib/platforms/lets-church-speaker-attribution';

interface UploadToLetsChurchInput {
  videoStream: ReadableStream<Uint8Array>;
  contentLength: number;
  contentType?: string;
  metadata: PlatformUploadMetadata;
  tokens: PlatformUploadTokens;
  /** Channel id stored on the connected account (`platformUserId`). */
  channelId: string;
  signal?: AbortSignal;
}

interface LetsChurchMultipart {
  id: string;
  key: string;
  partSize: number;
  partUrls: string[];
}

interface CreatedUploadResponse {
  upload?: {
    id?: string;
    channelId?: string;
    watchUrl?: string;
  };
  multipart?: LetsChurchMultipart;
}

interface SpeakerLabelRow {
  label: string;
  speakingSeconds?: number;
  paragraphCount?: number;
  speaker?: { id: string; name: string } | null;
}

/**
 * Maps VideoSphere visibility to Let's Church uppercase visibility.
 * @param visibility - Shared draft visibility.
 * @returns Let's Church visibility enum value.
 */
export function toLetsChurchVisibility(
  visibility: PlatformUploadVisibility
): 'PUBLIC' | 'PRIVATE' | 'UNLISTED' {
  if (visibility === 'private') return 'PRIVATE';
  if (visibility === 'unlisted') return 'UNLISTED';
  return 'PUBLIC';
}

function toPlatformUploadError(
  code: string,
  message: string,
  statusCode?: number,
  details?: string
): PlatformUploadError {
  return {
    code,
    message,
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(details ? { details } : {}),
  };
}

function requireApiKey(tokens: PlatformUploadTokens): string | null {
  const key = tokens.accessToken?.trim();
  return key ? key : null;
}

async function delayOrAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new Error('Aborted');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithIdempotencyRetry(
  url: string,
  init: RequestInit,
  signal?: AbortSignal
): Promise<Response> {
  const maxAttempts = 8;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('Aborted');
    }

    const response = await fetch(url, {
      ...init,
      ...(signal ? { signal } : {}),
    });

    if (response.status === 429) {
      const retryAfterRaw = response.headers.get('Retry-After');
      const retryAfterSec = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : NaN;
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : Math.min(1000 * 2 ** (attempt - 1), 15_000);
      if (attempt >= maxAttempts) {
        return response;
      }
      await delayOrAbort(waitMs, signal);
      continue;
    }

    if (response.status === 409) {
      if (attempt >= maxAttempts) {
        return response;
      }
      await delayOrAbort(Math.min(1000 * 2 ** (attempt - 1), 10_000), signal);
      continue;
    }

    return response;
  }

  throw new Error('Unexpected retry loop exit');
}

/**
 * Concatenates chunk views into one contiguous buffer (single copy).
 * @param chunks - Ordered byte chunks.
 * @returns Combined bytes.
 */
function concatUint8Chunks(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Takes exactly `byteCount` bytes from the front of `pending`, copying once into the result.
 * @param pending - Mutable queue of unread stream chunks.
 * @param pendingBytes - Mutable total byte count across `pending`.
 * @param byteCount - Exact number of bytes to take.
 * @returns Contiguous part payload.
 */
function takeExactBytesFromChunks(
  pending: Uint8Array[],
  pendingBytes: { value: number },
  byteCount: number
): Uint8Array {
  if (byteCount <= 0) {
    return new Uint8Array(0);
  }
  if (byteCount > pendingBytes.value) {
    throw new Error(
      `takeExactBytesFromChunks: requested ${byteCount} bytes but only ${pendingBytes.value} buffered`
    );
  }

  const out = new Uint8Array(byteCount);
  let offset = 0;
  while (offset < byteCount) {
    const head = pending[0];
    if (!head) {
      throw new Error('takeExactBytesFromChunks: pending queue empty while bytes remain');
    }
    const need = byteCount - offset;
    if (head.byteLength <= need) {
      out.set(head, offset);
      offset += head.byteLength;
      pending.shift();
    } else {
      out.set(head.subarray(0, need), offset);
      pending[0] = head.subarray(need);
      offset = byteCount;
    }
  }
  pendingBytes.value -= byteCount;
  return out;
}

async function putMultipartParts(
  multipart: LetsChurchMultipart,
  openStream: () => Promise<ReadableStream<Uint8Array>>,
  signal?: AbortSignal
): Promise<string[]> {
  const etags: string[] = [];
  const stream = await openStream();
  const reader = stream.getReader();
  /** Unconsumed stream chunks; avoid merging on every read (O(partSize²) copies). */
  const pending: Uint8Array[] = [];
  const pendingBytes = { value: 0 };
  let partIndex = 0;

  const flushPart = async (chunk: Uint8Array) => {
    if (partIndex >= multipart.partUrls.length) {
      throw toPlatformUploadError(
        'LETS_CHURCH_PART_OVERFLOW',
        "Received more video data than Let's Church multipart part URLs allow."
      );
    }
    const rawPartUrl = multipart.partUrls[partIndex] ?? '';
    const partUrl = resolveLetsChurchSignedPartUrl(rawPartUrl);
    if (!partUrl) {
      let rejectedHost = 'invalid-url';
      try {
        rejectedHost = new URL(rawPartUrl.trim()).hostname || rejectedHost;
      } catch {
        // keep default
      }
      throw toPlatformUploadError(
        'LETS_CHURCH_PART_URL_UNTRUSTED',
        `Let's Church returned an untrusted multipart part URL (host: ${rejectedHost}).`
      );
    }

    const putRes = await fetch(partUrl, {
      method: 'PUT',
      body: chunk as unknown as BodyInit,
      // Do not follow redirects: a 307/308 could send the PUT body to an untrusted host
      // after the preflight signed-URL allowlist check.
      redirect: 'error',
      ...(signal ? { signal } : {}),
    });
    if (!putRes.ok) {
      throw toPlatformUploadError(
        'LETS_CHURCH_PART_PUT_FAILED',
        `Failed to upload part ${partIndex + 1} to Let's Church storage.`,
        putRes.status,
        await putRes.text().catch(() => undefined)
      );
    }
    const etag = putRes.headers.get('ETag') ?? putRes.headers.get('etag');
    if (!etag?.trim()) {
      throw toPlatformUploadError(
        'LETS_CHURCH_PART_ETAG_MISSING',
        `Let's Church storage did not return an ETag for part ${partIndex + 1}.`
      );
    }
    etags.push(etag.trim());
    partIndex += 1;
  };

  try {
    while (true) {
      if (signal?.aborted) {
        throw signal.reason instanceof Error ? signal.reason : new Error('Aborted');
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }

      pending.push(value);
      pendingBytes.value += value.byteLength;

      while (pendingBytes.value >= multipart.partSize) {
        const part = takeExactBytesFromChunks(pending, pendingBytes, multipart.partSize);
        await flushPart(part);
      }
    }

    if (pendingBytes.value > 0 || etags.length === 0) {
      const remainder =
        pendingBytes.value > 0 ? concatUint8Chunks(pending) : new Uint8Array(0);
      pending.length = 0;
      pendingBytes.value = 0;
      await flushPart(remainder);
    }
  } catch (err) {
    // Part/URL/ETag failures do not abort `signal`; cancel so the R2 body is not left open.
    await reader.cancel(err instanceof Error ? err : undefined).catch(() => undefined);
    throw err;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Already released when `cancel()` ran on the error path.
    }
  }

  if (etags.length !== multipart.partUrls.length) {
    throw toPlatformUploadError(
      'LETS_CHURCH_PART_COUNT_MISMATCH',
      `Expected ${multipart.partUrls.length} parts but uploaded ${etags.length}.`
    );
  }

  return etags;
}

async function abortMultipartUpload(input: {
  apiKey: string;
  channelId: string;
  uploadId: string;
  multipart: { id: string; key: string };
  kind: 'file' | 'thumbnail';
  signal?: AbortSignal;
}): Promise<void> {
  const path =
    input.kind === 'thumbnail'
      ? `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}/thumbnail/abort`
      : `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}/abort`;

  try {
    await fetch(path, {
      method: 'POST',
      headers: letsChurchJsonHeaders(input.apiKey),
      body: JSON.stringify({ multipart: input.multipart }),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  } catch {
    // Best-effort cleanup.
  }
}

async function uploadThumbnailBeforeComplete(input: {
  apiKey: string;
  channelId: string;
  uploadId: string;
  thumbnailR2Key: string;
  thumbnailContentType?: string;
  signal?: AbortSignal;
}): Promise<void> {
  const opened = await getObjectWebStream(input.thumbnailR2Key, { signal: input.signal });
  const cancelOpenedStream = async () => {
    await opened.stream.cancel().catch(() => undefined);
  };

  const mimeType =
    input.thumbnailContentType?.trim() ||
    opened.contentType?.trim() ||
    'image/jpeg';
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png' && mimeType !== 'image/webp') {
    await cancelOpenedStream();
    throw toPlatformUploadError(
      'LETS_CHURCH_THUMBNAIL_TYPE_UNSUPPORTED',
      `Let's Church thumbnails must be JPEG, PNG, or WebP (got ${mimeType}).`
    );
  }
  if (!(opened.contentLength > 0)) {
    await cancelOpenedStream();
    throw toPlatformUploadError(
      'LETS_CHURCH_THUMBNAIL_EMPTY',
      "Let's Church thumbnail object is empty."
    );
  }

  const startUrl = `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}/thumbnail`;
  let startRes: Response;
  try {
    startRes = await fetchWithIdempotencyRetry(
      startUrl,
      {
        method: 'POST',
        headers: letsChurchJsonHeaders(input.apiKey),
        body: JSON.stringify({
          mimeType,
          sizeBytes: opened.contentLength,
          idempotencyKey: randomUUID(),
        }),
      },
      input.signal
    );
  } catch (err) {
    await cancelOpenedStream();
    throw err;
  }

  if (!startRes.ok) {
    await cancelOpenedStream();
    throw toPlatformUploadError(
      'LETS_CHURCH_THUMBNAIL_START_FAILED',
      "Failed to start Let's Church thumbnail upload.",
      startRes.status,
      await readLetsChurchApiErrorDetails(startRes)
    );
  }

  const startPayload = (await startRes.json().catch(() => ({}))) as {
    multipart?: LetsChurchMultipart;
  };
  const multipart = startPayload.multipart;
  if (
    !multipart?.id ||
    !multipart.key ||
    !Array.isArray(multipart.partUrls) ||
    multipart.partUrls.length === 0 ||
    !(multipart.partSize > 0)
  ) {
    await cancelOpenedStream();
    throw toPlatformUploadError(
      'LETS_CHURCH_THUMBNAIL_MULTIPART_INVALID',
      "Let's Church thumbnail create response was missing multipart upload details."
    );
  }

  try {
    // Reuse the metadata open for the PUT body — do not open a second R2 stream.
    const partETags = await putMultipartParts(multipart, async () => opened.stream, input.signal);

    const completeRes = await fetchWithIdempotencyRetry(
      `${startUrl}/complete`,
      {
        method: 'POST',
        headers: letsChurchJsonHeaders(input.apiKey),
        body: JSON.stringify({
          multipart: { id: multipart.id, key: multipart.key },
          partETags,
        }),
      },
      input.signal
    );

    if (!completeRes.ok) {
      throw toPlatformUploadError(
        'LETS_CHURCH_THUMBNAIL_COMPLETE_FAILED',
        "Failed to complete Let's Church thumbnail upload.",
        completeRes.status,
        await readLetsChurchApiErrorDetails(completeRes)
      );
    }
  } catch (err) {
    await cancelOpenedStream();
    await abortMultipartUpload({
      apiKey: input.apiKey,
      channelId: input.channelId,
      uploadId: input.uploadId,
      multipart: { id: multipart.id, key: multipart.key },
      kind: 'thumbnail',
      signal: input.signal,
    });
    throw err;
  }
}

/**
 * Uploads a video to Let's Church via create → multipart PUT → complete.
 * @param input - Stream, metadata, API key tokens, and channel id.
 * @returns Platform upload result with watch URL on success.
 */
export async function uploadToLetsChurch(
  input: UploadToLetsChurchInput
): Promise<PlatformUploadResult> {
  try {
    const apiKey = requireApiKey(input.tokens);
    if (!apiKey) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_API_KEY_MISSING',
          "Let's Church API key is missing."
        ),
      };
    }

    const channelId = input.channelId.trim();
    if (!channelId) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_CHANNEL_ID_MISSING',
          "Let's Church channel id is missing."
        ),
      };
    }

    if (!(input.contentLength > 0)) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_CONTENT_LENGTH_INVALID',
          'Video content length must be greater than zero.'
        ),
      };
    }

    const mimeType = (input.contentType?.trim() || 'video/mp4').toLowerCase();
    if (!/^(video|audio)\/[\w.+-]+$/.test(mimeType)) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_MIME_TYPE_INVALID',
          `Let's Church rejected mime type "${mimeType}".`
        ),
      };
    }

    const title = input.metadata.title.trim();
    if (!title) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_TITLE_REQUIRED',
          "A title is required for Let's Church uploads."
        ),
      };
    }

    const createBody: Record<string, unknown> = {
      title,
      mimeType,
      sizeBytes: input.contentLength,
      visibility: toLetsChurchVisibility(input.metadata.visibility),
      idempotencyKey: randomUUID(),
    };

    const description = input.metadata.description?.trim();
    if (description) {
      createBody.description = description;
    }
    if (input.metadata.letsChurchLicense) {
      createBody.license = input.metadata.letsChurchLicense;
    }
    if (typeof input.metadata.letsChurchCommentsEnabled === 'boolean') {
      createBody.commentsEnabled = input.metadata.letsChurchCommentsEnabled;
    }
    if (typeof input.metadata.letsChurchDownloadsEnabled === 'boolean') {
      createBody.downloadsEnabled = input.metadata.letsChurchDownloadsEnabled;
    }
    if (input.metadata.letsChurchPublishedAt?.trim()) {
      createBody.publishedAt = input.metadata.letsChurchPublishedAt.trim();
    }
    if (input.metadata.letsChurchScheduledPublishAt?.trim()) {
      createBody.scheduledPublishAt = input.metadata.letsChurchScheduledPublishAt.trim();
    }
    if (input.metadata.letsChurchSeriesId?.trim()) {
      createBody.seriesId = input.metadata.letsChurchSeriesId.trim();
    }

    const safeFileName = title
      .replace(/[^\w.\- ]+/g, '')
      .trim()
      .slice(0, 200);
    createBody.fileName = `${safeFileName || 'video'}.mp4`;

    const createUrl = `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(channelId)}/uploads`;
    const createRes = await fetchWithIdempotencyRetry(
      createUrl,
      {
        method: 'POST',
        headers: letsChurchJsonHeaders(apiKey),
        body: JSON.stringify(createBody),
      },
      input.signal
    );

    if (!createRes.ok) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_CREATE_FAILED',
          "Failed to create Let's Church upload.",
          createRes.status,
          await readLetsChurchApiErrorDetails(createRes)
        ),
      };
    }

    const created = (await createRes.json().catch(() => ({}))) as CreatedUploadResponse;
    const uploadId = created.upload?.id?.trim();
    const watchUrl = created.upload?.watchUrl?.trim();
    const multipart = created.multipart;

    if (
      !uploadId ||
      !watchUrl ||
      !multipart?.id ||
      !multipart.key ||
      !Array.isArray(multipart.partUrls) ||
      multipart.partUrls.length === 0 ||
      !(multipart.partSize > 0)
    ) {
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_CREATE_RESPONSE_INVALID',
          "Let's Church create upload response was missing upload or multipart fields."
        ),
      };
    }

    const thumbKey = input.metadata.thumbnailR2Key?.trim();
    if (thumbKey) {
      try {
        await uploadThumbnailBeforeComplete({
          apiKey,
          channelId,
          uploadId,
          thumbnailR2Key: thumbKey,
          thumbnailContentType: input.metadata.thumbnailContentType,
          signal: input.signal,
        });
      } catch (thumbErr) {
        const message =
          thumbErr && typeof thumbErr === 'object' && 'message' in thumbErr
            ? String((thumbErr as PlatformUploadError).message)
            : thumbErr instanceof Error
              ? thumbErr.message
              : 'Thumbnail upload failed.';
        console.warn(
          `[lets-church] Thumbnail upload failed for upload ${uploadId}; continuing with file upload: ${message}`
        );
      }
    }

    try {
      const partETags = await putMultipartParts(
        multipart,
        async () => input.videoStream,
        input.signal
      );

      const completeRes = await fetchWithIdempotencyRetry(
        `${createUrl}/${encodeURIComponent(uploadId)}/complete`,
        {
          method: 'POST',
          headers: letsChurchJsonHeaders(apiKey),
          body: JSON.stringify({
            multipart: { id: multipart.id, key: multipart.key },
            partETags,
          }),
        },
        input.signal
      );

      if (!completeRes.ok) {
        // Throw so the catch aborts the remote multipart; a bare return would orphan parts.
        throw toPlatformUploadError(
          'LETS_CHURCH_COMPLETE_FAILED',
          "Failed to complete Let's Church file upload.",
          completeRes.status,
          await readLetsChurchApiErrorDetails(completeRes)
        );
      }

      return {
        ok: true,
        platformVideoId: uploadId,
        platformUrl: watchUrl,
      };
    } catch (err) {
      await abortMultipartUpload({
        apiKey,
        channelId,
        uploadId,
        multipart: { id: multipart.id, key: multipart.key },
        kind: 'file',
        signal: input.signal,
      });

      if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
        return { ok: false, error: err as PlatformUploadError };
      }
      return {
        ok: false,
        error: toPlatformUploadError(
          'LETS_CHURCH_UPLOAD_FAILED',
          err instanceof Error ? err.message : "Let's Church upload failed."
        ),
      };
    }
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
      return { ok: false, error: err as PlatformUploadError };
    }
    return {
      ok: false,
      error: toPlatformUploadError(
        'LETS_CHURCH_UPLOAD_FAILED',
        err instanceof Error ? err.message : "Let's Church upload failed."
      ),
    };
  }
}

interface PollTranscriptReadyInput {
  apiKey: string;
  channelId: string;
  uploadId: string;
  intervalMs?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
}

/**
 * Polls an upload until `transcriptReady` is true (not merely `status === 'ready'`).
 * @param input - API key, channel, upload id, and optional poll limits.
 */
export async function pollLetsChurchTranscriptReady(
  input: PollTranscriptReadyInput
): Promise<void> {
  const intervalMs = input.intervalMs ?? TRANSCRIPT_POLL_INTERVAL_MS;
  const maxAttempts = input.maxAttempts ?? TRANSCRIPT_POLL_MAX_ATTEMPTS;
  const url = `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}`;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (input.signal?.aborted) {
      throw input.signal.reason instanceof Error ? input.signal.reason : new Error('Aborted');
    }

    const response = await fetch(url, {
      method: 'GET',
      headers: letsChurchAuthHeaders(input.apiKey),
      ...(input.signal ? { signal: input.signal } : {}),
    });

    if (!response.ok) {
      throw toPlatformUploadError(
        'LETS_CHURCH_POLL_FAILED',
        "Failed to poll Let's Church upload for transcript readiness.",
        response.status,
        await readLetsChurchApiErrorDetails(response)
      );
    }

    const payload = (await response.json().catch(() => ({}))) as {
      upload?: { transcriptReady?: unknown };
      transcriptReady?: unknown;
    };
    const transcriptReady =
      payload.upload?.transcriptReady === true || payload.transcriptReady === true;
    if (transcriptReady) {
      return;
    }

    if (attempt >= maxAttempts) {
      throw toPlatformUploadError(
        'LETS_CHURCH_TRANSCRIPT_TIMEOUT',
        `Let's Church transcript did not become ready after ${maxAttempts} poll attempts.`
      );
    }

    await delayOrAbort(intervalMs, input.signal);
  }
}

/**
 * Fetches diarized speaker labels for an upload.
 * @param input - API key, channel id, and upload id.
 * @returns Speaker label rows and transcriptReady flag.
 */
export async function getLetsChurchSpeakerLabels(input: {
  apiKey: string;
  channelId: string;
  uploadId: string;
  signal?: AbortSignal;
}): Promise<{ transcriptReady: boolean; labels: SpeakerLabelRow[] }> {
  const url = `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}/speaker-labels`;
  const response = await fetch(url, {
    method: 'GET',
    headers: letsChurchAuthHeaders(input.apiKey),
    ...(input.signal ? { signal: input.signal } : {}),
  });

  if (!response.ok) {
    throw toPlatformUploadError(
      'LETS_CHURCH_SPEAKER_LABELS_GET_FAILED',
      "Failed to load Let's Church speaker labels.",
      response.status,
      await readLetsChurchApiErrorDetails(response)
    );
  }

  const payload = (await response.json().catch(() => ({}))) as {
    transcriptReady?: unknown;
    labels?: unknown;
  };

  const labels: SpeakerLabelRow[] = [];
  if (Array.isArray(payload.labels)) {
    for (const row of payload.labels) {
      if (!row || typeof row !== 'object') continue;
      const label = typeof (row as { label?: unknown }).label === 'string'
        ? (row as { label: string }).label.trim()
        : '';
      if (!label) continue;
      const speakerRaw = (row as { speaker?: unknown }).speaker;
      let speaker: SpeakerLabelRow['speaker'] = null;
      if (speakerRaw && typeof speakerRaw === 'object') {
        const id =
          typeof (speakerRaw as { id?: unknown }).id === 'string'
            ? (speakerRaw as { id: string }).id.trim()
            : '';
        const name =
          typeof (speakerRaw as { name?: unknown }).name === 'string'
            ? (speakerRaw as { name: string }).name.trim()
            : '';
        if (id) {
          speaker = { id, name: name || id };
        }
      }
      labels.push({
        label,
        speakingSeconds:
          typeof (row as { speakingSeconds?: unknown }).speakingSeconds === 'number'
            ? (row as { speakingSeconds: number }).speakingSeconds
            : undefined,
        paragraphCount:
          typeof (row as { paragraphCount?: unknown }).paragraphCount === 'number'
            ? (row as { paragraphCount: number }).paragraphCount
            : undefined,
        speaker,
      });
    }
  }

  return {
    transcriptReady: payload.transcriptReady === true,
    labels,
  };
}

/**
 * Attributes the longest-speaking label to a channel speaker.
 * @param input - API key, channel, upload, and speaker id.
 */
export async function putLetsChurchPrimarySpeaker(input: {
  apiKey: string;
  channelId: string;
  uploadId: string;
  speakerId: string;
  signal?: AbortSignal;
}): Promise<void> {
  const url = `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}/primary-speaker`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: letsChurchJsonHeaders(input.apiKey),
    body: JSON.stringify({ speakerId: input.speakerId }),
    ...(input.signal ? { signal: input.signal } : {}),
  });

  if (!response.ok) {
    throw toPlatformUploadError(
      'LETS_CHURCH_PRIMARY_SPEAKER_FAILED',
      "Failed to set Let's Church primary speaker.",
      response.status,
      await readLetsChurchApiErrorDetails(response)
    );
  }
}

/**
 * Maps diarized labels to channel speakers.
 * @param input - API key, channel, upload, and label mappings.
 */
export async function putLetsChurchSpeakerLabels(input: {
  apiKey: string;
  channelId: string;
  uploadId: string;
  labels: Array<{ label: string; speakerId: string | null }>;
  signal?: AbortSignal;
}): Promise<void> {
  const url = `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(input.channelId)}/uploads/${encodeURIComponent(input.uploadId)}/speaker-labels`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: letsChurchJsonHeaders(input.apiKey),
    body: JSON.stringify({ labels: input.labels }),
    ...(input.signal ? { signal: input.signal } : {}),
  });

  if (!response.ok) {
    throw toPlatformUploadError(
      'LETS_CHURCH_SPEAKER_LABELS_PUT_FAILED',
      "Failed to update Let's Church speaker labels.",
      response.status,
      await readLetsChurchApiErrorDetails(response)
    );
  }
}

/**
 * After transcriptReady: set primary speaker and write an explicit speaker-labels mapping.
 * Longest-speaking label (first in API order) gets `speakerId`; others stay null unless already set.
 * @param input - Credentials, upload id, and draft speaker id.
 */
export async function attributeLetsChurchSpeakersAfterTranscript(input: {
  apiKey: string;
  channelId: string;
  uploadId: string;
  speakerId: string;
  signal?: AbortSignal;
}): Promise<void> {
  await pollLetsChurchTranscriptReady({
    apiKey: input.apiKey,
    channelId: input.channelId,
    uploadId: input.uploadId,
    signal: input.signal,
  });

  const { labels } = await getLetsChurchSpeakerLabels({
    apiKey: input.apiKey,
    channelId: input.channelId,
    uploadId: input.uploadId,
    signal: input.signal,
  });

  await putLetsChurchPrimarySpeaker({
    apiKey: input.apiKey,
    channelId: input.channelId,
    uploadId: input.uploadId,
    speakerId: input.speakerId,
    signal: input.signal,
  });

  if (labels.length === 0) {
    return;
  }

  // API returns longest-speaking first; attribute that label to the chosen speaker.
  const mapped = labels.map((row, index) => ({
    label: row.label,
    speakerId: index === 0 ? input.speakerId : (row.speaker?.id ?? null),
  }));

  await putLetsChurchSpeakerLabels({
    apiKey: input.apiKey,
    channelId: input.channelId,
    uploadId: input.uploadId,
    labels: mapped,
    signal: input.signal,
  });
}
