/**
 * Client-safe helpers that rewrite document-root shared metadata from per-platform
 * overrides when overrides are active (dormant-template model).
 */

import {
  resolveDraftDateForStorage,
  type ResolveDraftDateInput,
} from '@/lib/draft-date';
import {
  resolveDraftSeriesNameForStorage,
  type ResolveDraftSeriesInput,
} from '@/lib/draft-series';
import {
  resolveDraftSpeakerNameForStorage,
  type ResolveDraftSpeakerInput,
} from '@/lib/draft-speaker';
import { DRAFT_THUMBNAIL_PLATFORM_ORDER } from '@/lib/draft-thumbnail';
import {
  resolveDraftTitleForStorage,
  type ResolveDraftTitleInput,
} from '@/lib/draft-title';
import type {
  ConnectedAccountPlatform,
  DraftPlatforms,
  PlatformUploadVisibility,
} from '@/types';

/**
 * Platforms that may store description overrides, in stable order for
 * {@link resolveSharedRootsForStorage} root rewrite and modal promote-on-recheck.
 */
export const DRAFT_DESCRIPTION_OVERRIDE_PLATFORM_ORDER = [
  'youtube',
  'vimeo',
  'sermon_audio',
  'facebook',
  'lets_church',
] as const satisfies readonly ConnectedAccountPlatform[];

/**
 * Platforms that may store tags overrides, in stable order for
 * {@link resolveSharedRootsForStorage} root rewrite and modal promote-on-recheck.
 */
export const DRAFT_TAGS_OVERRIDE_PLATFORM_ORDER = [
  'youtube',
  'vimeo',
  'sermon_audio',
] as const satisfies readonly ConnectedAccountPlatform[];

/**
 * Platforms that may store visibility overrides, in stable order for
 * {@link resolveSharedRootsForStorage} root rewrite and modal promote-on-recheck.
 */
export const DRAFT_VISIBILITY_OVERRIDE_PLATFORM_ORDER = [
  'youtube',
  'vimeo',
  'lets_church',
] as const satisfies readonly ConnectedAccountPlatform[];

/**
 * Sermon Audio short title (`displayTitle`) is only valid when the full title exceeds
 * this character length (including spaces).
 */
export const SERMON_AUDIO_SHORT_TITLE_THRESHOLD = 30;

/**
 * Inputs for resolving document-root shared fields before persistence.
 * @property title - Submitted or current shared title.
 * @property description - Submitted or current shared description.
 * @property tags - Submitted or current shared tags.
 * @property recordedDate - Submitted or current shared calendar date (`YYYY-MM-DD`).
 * @property speakerName - Submitted or current shared speaker display name.
 * @property seriesName - Submitted or current shared series / playlist display name.
 * @property visibility - Submitted or current shared visibility.
 * @property targets - Selected publish/backup targets.
 * @property platforms - Merged per-platform fields (after PATCH merge when updating).
 * @property thumbnailR2Key - Submitted or current shared thumbnail R2 key.
 * @property thumbnailContentType - Submitted or current shared thumbnail content type.
 */
export interface ResolveSharedRootsInput {
  title: string;
  description: string;
  tags: string[];
  recordedDate?: string;
  speakerName?: string;
  seriesName?: string;
  visibility: PlatformUploadVisibility;
  targets: readonly ConnectedAccountPlatform[];
  platforms: DraftPlatforms;
  thumbnailR2Key?: string;
  thumbnailContentType?: string;
}

/**
 * Document-root shared fields ready for storage, plus platforms with stale SA short titles cleared.
 * @property title - Root title after override rewrite.
 * @property description - Root description after override rewrite.
 * @property tags - Root tags after override rewrite.
 * @property recordedDate - Root calendar date after override rewrite (`undefined` when empty).
 * @property speakerName - Root speaker name after override rewrite (`undefined` when empty).
 * @property seriesName - Root series / playlist name after override rewrite (`undefined` when empty).
 * @property visibility - Root visibility after override rewrite.
 * @property thumbnailR2Key - Root thumbnail key after override rewrite (`undefined` = none).
 * @property thumbnailContentType - Root thumbnail content type after override rewrite.
 * @property platforms - Platforms after clearing dead Sermon Audio `displayTitle` values.
 */
export interface ResolvedSharedRoots {
  title: string;
  description: string;
  tags: string[];
  recordedDate?: string;
  speakerName?: string;
  seriesName?: string;
  visibility: PlatformUploadVisibility;
  thumbnailR2Key?: string;
  thumbnailContentType?: string;
  platforms: DraftPlatforms;
}

/**
 * Whether `platform` is among the draft's selected targets.
 * @param targets - Selected publish/backup targets.
 * @param platform - Platform id to test.
 * @returns `true` when `platform` is selected.
 */
function isSelected(
  targets: readonly ConnectedAccountPlatform[],
  platform: ConnectedAccountPlatform
): boolean {
  return targets.includes(platform);
}

/**
 * Rewrites shared document-root fields from the first selected platform override when
 * per-platform mode is active for that field, and clears Sermon Audio `displayTitle`
 * when the effective SA title no longer needs a short title.
 * @param input - Current shared roots, targets, and merged platforms ({@link ResolveSharedRootsInput}).
 * @returns {@link ResolvedSharedRoots} roots and platforms to persist on the draft document.
 */
export function resolveSharedRootsForStorage(input: ResolveSharedRootsInput): ResolvedSharedRoots {
  const titleInput: ResolveDraftTitleInput = {
    title: input.title,
    targets: input.targets,
    platforms: input.platforms,
  };
  const title = resolveDraftTitleForStorage(titleInput);

  const dateInput: ResolveDraftDateInput = {
    recordedDate: input.recordedDate,
    targets: input.targets,
    platforms: input.platforms,
  };
  const recordedDateResolved = resolveDraftDateForStorage(dateInput);
  const recordedDate = recordedDateResolved === '' ? undefined : recordedDateResolved;

  const speakerInput: ResolveDraftSpeakerInput = {
    speakerName: input.speakerName,
    targets: input.targets,
    platforms: input.platforms,
  };
  const speakerNameResolved = resolveDraftSpeakerNameForStorage(speakerInput);
  const speakerName = speakerNameResolved === '' ? undefined : speakerNameResolved;

  const seriesInput: ResolveDraftSeriesInput = {
    seriesName: input.seriesName,
    targets: input.targets,
    platforms: input.platforms,
  };
  const seriesNameResolved = resolveDraftSeriesNameForStorage(seriesInput);
  const seriesName = seriesNameResolved === '' ? undefined : seriesNameResolved;

  let description = input.description;
  for (const platform of DRAFT_DESCRIPTION_OVERRIDE_PLATFORM_ORDER) {
    if (!isSelected(input.targets, platform)) continue;
    const override = input.platforms[platform]?.descriptionOverride;
    if (override === undefined || override === null) continue;
    description = override;
    break;
  }

  let tags = input.tags;
  for (const platform of DRAFT_TAGS_OVERRIDE_PLATFORM_ORDER) {
    if (!isSelected(input.targets, platform)) continue;
    const override = input.platforms[platform]?.tagsOverride;
    if (override === undefined || override === null) continue;
    tags = [...override];
    break;
  }

  let visibility = input.visibility;
  for (const platform of DRAFT_VISIBILITY_OVERRIDE_PLATFORM_ORDER) {
    if (!isSelected(input.targets, platform)) continue;
    const override = input.platforms[platform]?.visibilityOverride;
    if (override === undefined || override === null) continue;
    visibility = override;
    break;
  }

  let thumbnailR2Key = input.thumbnailR2Key;
  let thumbnailContentType = input.thumbnailContentType;
  for (const platform of DRAFT_THUMBNAIL_PLATFORM_ORDER) {
    if (!isSelected(input.targets, platform)) continue;
    const fields = input.platforms[platform];
    if (!fields || !('thumbnailR2KeyOverride' in fields)) continue;
    const key = fields.thumbnailR2KeyOverride;
    if (key === undefined || key === null) continue;
    thumbnailR2Key = key === '' ? undefined : key;
    const type = fields.thumbnailContentTypeOverride;
    thumbnailContentType =
      type === undefined || type === null || type === '' ? undefined : type;
    break;
  }

  const platforms = clearStaleSermonAudioDisplayTitle(input.platforms, input.targets, title);

  return {
    title,
    description,
    tags,
    ...(recordedDate !== undefined ? { recordedDate } : {}),
    ...(speakerName !== undefined ? { speakerName } : {}),
    ...(seriesName !== undefined ? { seriesName } : {}),
    visibility,
    thumbnailR2Key,
    thumbnailContentType,
    platforms,
  };
}

/**
 * Removes Sermon Audio `displayTitle` when the effective SA title is at or under the
 * short-title threshold (field is hidden and must not be uploaded).
 * @param platforms - Draft platforms map.
 * @param targets - Selected targets.
 * @param sharedTitle - Resolved shared/root title used when SA has no title override.
 * @returns Platforms with stale `displayTitle` cleared when needed.
 */
export function clearStaleSermonAudioDisplayTitle(
  platforms: DraftPlatforms,
  targets: readonly ConnectedAccountPlatform[],
  sharedTitle: string
): DraftPlatforms {
  if (!targets.includes('sermon_audio')) return platforms;
  const sa = platforms.sermon_audio;
  if (!sa?.displayTitle?.trim()) return platforms;

  const effectiveTitle =
    sa.titleOverride !== undefined && sa.titleOverride !== null
      ? sa.titleOverride
      : sharedTitle;
  if (effectiveTitle.trim().length > SERMON_AUDIO_SHORT_TITLE_THRESHOLD) {
    return platforms;
  }

  const { displayTitle: _removed, ...rest } = sa;
  return {
    ...platforms,
    sermon_audio: Object.keys(rest).length > 0 ? rest : {},
  };
}
