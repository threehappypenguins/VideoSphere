import { afterEach, describe, expect, it, vi } from 'vitest';
import { retryYoutubeImportJob } from '@/lib/youtube-import/retry-import-client';
import type { YoutubeImportJob } from '@/types';

const failedJob: YoutubeImportJob = {
  id: 'old-job',
  userId: 'user-1',
  draftId: 'draft-1',
  sourceUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  youtubeVideoId: 'jNQXAC9IVRw',
  livestreamId: null,
  startSeconds: 10,
  endSeconds: 40,
  smartCut: true,
  status: 'failed',
  progressPercent: 70,
  errorMessage: 'boom',
  r2Key: null,
  uploadJobId: null,
  distributeQueued: false,
  $createdAt: '2026-01-01T00:00:00.000Z',
  $updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('retryYoutubeImportJob', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('re-posts the failed job parameters to /start and returns the new job id', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jobId: 'new-job' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(retryYoutubeImportJob(failedJob)).resolves.toBe('new-job');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/youtube-import/start');
    expect(JSON.parse(init.body as string)).toEqual({
      draftId: 'draft-1',
      youtubeVideoId: 'jNQXAC9IVRw',
      sourceUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      startSeconds: 10,
      endSeconds: 40,
      smartCut: true,
    });
  });

  it('includes livestreamId when the job came from a past livestream', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jobId: 'new-job' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await retryYoutubeImportJob({ ...failedJob, livestreamId: 'live-1' });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).livestreamId).toBe('live-1');
  });

  it('throws the server message when the request fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ message: 'You already have an import in progress' }),
      })
    );

    await expect(retryYoutubeImportJob(failedJob)).rejects.toThrow(
      'You already have an import in progress'
    );
  });
});
