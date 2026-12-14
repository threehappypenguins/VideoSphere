/**
 * Client-safe draft recorded-date resolution (no server-only imports).
 * Used by the draft editor and by server persistence via draft-shared-roots /
 * draft-upload-metadata.
 */

import { isValidCalendarDateString } from '@/lib/backup-filename';
import type { ConnectedAccountPlatform, DraftPlatforms } from '@/types';

/**
 * Platforms that may store `dateOverride`, in stable order for
 * {@link resolveDraftDateForStorage} when per-platform dates are active.
 * Publish targets first, then backup destinations. Vimeo and Facebook have no
 * calendar-date field.
 */
export const DRAFT_DATE_OVERRIDE_PLATFORM_ORDER = [
  'youtube',
  'sermon_audio',
  'lets_church',
  'google_drive',
  'sftp',
  'smb',
] as const satisfies readonly ConnectedAccountPlatform[];

/** Platform id that participates in shared / per-platform recorded date. */
export type DraftDateOverridePlatform = (typeof DRAFT_DATE_OVERRIDE_PLATFORM_ORDER)[number];

/**
 * Draft fields used to resolve the document root `recordedDate` for storage.
 * @property recordedDate - Shared calendar date (`YYYY-MM-DD`) at the document root.
 * @property targets - Selected publish/backup targets.
 * @property platforms - Per-platform override fields.
 */
export interface ResolveDraftDateInput {
  recordedDate?: string;
  targets: readonly ConnectedAccountPlatform[];
  platforms: DraftPlatforms;
}

/**
 * Whether `platform` is a date-override target.
 * @param platform - Connected account platform id.
 * @returns `true` when the platform stores `dateOverride`.
 */
export function isDraftDateOverridePlatform(
  platform: ConnectedAccountPlatform
): platform is DraftDateOverridePlatform {
  return (DRAFT_DATE_OVERRIDE_PLATFORM_ORDER as readonly string[]).includes(platform);
}

/**
 * Reads the stored `dateOverride` for a date-capable platform.
 * @param platforms - Draft platforms map.
 * @param platform - Date override platform.
 * @returns Override value (`undefined` / `null` mean use shared).
 */
export function getPlatformDateOverride(
  platforms: DraftPlatforms,
  platform: DraftDateOverridePlatform
): string | null | undefined {
  return platforms[platform]?.dateOverride;
}

/**
 * Whether any selected date target has a stored `dateOverride` (including explicit `''`).
 * @param input - Shared date inputs (targets + platforms).
 * @returns `true` when per-platform dates are active for storage resolution.
 */
export function draftHasDateOverrides(input: ResolveDraftDateInput): boolean {
  for (const platform of DRAFT_DATE_OVERRIDE_PLATFORM_ORDER) {
    if (!input.targets.includes(platform)) continue;
    const override = getPlatformDateOverride(input.platforms, platform);
    if (override !== undefined && override !== null) return true;
  }
  return false;
}

/**
 * Resolves the draft document root `recordedDate` for persistence.
 * When any selected target has a `dateOverride`, uses the first non-empty override in
 * {@link DRAFT_DATE_OVERRIDE_PLATFORM_ORDER} (or `''` if all blank). Otherwise uses the
 * shared recorded date.
 * @param input - Shared recorded date, targets, and platform overrides.
 * @returns Trimmed `YYYY-MM-DD` (or `''`) to store on the draft document root.
 */
export function resolveDraftDateForStorage(input: ResolveDraftDateInput): string {
  if (draftHasDateOverrides(input)) {
    for (const platform of DRAFT_DATE_OVERRIDE_PLATFORM_ORDER) {
      if (!input.targets.includes(platform)) continue;
      const override = getPlatformDateOverride(input.platforms, platform);
      if (override === undefined || override === null) continue;
      const trimmed = override.trim();
      if (trimmed) return trimmed;
    }
    return '';
  }

  return (input.recordedDate ?? '').trim();
}

/**
 * Reads a legacy platform-only calendar date still present on older draft JSON.
 * @param platforms - Draft platforms map.
 * @param platform - Date override platform.
 * @returns Legacy date string when set.
 */
function getLegacyPlatformDate(
  platforms: DraftPlatforms,
  platform: DraftDateOverridePlatform
): string | undefined {
  if (platform === 'youtube') {
    const legacy = platforms.youtube?.recordingDate;
    return typeof legacy === 'string' && legacy.trim() !== '' ? legacy.trim() : undefined;
  }
  if (platform === 'sermon_audio') {
    const legacy = platforms.sermon_audio?.preachDate;
    return typeof legacy === 'string' && legacy.trim() !== '' ? legacy.trim() : undefined;
  }
  if (platform === 'lets_church') {
    const legacy = platforms.lets_church?.publishedAt;
    return typeof legacy === 'string' && legacy.trim() !== '' ? legacy.trim() : undefined;
  }
  return undefined;
}

/**
 * Resolves the effective calendar date for one platform at upload time.
 * Prefers `dateOverride`, then a legacy platform-only date field, then shared `recordedDate`.
 * @param input - Shared recorded date and platforms.
 * @param platform - Target platform.
 * @returns Trimmed `YYYY-MM-DD`, or `undefined` when unset / blank.
 */
export function resolveDraftDateForPlatform(
  input: ResolveDraftDateInput,
  platform: ConnectedAccountPlatform
): string | undefined {
  if (!isDraftDateOverridePlatform(platform)) {
    return undefined;
  }
  const override = getPlatformDateOverride(input.platforms, platform);
  if (override !== undefined && override !== null) {
    const trimmed = override.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  const legacy = getLegacyPlatformDate(input.platforms, platform);
  if (legacy !== undefined) return legacy;
  const shared = (input.recordedDate ?? '').trim();
  return shared === '' ? undefined : shared;
}

/**
 * Validates optional `recordedDate` from a draft POST/PATCH JSON body.
 * @param value - Raw request body value (`YYYY-MM-DD` string, `null`/`''` to clear, or omitted).
 * @returns Parsed date, `null` when cleared, `undefined` when omitted, or an error message.
 */
export function parseRecordedDateFromRequestBody(
  value: unknown
):
  | { ok: true; value: string | null | undefined }
  | { ok: false; error: string } {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return {
      ok: false,
      error: 'recordedDate must be a YYYY-MM-DD string, null, or omitted',
    };
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  if (!isValidCalendarDateString(trimmed)) {
    return {
      ok: false,
      error: 'recordedDate must be a valid calendar date in YYYY-MM-DD format',
    };
  }
  return { ok: true, value: trimmed };
}
