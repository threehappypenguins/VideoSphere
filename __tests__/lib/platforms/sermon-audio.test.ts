import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformUploadMetadata, PlatformUploadTokens } from '@/lib/platforms/types';

const mockGetObjectWebStream = vi.fn();

vi.mock('@/lib/r2', () => ({
  getObjectWebStream: (...args: unknown[]) => mockGetObjectWebStream(...args),
}));

import {
  pollSermonAudioProcessing,
  publishSermonAudio,
  SERMONAUDIO_PROCESSING_MAX_ATTEMPTS,
  SERMONAUDIO_PROCESSING_POLL_INTERVAL_MS,
  uploadSermonAudioThumbnail,
  uploadToSermonAudio,
} from '@/lib/platforms/sermon-audio';
import { SERMONAUDIO_MULTIPART_THRESHOLD_BYTES } from '@/lib/platforms/sermon-audio-s3-upload';
import { SERMONAUDIO_API_BASE } from '@/lib/platforms/sermon-audio-http';

function makeThumbnailStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([0xff, 0xd8, 0xff]));
      controller.close();
    },
  });
}

function makeVideoStream(byteLength = 3): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(byteLength).fill(1));
      controller.close();
    },
  });
}

const tokens: PlatformUploadTokens = {
  accessToken: 'sa-api-key',
  refreshToken: '',
};

const metadata: PlatformUploadMetadata = {
  title: 'Sunday Sermon',
  description: 'A message on faith.',
  tags: ['faith', 'hope'],
  visibility: 'public',
  fullTitle: 'Sunday Sermon',
  speakerName: 'Rev. Smith',
  preachDate: '2026-06-01',
};

describe('uploadToSermonAudio', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates sermon, media upload, and streams video on success', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      contentType: 'video/mp4',
      metadata,
      tokens,
    });

    expect(result).toEqual({
      ok: true,
      platformVideoId: 'sermon-123',
      platformUrl: 'https://www.sermonaudio.com/sermons/sermon-123',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.sermonaudio.com/v2/node/sermons');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.sermonaudio.com/v2/media');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('https://upload.sermonaudio.com/video');
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ redirect: 'error' });
  });

  it('includes speakerID in create sermon body when provided', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-456' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: { ...metadata, speakerID: 99 },
      tokens,
    });

    const createInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const createBody = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(createBody).toMatchObject({ speakerID: 99 });
    expect(createBody).not.toHaveProperty('speakerName');
  });

  it('defaults preachDate to the local calendar date when unset (not UTC)', async () => {
    vi.useFakeTimers();
    vi.stubEnv('TZ', 'America/Halifax');
    // 9:49 PM ADT on June 10 — UTC date is already June 11.
    vi.setSystemTime(new Date('2026-06-11T00:49:00.000Z'));

    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-789' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    const { preachDate: _preachDate, ...metadataWithoutPreachDate } = metadata;
    await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: metadataWithoutPreachDate,
      tokens,
    });

    const createInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const createBody = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(createBody.preachDate).toBe('2026-06-10');

    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('omits non-positive speakerID and falls back to speakerName when provided', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-456' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: { ...metadata, speakerID: 0, speakerName: 'Rev. Smith' },
      tokens,
    });

    const createInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const createBody = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(createBody).not.toHaveProperty('speakerID');
    expect(createBody).toMatchObject({ speakerName: 'Rev. Smith' });
  });

  it('does not include cross-publish fields on sermon create', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-456' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: {
        ...metadata,
        crossPublish: {
          enabled: true,
          youtube: { uploadFullVideo: true, title: 'YT Title', description: 'YT Desc' },
          facebook: { postLink: true, linkMessage: 'Check this out' },
          x: { uploadVideoPreview: true },
        },
      },
      tokens,
    });

    const createInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const createBody = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(createBody).not.toHaveProperty('socialSharing');
    expect(createBody).not.toHaveProperty('socialSharingSettings');
    expect(createBody).not.toHaveProperty('social_sharing_video_clip');
  });

  it('includes seriesID in create sermon body when provided', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-789' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: { ...metadata, subtitle: 'Romans', seriesID: 55 },
      tokens,
    });

    const createInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const createBody = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(createBody).toMatchObject({ seriesID: 55 });
    expect(createBody).not.toHaveProperty('subtitle');
  });

  it('omits non-positive seriesID and falls back to subtitle when provided', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-789' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: { ...metadata, subtitle: 'Romans', seriesID: 0 },
      tokens,
    });

    const createInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const createBody = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(createBody).not.toHaveProperty('seriesID');
    expect(createBody).toMatchObject({ subtitle: 'Romans' });
  });

  it('returns an error when uploadURL is not a trusted HTTPS URL', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'http://127.0.0.1/upload' }), { status: 200 })
      );

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata,
      tokens,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SERMONAUDIO_UPLOAD_URL_INVALID' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uploads large videos through SermonAudio multipart S3 instead of a single POST', async () => {
    const fetchMock = vi.mocked(global.fetch);
    const partUrl = 'https://abc.r2.cloudflarestorage.com/bucket/key';
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            guid: 'media-guid-1',
            uploadURL: 'https://upload.sermonaudio.com/video',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadId: 'upload-1' }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: partUrl }), { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 200, headers: { ETag: '"etag-1"' } }))
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(SERMONAUDIO_MULTIPART_THRESHOLD_BYTES),
      contentLength: SERMONAUDIO_MULTIPART_THRESHOLD_BYTES,
      contentType: 'video/mp4',
      metadata,
      tokens,
    });

    expect(result).toEqual({
      ok: true,
      platformVideoId: 'sermon-123',
      platformUrl: 'https://www.sermonaudio.com/sermons/sermon-123',
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(`${SERMONAUDIO_API_BASE}/v2/s3/create`);
    expect(fetchMock.mock.calls[3]?.[0]).toBe(`${SERMONAUDIO_API_BASE}/v2/s3/sign_part`);
    expect(fetchMock.mock.calls[4]?.[0]).toBe(partUrl);
    expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({ method: 'PUT' });
    expect(fetchMock.mock.calls[5]?.[0]).toBe(`${SERMONAUDIO_API_BASE}/v2/s3/complete_upload`);
  });

  it('follows a trusted 307 on the multipart part PUT', async () => {
    const fetchMock = vi.mocked(global.fetch);
    const partUrl = 'https://abc.r2.cloudflarestorage.com/bucket/key';
    const redirectedUrl = 'https://xyz.r2.cloudflarestorage.com/bucket/key';
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            guid: 'media-guid-1',
            uploadURL: 'https://upload.sermonaudio.com/video',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadId: 'upload-1' }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: partUrl }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(null, { status: 307, headers: { Location: redirectedUrl } })
      )
      .mockResolvedValueOnce(new Response('', { status: 200, headers: { ETag: '"etag-1"' } }))
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(SERMONAUDIO_MULTIPART_THRESHOLD_BYTES),
      contentLength: SERMONAUDIO_MULTIPART_THRESHOLD_BYTES,
      contentType: 'video/mp4',
      metadata,
      tokens,
    });

    expect(result).toMatchObject({ ok: true, platformVideoId: 'sermon-123' });
    expect(fetchMock.mock.calls[4]?.[0]).toBe(partUrl);
    expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({ method: 'PUT', redirect: 'manual' });
    expect(fetchMock.mock.calls[5]?.[0]).toBe(redirectedUrl);
    expect(fetchMock.mock.calls[6]?.[0]).toBe(`${SERMONAUDIO_API_BASE}/v2/s3/complete_upload`);
  });

  it('rejects a multipart part PUT redirect to an untrusted host', async () => {
    const fetchMock = vi.mocked(global.fetch);
    const partUrl = 'https://abc.r2.cloudflarestorage.com/bucket/key';
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            guid: 'media-guid-1',
            uploadURL: 'https://upload.sermonaudio.com/video',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadId: 'upload-1' }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: partUrl }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { Location: 'https://evil.example/steal' },
        })
      );

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(SERMONAUDIO_MULTIPART_THRESHOLD_BYTES),
      contentLength: SERMONAUDIO_MULTIPART_THRESHOLD_BYTES,
      metadata,
      tokens,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SERMONAUDIO_S3_PART_URL_INVALID' },
    });
  });

  it('returns part-upload failure details when the part PUT throws a nested fetch error', async () => {
    const fetchMock = vi.mocked(global.fetch);
    const partUrl = 'https://abc.r2.cloudflarestorage.com/bucket/key';
    const nested = new Error('fetch failed', { cause: new Error('unexpected redirect') });
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            guid: 'media-guid-1',
            uploadURL: 'https://upload.sermonaudio.com/video',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadId: 'upload-1' }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: partUrl }), { status: 200 }))
      .mockRejectedValue(nested);

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(SERMONAUDIO_MULTIPART_THRESHOLD_BYTES),
      contentLength: SERMONAUDIO_MULTIPART_THRESHOLD_BYTES,
      metadata,
      tokens,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SERMONAUDIO_S3_PART_UPLOAD_FAILED' },
    });
    expect(result.ok === false && result.error.details).toContain('unexpected redirect');
  });

  it('returns an error when a large video has no media guid for multipart upload', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      );

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(SERMONAUDIO_MULTIPART_THRESHOLD_BYTES),
      contentLength: SERMONAUDIO_MULTIPART_THRESHOLD_BYTES,
      metadata,
      tokens,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SERMONAUDIO_MEDIA_GUID_MISSING' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns an error when the API key is missing', async () => {
    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata,
      tokens: { accessToken: '  ', refreshToken: '' },
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SERMONAUDIO_API_KEY_MISSING' },
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('uploads a custom thumbnail from R2 after successful video upload', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/thumb' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    mockGetObjectWebStream.mockResolvedValueOnce({
      stream: makeThumbnailStream(),
      contentLength: 3,
      contentType: 'image/jpeg',
    });

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      contentType: 'video/mp4',
      metadata: {
        ...metadata,
        thumbnailR2Key: 'draft-thumbnails/user/thumb.jpg',
        thumbnailContentType: 'image/jpeg',
      },
      tokens,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sermonAudioCustomThumbnailUploaded).toBe(true);
    }
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      'https://api.sermonaudio.com/v2/node/sermons/sermon-123/encoding_options'
    );
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ videoThumbCustom: true }),
    });
    expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ uploadType: 'original-thumbnail', sermonID: 'sermon-123' }),
    });
    expect(fetchMock.mock.calls[5]?.[0]).toBe('https://upload.sermonaudio.com/thumb');
  });

  it('still succeeds when custom thumbnail upload fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sermonID: 'sermon-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/video' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(new Response('encoding failed', { status: 500 }));

    mockGetObjectWebStream.mockResolvedValueOnce({
      stream: { cancel: cancelSpy } as unknown as ReadableStream<Uint8Array>,
      contentLength: 3,
      contentType: 'image/png',
    });

    const result = await uploadToSermonAudio({
      videoStream: makeVideoStream(),
      contentLength: 3,
      metadata: {
        ...metadata,
        thumbnailR2Key: 'draft-thumbnails/user/thumb.png',
      },
      tokens,
    });

    expect(result).toEqual({
      ok: true,
      platformVideoId: 'sermon-123',
      platformUrl: 'https://www.sermonaudio.com/sermons/sermon-123',
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('SERMONAUDIO_THUMBNAIL_ENCODING_OPTIONS_FAILED')
    );
    expect(cancelSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });
});

describe('uploadSermonAudioThumbnail', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('PATCHes encoding options, creates thumbnail media, and uploads binary on success', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'https://upload.sermonaudio.com/thumb' }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    const result = await uploadSermonAudioThumbnail({
      sermonID: 'sermon-123',
      apiKey: 'sa-api-key',
      thumbnailStream: makeThumbnailStream(),
      contentLength: 3,
      contentType: 'image/jpeg',
    });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.sermonaudio.com/v2/node/sermons/sermon-123/encoding_options'
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.sermonaudio.com/v2/media');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('https://upload.sermonaudio.com/thumb');
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: 'POST',
      headers: expect.objectContaining({
        'Content-Type': 'image/jpeg',
        'Content-Length': '3',
      }),
      redirect: 'error',
    });
  });

  it('returns a structured error when encoding options PATCH fails', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('bad request', { status: 400 }));

    const result = await uploadSermonAudioThumbnail({
      sermonID: 'sermon-123',
      apiKey: 'sa-api-key',
      thumbnailStream: makeThumbnailStream(),
      contentLength: 3,
      contentType: 'image/jpeg',
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'SERMONAUDIO_THUMBNAIL_ENCODING_OPTIONS_FAILED',
      statusCode: 400,
    });
  });

  it('returns a structured error when thumbnail uploadURL is untrusted', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ uploadURL: 'http://127.0.0.1/upload' }), { status: 200 })
      );

    const result = await uploadSermonAudioThumbnail({
      sermonID: 'sermon-123',
      apiKey: 'sa-api-key',
      thumbnailStream: makeThumbnailStream(),
      contentLength: 3,
      contentType: 'image/jpeg',
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'SERMONAUDIO_THUMBNAIL_UPLOAD_FAILED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('SermonAudio processing poll budget', () => {
  it('keeps a multi-hour default processing poll budget for long sermons', () => {
    expect(SERMONAUDIO_PROCESSING_POLL_INTERVAL_MS).toBe(30_000);
    expect(SERMONAUDIO_PROCESSING_MAX_ATTEMPTS).toBe(360);
    expect(SERMONAUDIO_PROCESSING_POLL_INTERVAL_MS * SERMONAUDIO_PROCESSING_MAX_ATTEMPTS).toBe(
      10_800_000
    );
  });
});

describe('pollSermonAudioProcessing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('resolves when hasVideo is true and videoMediaStatus is ready', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          hasVideo: true,
          videoMediaStatus: 'ready',
        }),
        { status: 200 }
      )
    );

    await expect(
      pollSermonAudioProcessing({
        sermonID: 'sermon-123',
        tokens,
        intervalMs: 1000,
        maxAttempts: 3,
      })
    ).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.sermonaudio.com/v2/node/sermons/sermon-123?allowUnpublished=true',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ 'X-Api-Key': 'sa-api-key' }),
      })
    );
  });

  it('rejects when videoMediaStatus reports a failed state', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          hasVideo: true,
          videoMediaStatus: 'failed',
        }),
        { status: 200 }
      )
    );

    await expect(
      pollSermonAudioProcessing({
        sermonID: 'sermon-123',
        tokens,
        intervalMs: 1000,
        maxAttempts: 3,
      })
    ).rejects.toMatchObject({
      code: 'SERMONAUDIO_PROCESSING_FAILED',
      details: 'videoMediaStatus: failed',
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects when any media.video entry reports a failed videoMediaStatus', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          hasVideo: true,
          videoMediaStatus: 'processing',
          media: {
            video: [{ videoMediaStatus: 'failed' }],
          },
        }),
        { status: 200 }
      )
    );

    await expect(
      pollSermonAudioProcessing({
        sermonID: 'sermon-123',
        tokens,
        intervalMs: 1000,
        maxAttempts: 3,
      })
    ).rejects.toMatchObject({
      code: 'SERMONAUDIO_PROCESSING_FAILED',
      details: 'videoMediaStatus: failed',
    });
  });

  it('keeps polling when video is not ready yet', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          hasVideo: true,
          videoMediaStatus: 'processing',
        }),
        { status: 200 }
      )
    );

    const promise = pollSermonAudioProcessing({
      sermonID: 'sermon-123',
      tokens,
      intervalMs: 100,
      maxAttempts: 2,
    });

    const expectation = expect(promise).rejects.toMatchObject({
      code: 'SERMONAUDIO_PROCESSING_TIMEOUT',
    });
    await vi.runAllTimersAsync();
    await expectation;
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps polling when hasVideo is false', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          hasVideo: false,
          videoMediaStatus: 'ready',
        }),
        { status: 200 }
      )
    );

    const promise = pollSermonAudioProcessing({
      sermonID: 'sermon-123',
      tokens,
      intervalMs: 100,
      maxAttempts: 2,
    });

    const expectation = expect(promise).rejects.toMatchObject({
      code: 'SERMONAUDIO_PROCESSING_TIMEOUT',
    });
    await vi.runAllTimersAsync();
    await expectation;
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects when the abort signal fires during polling', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response(JSON.stringify({ hasVideo: false, videoMediaStatus: 'processing' }), {
        status: 200,
      })
    );

    const controller = new AbortController();
    const promise = pollSermonAudioProcessing({
      sermonID: 'sermon-123',
      tokens,
      intervalMs: 5000,
      maxAttempts: 5,
      signal: controller.signal,
    });

    await Promise.resolve();
    controller.abort(new Error('Polling aborted'));
    const expectation = expect(promise).rejects.toThrow('Polling aborted');
    await vi.advanceTimersByTimeAsync(5000);
    await expectation;
  });
});

describe('publishSermonAudio', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('PATCHes publishTimestamp when Cross Publish is disabled', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('', { status: 200 }));

    await publishSermonAudio({
      sermonID: 'sermon-123',
      tokens,
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.sermonaudio.com/v2/node/sermons/sermon-123',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ 'X-Api-Key': 'sa-api-key' }),
        body: expect.stringMatching(/"publishTimestamp":\d+/),
      })
    );
    const body = JSON.parse(String(vi.mocked(global.fetch).mock.calls[0]?.[1]?.body));
    expect(body.publishNow).toBeUndefined();
  });

  it('PATCHes publishTimestamp with socialSharingSettings when Cross Publish is enabled', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('', { status: 200 }));

    await publishSermonAudio({
      sermonID: 'sermon-123',
      tokens,
      crossPublish: {
        enabled: true,
        facebook: { postLink: true, linkMessage: 'Check this out' },
      },
      defaultTitle: 'Sunday Sermon',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.sermonaudio.com/v2/node/sermons/sermon-123',
      expect.objectContaining({
        method: 'PATCH',
        body: expect.stringContaining('"socialSharingSettings"'),
      })
    );
    const body = JSON.parse(String(vi.mocked(global.fetch).mock.calls[0]?.[1]?.body));
    expect(body.publishTimestamp).toEqual(expect.any(Number));
    expect(body.publishNow).toBeUndefined();
    expect(body.socialSharingSettings).toEqual({
      platforms: [
        {
          platform: 'facebook',
          message: 'Check this out',
          useVideoClip: false,
        },
      ],
      facebook: true,
    });
  });

  it('PATCHes an explicit publishTimestamp when provided', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('', { status: 200 }));

    await publishSermonAudio({
      sermonID: 'sermon-123',
      tokens,
      publishTimestamp: 1_782_772_962,
    });

    const body = JSON.parse(String(vi.mocked(global.fetch).mock.calls[0]?.[1]?.body));
    expect(body.publishTimestamp).toBe(1_782_772_962);
  });

  it('throws when publish request fails', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('Server error', { status: 500 }));

    await expect(
      publishSermonAudio({
        sermonID: 'sermon-123',
        tokens,
      })
    ).rejects.toMatchObject({
      code: 'SERMONAUDIO_PUBLISH_FAILED',
      statusCode: 500,
    });
  });
});
