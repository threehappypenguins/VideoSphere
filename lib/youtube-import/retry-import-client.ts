import type { YoutubeImportJob } from '@/types';

/**
 * Starts a fresh YouTube import using the source, trim range, and smart-cut setting of an
 * earlier (typically failed) job. The start endpoint discards the old job for the draft first.
 * @param job - Previous import job whose parameters should be reused.
 * @returns Id of the newly created import job.
 * @throws Error with a user-facing message when the start request fails (including 409 when
 * another import is already running).
 */
export async function retryYoutubeImportJob(job: YoutubeImportJob): Promise<string> {
  const response = await fetch('/api/youtube-import/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      draftId: job.draftId,
      youtubeVideoId: job.youtubeVideoId,
      ...(job.livestreamId ? { livestreamId: job.livestreamId } : {}),
      sourceUrl: job.sourceUrl,
      startSeconds: job.startSeconds,
      endSeconds: job.endSeconds,
      smartCut: job.smartCut,
    }),
  });

  const payload = (await response.json().catch(() => null)) as {
    jobId?: string;
    message?: string;
  } | null;

  if (!response.ok || !payload?.jobId) {
    throw new Error(payload?.message ?? 'Failed to retry YouTube import');
  }

  return payload.jobId;
}
