/**
 * Client-safe draft series / playlist name resolution (no server-only imports).
 * Shared display name lives on the document root (`seriesName`); platform name fields
 * act as per-platform overrides. Platform ids stay local.
 */

import type {
  ConnectedAccountPlatform,
  DraftPlatforms,
  LetsChurchDraftFields,
  SermonAudioDraftFields,
  YouTubeDraftFields,
} from '@/types';

/**
 * Platforms that participate in shared / per-platform series metadata.
 * Order matters for promote-on-recheck and storage rewrite.
 */
export const DRAFT_SERIES_PLATFORM_ORDER = [
  'youtube',
  'sermon_audio',
  'lets_church',
] as const satisfies readonly ConnectedAccountPlatform[];

/** Platform id that participates in shared series metadata. */
export type DraftSeriesPlatform = (typeof DRAFT_SERIES_PLATFORM_ORDER)[number];

/**
 * Draft fields used to resolve the document root `seriesName` for storage.
 * @property seriesName - Shared series / playlist display name at the document root.
 * @property targets - Selected publish targets.
 * @property platforms - Per-platform series / playlist fields.
 */
export interface ResolveDraftSeriesInput {
  seriesName?: string;
  targets: readonly ConnectedAccountPlatform[];
  platforms: DraftPlatforms;
}

/**
 * Whether `platform` participates in shared series metadata.
 * @param platform - Connected account platform id.
 * @returns `true` when the platform has a series / playlist field.
 */
export function isDraftSeriesPlatform(
  platform: ConnectedAccountPlatform
): platform is DraftSeriesPlatform {
  return (DRAFT_SERIES_PLATFORM_ORDER as readonly string[]).includes(platform);
}

/**
 * Reads the per-platform series / playlist name override for override detection.
 * @param platform - Series platform id.
 * @param platforms - Draft platforms map.
 * @returns Override string, `null` clear sentinel, or `undefined` when using shared.
 */
export function getSeriesNameOverride(
  platform: DraftSeriesPlatform,
  platforms: DraftPlatforms
): string | null | undefined {
  if (platform === 'youtube') {
    const titles = platforms.youtube?.playlistTitles;
    if (titles === undefined) return undefined;
    if (titles === null) return null;
    const first = titles.find((t) => typeof t === 'string' && t.trim() !== '');
    return first !== undefined ? first : '';
  }
  if (platform === 'sermon_audio') {
    return platforms.sermon_audio?.subtitle;
  }
  return platforms.lets_church?.seriesTitle;
}

/**
 * Whether a YouTube platform entry is using the shared root series name.
 * @param fields - YouTube draft fields.
 * @returns `true` when `playlistTitles` is omitted or cleared with `null`.
 */
export function youtubeUsesSharedSeries(
  fields: Pick<YouTubeDraftFields, 'playlistTitles'> | undefined
): boolean {
  const titles = fields?.playlistTitles;
  return titles === undefined || titles === null;
}

/**
 * Whether a SermonAudio platform entry is using the shared root series name.
 * @param fields - SermonAudio draft fields.
 * @returns `true` when `subtitle` is omitted or cleared with `null`.
 */
export function sermonAudioUsesSharedSeries(
  fields: Pick<SermonAudioDraftFields, 'subtitle'> | undefined
): boolean {
  const name = fields?.subtitle;
  return name === undefined || name === null;
}

/**
 * Whether a Let's Church platform entry is using the shared root series name.
 * @param fields - Let's Church draft fields.
 * @returns `true` when `seriesTitle` is omitted or cleared with `null`.
 */
export function letsChurchUsesSharedSeries(
  fields: Pick<LetsChurchDraftFields, 'seriesTitle'> | undefined
): boolean {
  const name = fields?.seriesTitle;
  return name === undefined || name === null;
}

/**
 * Whether a platform is using the shared root series name (no name override).
 * @param platform - Series platform id.
 * @param platforms - Draft platforms map.
 * @returns `true` when the platform name field is omitted or cleared with `null`.
 */
export function platformUsesSharedSeries(
  platform: DraftSeriesPlatform,
  platforms: DraftPlatforms
): boolean {
  if (platform === 'youtube') return youtubeUsesSharedSeries(platforms.youtube);
  if (platform === 'sermon_audio') return sermonAudioUsesSharedSeries(platforms.sermon_audio);
  return letsChurchUsesSharedSeries(platforms.lets_church);
}

/**
 * Whether any selected series target has a stored per-platform series / playlist name.
 * @param input - Shared series inputs (targets + platforms).
 * @returns `true` when per-platform series names are active.
 */
export function draftHasSeriesOverrides(input: ResolveDraftSeriesInput): boolean {
  for (const platform of DRAFT_SERIES_PLATFORM_ORDER) {
    if (!input.targets.includes(platform)) continue;
    if (!platformUsesSharedSeries(platform, input.platforms)) return true;
  }
  return false;
}

/**
 * Resolves the draft document root `seriesName` for persistence.
 * When any selected series target has a per-platform name, uses the first non-empty
 * override in {@link DRAFT_SERIES_PLATFORM_ORDER}. Otherwise uses the shared name.
 * @param input - Shared series name, targets, and platforms.
 * @returns Trimmed series name to store on the draft document root (may be `''`).
 */
export function resolveDraftSeriesNameForStorage(input: ResolveDraftSeriesInput): string {
  if (draftHasSeriesOverrides(input)) {
    for (const platform of DRAFT_SERIES_PLATFORM_ORDER) {
      if (!input.targets.includes(platform)) continue;
      const override = getSeriesNameOverride(platform, input.platforms);
      if (override === undefined || override === null) continue;
      const trimmed = override.trim();
      if (trimmed) return trimmed;
    }
    return '';
  }

  return (input.seriesName ?? '').trim();
}

/**
 * Builds the single helper line under the draft Series / Playlist field for the
 * currently selected series platforms (shared or per-platform).
 * @param platforms - Selected series platforms.
 * @returns Helper copy covering optional status and create timing, or `''` when none.
 */
export function buildDraftSeriesFieldHelperText(
  platforms: readonly DraftSeriesPlatform[]
): string {
  const hasYt = platforms.includes('youtube');
  const hasSa = platforms.includes('sermon_audio');
  const hasLc = platforms.includes('lets_church');
  if (!hasYt && !hasSa && !hasLc) return '';

  const noun = hasYt ? (hasSa || hasLc ? 'playlist/series' : 'playlist') : 'series';
  const createBits: string[] = [];
  if (hasYt && hasSa) {
    createBits.push('on YouTube and SermonAudio when uploading');
  } else if (hasYt) {
    createBits.push('on YouTube when the video uploads');
  } else if (hasSa) {
    createBits.push('on SermonAudio when the sermon uploads');
  }
  if (hasLc) {
    createBits.push("on Let's Church right away");
  }

  let text = `Optional. Search or create a ${noun}.`;
  if (createBits.length === 1) {
    text += ` New names are created ${createBits[0]}.`;
  } else if (createBits.length === 2) {
    text += ` New names are created ${createBits[0]}, and ${createBits[1]}.`;
  }
  return text;
}

/**
 * Resolves the effective series / playlist display name for one platform.
 * @param input - Shared series name and platforms.
 * @param platform - Target platform.
 * @returns Trimmed display name, or `undefined` when unset / blank.
 */
export function resolveDraftSeriesNameForPlatform(
  input: ResolveDraftSeriesInput,
  platform: ConnectedAccountPlatform
): string | undefined {
  if (!isDraftSeriesPlatform(platform)) {
    return undefined;
  }
  if (!platformUsesSharedSeries(platform, input.platforms)) {
    const override = getSeriesNameOverride(platform, input.platforms);
    const trimmed = (override ?? '').trim();
    return trimmed === '' ? undefined : trimmed;
  }
  const shared = (input.seriesName ?? '').trim();
  return shared === '' ? undefined : shared;
}
