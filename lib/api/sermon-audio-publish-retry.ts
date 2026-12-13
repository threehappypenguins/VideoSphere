import { after } from 'next/server';
import { buildMetadataForPlatform } from '@/lib/draft-upload-metadata';
import {
  pollSermonAudioProcessing,
  publishSermonAudio,
} from '@/lib/platforms/sermon-audio';
import { sermonAudioCrossPublishHasActiveSelection } from '@/lib/platforms/sermon-audio-cross-publish';
import { getConnectedAccountWithTokens } from '@/lib/repositories/connected-accounts';
import { getDraftById } from '@/lib/repositories/drafts';
import {
  getPlatformUploadsByJob,
  updatePlatformUploadStatus,
} from '@/lib/repositories/platform-uploads';
import { getUploadJobById } from '@/lib/repositories/upload-jobs';
import { isSermonAudioPostUploadFailure } from '@/lib/uploads/platform-upload-failure';
import { resolveSermonAudioTerminalUploadStatus } from '@/lib/uploads/status';
import { messageFromThrown } from '@/lib/utils/error-message';
import { latestPlatformUploadsPerPlatform } from '@/lib/utils/platform-uploads';
import type { PlatformUpload } from '@/types';

/**
 * Result of validating and queueing a SermonAudio post-upload publish retry.
 */
export type SermonAudioPublishRetryStartResult =
  | { ok: true; platformUploadId: string; sermonId: string }
  | { ok: false; status: number; message: string };

function sermonAudioPublishRetryErrorMessage(err: unknown): string {
  const detail = messageFromThrown(err);
  if (err instanceof Error && 'code' in err && typeof err.code === 'string' && err.code.trim()) {
    return `${err.code}: ${detail}`;
  }
  return detail;
}

/**
 * Finds the latest failed SermonAudio row that already has a remote sermon id.
 * @param uploads - Platform uploads for the job.
 * @returns Matching row, or `null`.
 */
export function findSermonAudioPostUploadFailureRow(
  uploads: PlatformUpload[]
): PlatformUpload | null {
  const latest = latestPlatformUploadsPerPlatform(uploads);
  for (const upload of latest) {
    if (
      !isSermonAudioPostUploadFailure({
        platform: upload.platform,
        status: upload.status,
        platformVideoId: upload.platformVideoId,
        errorMessage: upload.errorMessage,
      })
    ) {
      continue;
    }
    return upload;
  }
  return null;
}

/**
 * Validates ownership/credentials and starts background poll+publish for a job.
 * Does not require the temporary R2 object (upload already created the sermon).
 * @param input - Authenticated user id and upload job id.
 * @returns Start ack, or an HTTP-style error payload for the route handler.
 */
export async function startSermonAudioPublishRetry(input: {
  userId: string;
  jobId: string;
}): Promise<SermonAudioPublishRetryStartResult> {
  const job = await getUploadJobById(input.jobId);
  if (!job || job.userId !== input.userId) {
    return { ok: false, status: 404, message: 'Upload job not found' };
  }

  if (!job.draftId) {
    return {
      ok: false,
      status: 400,
      message: 'This upload is not linked to a draft, so publish settings cannot be resolved.',
    };
  }

  const draft = await getDraftById(job.draftId);
  if (!draft || draft.userId !== input.userId) {
    return { ok: false, status: 404, message: 'Draft not found for this upload job' };
  }

  const uploads = await getPlatformUploadsByJob(job.id);
  const platformUpload = findSermonAudioPostUploadFailureRow(uploads);
  if (!platformUpload) {
    return {
      ok: false,
      status: 400,
      message:
        'No failed SermonAudio upload with a remote sermon id was found. Re-upload is required if the file never reached SermonAudio.',
    };
  }

  const sermonId = platformUpload.platformVideoId.trim();
  const account = await getConnectedAccountWithTokens(input.userId, 'sermon_audio');
  if (!account?.accessToken?.trim()) {
    return { ok: false, status: 400, message: 'SermonAudio is not connected' };
  }

  const apiKey = account.accessToken.trim();
  const meta = buildMetadataForPlatform(draft, 'sermon_audio');
  const platformUploadId = platformUpload.id;
  const platformUrl = platformUpload.platformUrl || undefined;

  after(async () => {
    try {
      await pollSermonAudioProcessing({
        sermonID: sermonId,
        tokens: { accessToken: apiKey },
      });
      await publishSermonAudio({
        sermonID: sermonId,
        tokens: { accessToken: apiKey },
        crossPublish: meta.crossPublish,
        defaultTitle: meta.fullTitle?.trim() || meta.title?.trim(),
        defaultDescription: meta.description?.trim() || meta.moreInfoText?.trim(),
        publishTimestamp: meta.publishTimestamp,
      });

      const terminalStatus = resolveSermonAudioTerminalUploadStatus(meta.publishTimestamp);
      const scheduledAt =
        terminalStatus === 'scheduled' && meta.publishTimestamp !== undefined
          ? new Date(meta.publishTimestamp * 1000).toISOString()
          : null;
      await updatePlatformUploadStatus(
        platformUploadId,
        terminalStatus,
        sermonId,
        platformUrl,
        null,
        scheduledAt
      );

      const crossPublishActive = sermonAudioCrossPublishHasActiveSelection(meta.crossPublish);
      console.log(
        `[sermon-audio] Publish retry completed for platform_upload ${platformUploadId} (job ${input.jobId}, sermon ${sermonId}, status ${terminalStatus})` +
          (crossPublishActive ? '; Cross Publish enabled' : '')
      );
    } catch (err) {
      const detail = sermonAudioPublishRetryErrorMessage(err);

      console.error(
        `[sermon-audio] Publish retry failed for platform_upload ${platformUploadId} (job ${input.jobId}, sermon ${sermonId}):`,
        err
      );
      try {
        await updatePlatformUploadStatus(
          platformUploadId,
          'failed',
          sermonId,
          platformUrl,
          detail
        );
      } catch (updateErr) {
        console.error(
          `[sermon-audio] Could not persist publish retry failure for platform_upload ${platformUploadId}:`,
          updateErr
        );
      }
    }
  });

  return { ok: true, platformUploadId, sermonId };
}
