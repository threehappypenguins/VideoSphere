/**
 * Client-safe draft title resolution (no server-only imports).
 * Used by the draft editor and by server persistence via re-export from draft-upload-metadata.
 */

import type { ConnectedAccountPlatform, DraftPlatforms } from '@/types';

/**
 * Platforms that may store `titleOverride`, in stable order for
 * {@link resolveDraftTitleForStorage} when per-platform titles are active.
 * Publish targets first, then backup destinations.
 */
export const DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER = [
  'youtube',
  'vimeo',
  'sermon_audio',
  'facebook',
  'lets_church',
  'google_drive',
  'sftp',
  'smb',
] as const satisfies readonly ConnectedAccountPlatform[];

/**
 * Draft fields used to resolve the document root `title` for storage and list labels.
 * @property title - Shared title at the document root.
 * @property targets - Selected publish targets.
 * @property platforms - Per-platform override fields.
 */
export interface ResolveDraftTitleInput {
  title: string;
  targets: readonly ConnectedAccountPlatform[];
  platforms: DraftPlatforms;
}

/**
 * Whether any selected title target has a stored `titleOverride` (including explicit `''`).
 * @param input - Shared title inputs (targets + platforms).
 * @returns `true` when per-platform titles are active for storage resolution.
 */
export function draftHasTitleOverrides(input: ResolveDraftTitleInput): boolean {
  for (const platform of DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER) {
    if (!input.targets.includes(platform)) continue;
    const override = input.platforms[platform]?.titleOverride;
    if (override !== undefined && override !== null) return true;
  }
  return false;
}

/**
 * Resolves the draft document root `title` for persistence and history labels.
 * When any selected target has a `titleOverride`, uses the first non-empty override in
 * {@link DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER} (or `''` if all blank). Otherwise uses the
 * shared title.
 * @param input - Shared title, targets, and platform overrides.
 * @returns Trimmed title to store on the draft document root.
 */
export function resolveDraftTitleForStorage(input: ResolveDraftTitleInput): string {
  if (draftHasTitleOverrides(input)) {
    for (const platform of DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER) {
      if (!input.targets.includes(platform)) continue;
      const override = input.platforms[platform]?.titleOverride;
      if (override === undefined || override === null) continue;
      const trimmed = override.trim();
      if (trimmed) return trimmed;
    }
    return '';
  }

  return input.title.trim();
}

/**
 * Whether a draft has a title that can be persisted (shared or first platform override).
 * @param input - Shared title, targets, and platform overrides.
 * @returns `true` when {@link resolveDraftTitleForStorage} would return a non-empty string.
 */
export function draftHasPersistableTitle(input: ResolveDraftTitleInput): boolean {
  return resolveDraftTitleForStorage(input) !== '';
}
