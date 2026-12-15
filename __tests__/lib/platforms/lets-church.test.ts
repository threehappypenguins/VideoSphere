import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformUploadMetadata, PlatformUploadTokens } from '@/lib/platforms/types';

const mockGetObjectWebStream = vi.fn();

vi.mock('@/lib/storage/r2', () => ({
  getObjectWebStream: (...args: unknown[]) => mockGetObjectWebStream(...args),
}));

vi.mock('@/lib/r2', () => ({
  getObjectWebStream: (...args: unknown[]) => mockGetObjectWebStream(...args),
}));

import {
  attributeLetsChurchSpeakersAfterTranscript,
  pollLetsChurchTranscriptReady,
  toLetsChurchVisibility,
  TRANSCRIPT_POLL_INTERVAL_MS,
  TRANSCRIPT_POLL_MAX_ATTEMPTS,
  uploadToLetsChurch,
} from '@/lib/platforms/lets-church';
import {
  isLetsChurchSpeakerAttributionFailure,
  stripLetsChurchSpeakerAttributionNote,
} from '@/lib/platforms/lets-church-speaker-attribution';
import { LETS_CHURCH_API_BASE } from '@/lib/platforms/lets-church-http';
import { isLetsChurchLicense } from '@/lib/platforms/lets-church-licenses';

function makeVideoStream(byteLength = 3): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(byteLength).fill(1));
      controller.close();
    },
  });
}

const tokens: PlatformUploadTokens = {
  accessToken: 'lc_test_key',
  refreshToken: '',
};

const metadata: PlatformUploadMetadata = {
  title: 'The Good Shepherd',
  description: 'A sermon on John 10.',
  tags: ['faith'],
  visibility: 'public',
  letsChurchLicense: 'STANDARD',
  letsChurchSpeakerId: 'speaker-1',
};

describe('toLetsChurchVisibility / isLetsChurchLicense', () => {
  it('maps shared visibility to LC uppercase values', () => {
    expect(toLetsChurchVisibility('public')).toBe('PUBLIC');
    expect(toLetsChurchVisibility('unlisted')).toBe('UNLISTED');
    expect(toLetsChurchVisibility('private')).toBe('PRIVATE');
  });

  it('validates hardcoded license enum values', () => {
    expect(isLetsChurchLicense('STANDARD')).toBe(true);
    expect(isLetsChurchLicense('CC_BY_NC_SA')).toBe(true);
    expect(isLetsChurchLicense('not-a-license')).toBe(false);
  });
});

describe('uploadToLetsChurch', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates upload, PUTs parts, and completes on success', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload: {
              id: 'upload-1',
              channelId: 'channel-1',
              watchUrl: 'https://lets.church/watch/upload-1',
            },
            multipart: {
              id: 'mp-1',
              key: 'key-1',
              partSize: 5,
              partUrls: ['https://ingest.lets.church/part-1'],
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response('', {
          status: 200,
          headers: { ETag: '"etag-1"' },
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ upload: { id: 'upload-1' } }), { status: 200 }));

    const result = await uploadToLetsChurch({
      videoStream: makeVideoStream(3),
      contentLength: 3,
      contentType: 'video/mp4',
      metadata,
      tokens,
      channelId: 'channel-1',
    });

    expect(result).toEqual({
      ok: true,
      platformVideoId: 'upload-1',
      platformUrl: 'https://lets.church/watch/upload-1',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `${LETS_CHURCH_API_BASE}/channels/channel-1/uploads`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer lc_test_key' }),
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://ingest.lets.church/part-1',
      expect.objectContaining({ method: 'PUT', redirect: 'error' })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `${LETS_CHURCH_API_BASE}/channels/channel-1/uploads/upload-1/complete`,
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('etag-1'),
      })
    );
  });

  it('returns an error when the API key is missing', async () => {
    const result = await uploadToLetsChurch({
      videoStream: makeVideoStream(),
      contentLength: 3,
      contentType: 'video/mp4',
      metadata,
      tokens: { accessToken: '' },
      channelId: 'channel-1',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'LETS_CHURCH_API_KEY_MISSING' },
    });
  });

  it('aborts multipart when file complete returns non-2xx', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload: {
              id: 'upload-1',
              channelId: 'channel-1',
              watchUrl: 'https://lets.church/watch/upload-1',
            },
            multipart: {
              id: 'mp-1',
              key: 'key-1',
              partSize: 5,
              partUrls: ['https://ingest.lets.church/part-1'],
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response('', {
          status: 200,
          headers: { ETag: '"etag-1"' },
        })
      )
      .mockResolvedValueOnce(new Response('complete failed', { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const result = await uploadToLetsChurch({
      videoStream: makeVideoStream(3),
      contentLength: 3,
      contentType: 'video/mp4',
      metadata,
      tokens,
      channelId: 'channel-1',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'LETS_CHURCH_COMPLETE_FAILED' },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `${LETS_CHURCH_API_BASE}/channels/channel-1/uploads/upload-1/abort`,
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"id":"mp-1"'),
      })
    );
  });
});

describe('transcript poll budget / attribution failure helpers', () => {
  it('keeps a multi-hour default transcriptReady poll budget for long sermons', () => {
    expect(TRANSCRIPT_POLL_INTERVAL_MS).toBe(15_000);
    expect(TRANSCRIPT_POLL_MAX_ATTEMPTS).toBe(720);
    expect(TRANSCRIPT_POLL_INTERVAL_MS * TRANSCRIPT_POLL_MAX_ATTEMPTS).toBe(10_800_000);
  });

  it('detects and strips speaker attribution failure notes', () => {
    expect(isLetsChurchSpeakerAttributionFailure(null)).toBe(false);
    expect(
      isLetsChurchSpeakerAttributionFailure(
        'Speaker attribution failed: LETS_CHURCH_TRANSCRIPT_TIMEOUT: timed out'
      )
    ).toBe(true);
    expect(
      stripLetsChurchSpeakerAttributionNote(
        'Other issue; Speaker attribution failed: LETS_CHURCH_TRANSCRIPT_TIMEOUT: timed out'
      )
    ).toBe('Other issue');
    expect(
      stripLetsChurchSpeakerAttributionNote(
        'Speaker attribution failed: LETS_CHURCH_TRANSCRIPT_TIMEOUT: timed out'
      )
    ).toBeNull();
  });
});

describe('pollLetsChurchTranscriptReady', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('waits for transcriptReady true and does not treat status ready alone as done', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ upload: { status: 'ready', transcriptReady: false } }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ upload: { status: 'ready', transcriptReady: true } }),
          { status: 200 }
        )
      );

    const promise = pollLetsChurchTranscriptReady({
      apiKey: 'lc_test_key',
      channelId: 'channel-1',
      uploadId: 'upload-1',
      intervalMs: 10,
      maxAttempts: 5,
    });

    await vi.advanceTimersByTimeAsync(20);
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('attributeLetsChurchSpeakersAfterTranscript', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('polls transcriptReady, sets primary speaker, and PUTs speaker-labels', async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      // poll upload
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ upload: { status: 'ready', transcriptReady: true } }),
          { status: 200 }
        )
      )
      // GET speaker-labels
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            transcriptReady: true,
            labels: [
              { label: 'SPEAKER_00', speakingSeconds: 120, speaker: null },
              { label: 'SPEAKER_01', speakingSeconds: 30, speaker: null },
            ],
          }),
          { status: 200 }
        )
      )
      // PUT primary-speaker
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      // PUT speaker-labels
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    await attributeLetsChurchSpeakersAfterTranscript({
      apiKey: 'lc_test_key',
      channelId: 'channel-1',
      uploadId: 'upload-1',
      speakerId: 'speaker-1',
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      `${LETS_CHURCH_API_BASE}/channels/channel-1/uploads/upload-1/primary-speaker`,
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ speakerId: 'speaker-1' }),
      })
    );

    const labelsCall = fetchMock.mock.calls[3];
    expect(labelsCall?.[0]).toBe(
      `${LETS_CHURCH_API_BASE}/channels/channel-1/uploads/upload-1/speaker-labels`
    );
    expect(labelsCall?.[1]).toEqual(
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          labels: [
            { label: 'SPEAKER_00', speakerId: 'speaker-1' },
            { label: 'SPEAKER_01', speakerId: null },
          ],
        }),
      })
    );
  });
});
