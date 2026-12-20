/**
 * Client-safe draft speaker-name resolution (no server-only imports).
 * Shared display name lives on the document root; platform `speakerName` acts as
 * the per-platform override. Platform ids (`speakerID` / `speakerId`) stay local.
 */

import type { ConnectedAccountPlatform, DraftPlatforms } from '@/types';

/**
 * Platforms that participate in shared / per-platform speaker metadata.
 */
export const DRAFT_SPEAKER_PLATFORM_ORDER = [
  'sermon_audio',
  'lets_church',
] as const satisfies readonly ConnectedAccountPlatform[];

/** Platform id that participates in shared speaker metadata. */
export type DraftSpeakerPlatform = (typeof DRAFT_SPEAKER_PLATFORM_ORDER)[number];

/**
 * Draft fields used to resolve the document root `speakerName` for storage.
 * @property speakerName - Shared speaker display name at the document root.
 * @property targets - Selected publish targets.
 * @property platforms - Per-platform speaker fields.
 */
export interface ResolveDraftSpeakerInput {
  speakerName?: string;
  targets: readonly ConnectedAccountPlatform[];
  platforms: DraftPlatforms;
}

/**
 * Whether `platform` participates in shared speaker metadata.
 * @param platform - Connected account platform id.
 * @returns `true` when the platform has a speaker field.
 */
export function isDraftSpeakerPlatform(
  platform: ConnectedAccountPlatform
): platform is DraftSpeakerPlatform {
  return (DRAFT_SPEAKER_PLATFORM_ORDER as readonly string[]).includes(platform);
}

/**
 * Whether a platform is using the shared root speaker name (no name override).
 * @param fields - Platform fields that may include `speakerName`.
 * @returns `true` when `speakerName` is omitted or cleared with `null`.
 */
export function platformUsesSharedSpeaker(
  fields: { speakerName?: string | null } | undefined
): boolean {
  const name = fields?.speakerName;
  return name === undefined || name === null;
}

/**
 * Whether any selected speaker target has a stored per-platform `speakerName`.
 * @param input - Shared speaker inputs (targets + platforms).
 * @returns `true` when per-platform speaker names are active.
 */
export function draftHasSpeakerOverrides(input: ResolveDraftSpeakerInput): boolean {
  for (const platform of DRAFT_SPEAKER_PLATFORM_ORDER) {
    if (!input.targets.includes(platform)) continue;
    if (!platformUsesSharedSpeaker(input.platforms[platform])) return true;
  }
  return false;
}

/**
 * Resolves the draft document root `speakerName` for persistence.
 * When any selected speaker target has a per-platform name, uses the first non-empty
 * override in {@link DRAFT_SPEAKER_PLATFORM_ORDER}. Otherwise uses the shared name.
 * @param input - Shared speaker name, targets, and platforms.
 * @returns Trimmed speaker name to store on the draft document root (may be `''`).
 */
export function resolveDraftSpeakerNameForStorage(input: ResolveDraftSpeakerInput): string {
  if (draftHasSpeakerOverrides(input)) {
    for (const platform of DRAFT_SPEAKER_PLATFORM_ORDER) {
      if (!input.targets.includes(platform)) continue;
      const override = input.platforms[platform]?.speakerName;
      if (override === undefined || override === null) continue;
      const trimmed = override.trim();
      if (trimmed) return trimmed;
    }
    return '';
  }

  return (input.speakerName ?? '').trim();
}

/**
 * Resolves the effective speaker display name for one platform.
 * @param input - Shared speaker name and platforms.
 * @param platform - Target platform.
 * @returns Trimmed display name, or `undefined` when unset / blank.
 */
export function resolveDraftSpeakerNameForPlatform(
  input: ResolveDraftSpeakerInput,
  platform: ConnectedAccountPlatform
): string | undefined {
  if (!isDraftSpeakerPlatform(platform)) {
    return undefined;
  }
  const fields = input.platforms[platform];
  if (!platformUsesSharedSpeaker(fields)) {
    const trimmed = (fields?.speakerName ?? '').trim();
    return trimmed === '' ? undefined : trimmed;
  }
  const shared = (input.speakerName ?? '').trim();
  return shared === '' ? undefined : shared;
}
