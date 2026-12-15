import type { ConnectedAccountPlatform, PlatformUploadStatus } from '@/types';

/**
 * Error markers for SermonAudio failures after the media bytes were already accepted
 * (processing poll / publish / auto-publish). Upload-time failures do not persist a sermon id.
 */
const SERMONAUDIO_POST_UPLOAD_FAILURE_MARKERS = [
  'SERMONAUDIO_PROCESSING_TIMEOUT',
  'SERMONAUDIO_PROCESSING_FAILED',
  'SERMONAUDIO_POLL_FAILED',
  'SERMONAUDIO_PUBLISH_FAILED',
  'auto-publish could not run',
] as const;

/**
 * True when a SermonAudio error note is from post-upload processing/publish, not media transfer.
 * @param errorMessage - Persisted platform upload error text.
 * @returns Whether the failure is in the auto-publish / processing phase.
 */
export function isSermonAudioPostUploadErrorMessage(
  errorMessage: string | null | undefined
): boolean {
  if (!errorMessage) return false;
  const normalized = errorMessage.toLowerCase();
  return SERMONAUDIO_POST_UPLOAD_FAILURE_MARKERS.some((marker) =>
    normalized.includes(marker.toLowerCase())
  );
}

/**
 * True when SermonAudio already accepted the upload (sermon id stored after media transfer)
 * but a later processing/auto-publish step failed. R2 may be gone by design.
 * @param input - Platform row snapshot from upload history.
 * @returns Whether “Retry publish” (no re-upload) is appropriate.
 */
export function isSermonAudioPostUploadFailure(input: {
  platform: ConnectedAccountPlatform;
  status: PlatformUploadStatus;
  platformVideoId?: string | null;
  errorMessage?: string | null;
}): boolean {
  return (
    input.platform === 'sermon_audio' &&
    input.status === 'failed' &&
    Boolean(input.platformVideoId?.trim()) &&
    isSermonAudioPostUploadErrorMessage(input.errorMessage)
  );
}

/**
 * True when a failed platform row still needs the original R2 source to retry.
 * SermonAudio post-upload processing/publish failures are excluded: those rows already
 * completed media transfer (we only persist `platformVideoId` after that), so missing R2
 * is expected cleanup—not “file expired”. A bare sermon id is not enough; the error must
 * be a processing/publish marker before we suppress the expired message.
 * @param input - Failed-row snapshot from upload history.
 * @returns Whether the UI should show “Video file expired — please re-upload”.
 */
export function platformUploadNeedsSourceReupload(input: {
  platform?: ConnectedAccountPlatform;
  status: PlatformUploadStatus;
  r2FileAvailable: boolean | null;
  platformVideoId?: string | null;
  errorMessage?: string | null;
}): boolean {
  if (input.status !== 'failed' || input.r2FileAvailable !== false) {
    return false;
  }
  if (
    input.platform &&
    isSermonAudioPostUploadFailure({
      platform: input.platform,
      status: input.status,
      platformVideoId: input.platformVideoId,
      errorMessage: input.errorMessage,
    })
  ) {
    return false;
  }
  return true;
}
