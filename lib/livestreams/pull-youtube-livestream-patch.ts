import type { UpdateLivestreamPatch } from '@/lib/repositories/livestreams';
import type { YouTubeLiveBroadcastPullMetadata } from '@/lib/platforms/youtube-livestream-api';
import { localStatusForYouTubeLifecycle } from '@/lib/livestreams/youtube-lifecycle';
import type { Livestream, PlatformUploadVisibility, YouTubeLivestreamFields } from '@/types';

function tagsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((tag, index) => tag === b[index]);
}

/** How long (ms) a thumbnail uploaded from VideoSphere is trusted over YouTube's reported URL. */
export const THUMBNAIL_UPLOAD_GRACE_MS = 10 * 60 * 1000;

function isRecentThumbnailUpload(thumbnailUpdatedAt: string | undefined, nowMs: number): boolean {
  const uploadedAtMs = Date.parse(thumbnailUpdatedAt?.trim() ?? '');
  if (Number.isNaN(uploadedAtMs)) {
    return false;
  }
  return nowMs - uploadedAtMs < THUMBNAIL_UPLOAD_GRACE_MS;
}

/**
 * Builds a partial livestream update from metadata fetched on YouTube.
 * YouTube is treated as the source of truth on pull — only changed fields are included.
 * The thumbnail URL is not overwritten for {@link THUMBNAIL_UPLOAD_GRACE_MS} after an upload from
 * VideoSphere, since YouTube can briefly keep reporting the previous thumbnail.
 * @param livestream - Current local livestream row.
 * @param metadata - Metadata from {@link lib/platforms/youtube-livestream-api!getYouTubeLiveBroadcastMetadata}.
 * @param nowMs - Current time in epoch milliseconds (injectable for tests).
 * @returns Patch to apply, or `null` when the local row already matches YouTube.
 */
export function buildLivestreamPatchFromYouTubeMetadata(
  livestream: Livestream,
  metadata: YouTubeLiveBroadcastPullMetadata,
  nowMs: number = Date.now()
): UpdateLivestreamPatch | null {
  const patch: UpdateLivestreamPatch = {};
  const youtubePatch: Partial<YouTubeLivestreamFields> = {};
  let hasChanges = false;

  if (metadata.title !== livestream.title) {
    patch.title = metadata.title;
    hasChanges = true;
  }

  if (metadata.description !== livestream.description) {
    patch.description = metadata.description;
    hasChanges = true;
  }

  if (!tagsEqual(metadata.tags, livestream.tags)) {
    patch.tags = [...metadata.tags];
    hasChanges = true;
  }

  const nextVisibility = metadata.privacyStatus as PlatformUploadVisibility;
  if (nextVisibility !== livestream.visibility) {
    patch.visibility = nextVisibility;
    hasChanges = true;
  }

  if (metadata.scheduledStartTime) {
    const currentStart = livestream.scheduledStartTime?.trim() ?? '';
    if (metadata.scheduledStartTime !== currentStart) {
      patch.scheduledStartTime = metadata.scheduledStartTime;
      hasChanges = true;
    }
  }

  const nextLifecycle = metadata.lifeCycleStatus;
  const currentLifecycle = livestream.youtubeLifecycleStatus ?? null;
  if (nextLifecycle !== currentLifecycle) {
    patch.youtubeLifecycleStatus = nextLifecycle;
    hasChanges = true;
  }

  const nextStatus = localStatusForYouTubeLifecycle(nextLifecycle);
  if (nextStatus !== undefined && nextStatus !== livestream.status) {
    patch.status = nextStatus;
    hasChanges = true;
  }

  const currentYoutube = livestream.platforms.youtube ?? {};

  if (metadata.categoryId && metadata.categoryId !== (currentYoutube.categoryId?.trim() ?? '')) {
    youtubePatch.categoryId = metadata.categoryId;
    hasChanges = true;
  }

  if (
    metadata.defaultAudioLanguage &&
    metadata.defaultAudioLanguage !== (currentYoutube.defaultAudioLanguage?.trim() ?? '')
  ) {
    youtubePatch.defaultAudioLanguage = metadata.defaultAudioLanguage;
    hasChanges = true;
  }

  if (
    typeof metadata.madeForKids === 'boolean' &&
    metadata.madeForKids !== currentYoutube.madeForKids
  ) {
    youtubePatch.madeForKids = metadata.madeForKids;
    hasChanges = true;
  }

  if (metadata.license && metadata.license !== currentYoutube.license) {
    youtubePatch.license = metadata.license;
    hasChanges = true;
  }

  if (
    typeof metadata.embeddable === 'boolean' &&
    metadata.embeddable !== currentYoutube.embeddable
  ) {
    youtubePatch.embeddable = metadata.embeddable;
    hasChanges = true;
  }

  // Store YouTube's own thumbnail URL (including the auto-generated default tile for broadcasts
  // without a custom thumbnail). Unsigned `i.ytimg.com/vi/<id>/…` URLs 404 for those broadcasts.
  // Skip while a thumbnail uploaded from VideoSphere is still fresh: YouTube may keep returning the
  // previous thumbnail for a while, which would overwrite the URL saved by the upload.
  const nextThumbnailUrl = metadata.thumbnailUrl?.trim();
  if (
    nextThumbnailUrl &&
    nextThumbnailUrl !== (currentYoutube.thumbnailUrl?.trim() ?? '') &&
    !isRecentThumbnailUpload(currentYoutube.thumbnailUpdatedAt, nowMs)
  ) {
    youtubePatch.thumbnailUrl = nextThumbnailUrl;
    hasChanges = true;
  }

  if (Object.keys(youtubePatch).length > 0) {
    patch.platformsPatch = { youtube: youtubePatch };
  }

  return hasChanges ? patch : null;
}
