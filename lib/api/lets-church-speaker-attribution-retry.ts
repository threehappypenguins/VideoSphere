import { after } from 'next/server';
import { attributeLetsChurchSpeakersAfterTranscript } from '@/lib/platforms/lets-church';
import {
  isLetsChurchSpeakerAttributionFailure,
  LETS_CHURCH_SPEAKER_ATTRIBUTION_FAILURE_PREFIX,
  stripLetsChurchSpeakerAttributionNote,
} from '@/lib/platforms/lets-church-speaker-attribution';
import { buildMetadataForPlatform } from '@/lib/draft-upload-metadata';
import { getConnectedAccountWithTokens } from '@/lib/repositories/connected-accounts';
import { getDraftById } from '@/lib/repositories/drafts';
import {
  getPlatformUploadsByJob,
  updatePlatformUploadStatus,
} from '@/lib/repositories/platform-uploads';
import { getUploadJobById } from '@/lib/repositories/upload-jobs';
import { latestPlatformUploadsPerPlatform } from '@/lib/utils/platform-uploads';
import type { PlatformUpload } from '@/types';

/**
 * Result of validating and queueing a Let's Church speaker-attribution retry.
 */
export type LetsChurchSpeakerAttributionRetryStartResult =
  | { ok: true; platformUploadId: string; uploadId: string }
  | { ok: false; status: number; message: string };

function letsChurchSpeakerAttributionErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    const code =
      'code' in err && typeof err.code === 'string' && err.code.trim() ? err.code.trim() : null;
    return code ? `${code}: ${err.message}` : err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Finds the latest completed Let's Church row on a job that has a speaker-attribution failure.
 * @param uploads - Platform uploads for the job.
 * @returns Matching row, or `null`.
 */
export function findLetsChurchSpeakerAttributionFailureRow(
  uploads: PlatformUpload[]
): PlatformUpload | null {
  const latest = latestPlatformUploadsPerPlatform(uploads);
  for (const upload of latest) {
    if (upload.platform !== 'lets_church') continue;
    if (upload.status !== 'completed') continue;
    if (!upload.platformVideoId?.trim()) continue;
    if (!isLetsChurchSpeakerAttributionFailure(upload.errorMessage)) continue;
    return upload;
  }
  return null;
}

/**
 * Validates ownership/credentials and starts background speaker attribution for a job.
 * Clears the attribution-failure note on success; rewrites it on failure.
 * @param input - Authenticated user id and upload job id.
 * @returns Start ack, or an HTTP-style error payload for the route handler.
 */
export async function startLetsChurchSpeakerAttributionRetry(input: {
  userId: string;
  jobId: string;
}): Promise<LetsChurchSpeakerAttributionRetryStartResult> {
  const job = await getUploadJobById(input.jobId);
  if (!job || job.userId !== input.userId) {
    return { ok: false, status: 404, message: 'Upload job not found' };
  }

  if (!job.draftId) {
    return {
      ok: false,
      status: 400,
      message: 'This upload is not linked to a draft, so the speaker cannot be resolved.',
    };
  }

  const draft = await getDraftById(job.draftId);
  if (!draft || draft.userId !== input.userId) {
    return { ok: false, status: 404, message: 'Draft not found for this upload job' };
  }

  const speakerId = buildMetadataForPlatform(draft, 'lets_church').letsChurchSpeakerId?.trim();
  if (!speakerId) {
    return {
      ok: false,
      status: 400,
      message: "Draft is missing a Let's Church speaker. Set a speaker on the draft and try again.",
    };
  }

  const uploads = await getPlatformUploadsByJob(job.id);
  const platformUpload = findLetsChurchSpeakerAttributionFailureRow(uploads);
  if (!platformUpload) {
    return {
      ok: false,
      status: 400,
      message: "No completed Let's Church upload with a speaker attribution failure was found.",
    };
  }

  const uploadId = platformUpload.platformVideoId.trim();
  const account = await getConnectedAccountWithTokens(input.userId, 'lets_church');
  if (!account?.accessToken?.trim()) {
    return { ok: false, status: 400, message: "Let's Church is not connected" };
  }

  const channelId =
    platformUpload.letsChurchChannelId?.trim() || account.platformUserId.trim();
  if (!channelId) {
    return {
      ok: false,
      status: 400,
      message: "Let's Church channel ID is missing on the connected account",
    };
  }

  const apiKey = account.accessToken.trim();
  const platformUploadId = platformUpload.id;
  const existingError = platformUpload.errorMessage;
  const platformUrl = platformUpload.platformUrl || undefined;

  after(async () => {
    try {
      await attributeLetsChurchSpeakersAfterTranscript({
        apiKey,
        channelId,
        uploadId,
        speakerId,
      });

      const cleared = stripLetsChurchSpeakerAttributionNote(existingError);
      await updatePlatformUploadStatus(
        platformUploadId,
        'completed',
        uploadId,
        platformUrl,
        cleared
      );

      console.log(
        `[lets-church] Speaker attribution retry completed for platform_upload ${platformUploadId} (job ${input.jobId}, upload ${uploadId})`
      );
    } catch (err) {
      const detail = letsChurchSpeakerAttributionErrorMessage(err);
      const note = `${LETS_CHURCH_SPEAKER_ATTRIBUTION_FAILURE_PREFIX} ${detail}`;
      const withoutOld = stripLetsChurchSpeakerAttributionNote(existingError);
      const nextError = withoutOld ? `${withoutOld}; ${note}` : note;

      console.error(
        `[lets-church] Speaker attribution retry failed for platform_upload ${platformUploadId} (job ${input.jobId}, upload ${uploadId}):`,
        err
      );
      try {
        await updatePlatformUploadStatus(
          platformUploadId,
          'completed',
          uploadId,
          platformUrl,
          nextError
        );
      } catch (updateErr) {
        console.error(
          `[lets-church] Could not persist speaker attribution retry failure for platform_upload ${platformUploadId}:`,
          updateErr
        );
      }
    }
  });

  return { ok: true, platformUploadId, uploadId };
}
