/**
 * Draft `document` JSON → per-platform upload metadata at distribute time.
 *
 * Stored shape:
 * - **Shared:** `targets`, `title`, `description`, `visibility`, `tags` (one list for all targets)
 * - **Per platform:** `platforms.youtube` / `platforms.vimeo` / `platforms.sermon_audio` (e.g. YouTube `categoryId`, Vimeo `categoryUris`, SermonAudio sermon fields);
 *   backup targets (`platforms.sftp` / `platforms.smb`) are carried through as empty objects until fields exist.
 */

import { normalizeDraftLabelList } from '@/lib/draft-labels';
import type { PlatformUploadMetadata } from '@/lib/platforms/types';
import { normalizeBackupFileNameSettings } from '@/lib/backup-filename';
import { resolveDraftDateForPlatform } from '@/lib/draft-date';
import { resolveDraftSeriesNameForPlatform } from '@/lib/draft-series';
import { resolveDraftSpeakerNameForPlatform } from '@/lib/draft-speaker';
import { formatSermonAudioKeywordsFromTags } from '@/lib/platforms/sermon-audio-tags';
import { normalizeSermonAudioCrossPublishSettings } from '@/lib/platforms/sermon-audio-cross-publish';
import { normalizeVimeoContentRatingCodes } from '@/lib/platforms/vimeo-content-rating';
import { uniqueTrimmedPlaylistTitles } from '@/lib/platforms/youtube';
import {
  CONNECTED_ACCOUNT_PLATFORMS,
  type BackupFileNameSettings,
  type ConnectedAccountPlatform,
  type Draft,
  type DraftPlatforms,
  type PlatformUploadVisibility,
  type VimeoVideoLicense,
  type YouTubeDraftFields,
  type VimeoDraftFields,
  type PerPlatformCopyOverrides,
  type PerPlatformDateOverride,
  type PerPlatformOverrides,
  type SermonAudioDraftFields,
  type SftpDraftFields,
  type SmbDraftFields,
  type GoogleDriveDraftFields,
  type FacebookDraftFields,
  type LetsChurchDraftFields,
  type LetsChurchLicense,
} from '@/types';
import { isLetsChurchLicense } from '@/lib/platforms/lets-church-licenses';

/**
 * Defines the DEFAULT_DRAFT_VISIBILITY constant.
 */
export const DEFAULT_DRAFT_VISIBILITY: PlatformUploadVisibility = 'public';

export { MAX_DRAFT_TITLE_LENGTH } from '@/lib/youtube-metadata-limits';

export {
  DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER,
  draftHasPersistableTitle,
  draftHasTitleOverrides,
  resolveDraftTitleForStorage,
  type ResolveDraftTitleInput,
} from '@/lib/draft-title';

export {
  DRAFT_DATE_OVERRIDE_PLATFORM_ORDER,
  draftHasDateOverrides,
  isDraftDateOverridePlatform,
  parseRecordedDateFromRequestBody,
  resolveDraftDateForPlatform,
  resolveDraftDateForStorage,
  type DraftDateOverridePlatform,
  type ResolveDraftDateInput,
} from '@/lib/draft-date';

export {
  DRAFT_SPEAKER_PLATFORM_ORDER,
  draftHasSpeakerOverrides,
  isDraftSpeakerPlatform,
  platformUsesSharedSpeaker,
  resolveDraftSpeakerNameForPlatform,
  resolveDraftSpeakerNameForStorage,
  type DraftSpeakerPlatform,
  type ResolveDraftSpeakerInput,
} from '@/lib/draft-speaker';

export {
  DRAFT_SERIES_PLATFORM_ORDER,
  draftHasSeriesOverrides,
  isDraftSeriesPlatform,
  platformUsesSharedSeries,
  resolveDraftSeriesNameForPlatform,
  resolveDraftSeriesNameForStorage,
  type DraftSeriesPlatform,
  type ResolveDraftSeriesInput,
} from '@/lib/draft-series';

export {
  clearStaleSermonAudioDisplayTitle,
  resolveSharedRootsForStorage,
  SERMON_AUDIO_SHORT_TITLE_THRESHOLD,
  type ResolveSharedRootsInput,
  type ResolvedSharedRoots,
} from '@/lib/draft-shared-roots';

/** String column max; entire `document` must serialize under this. */
export const MAX_DRAFT_DOCUMENT_CHARS = 16_383;

/**
 * Provides draft document too large error behavior.
 */
export class DraftDocumentTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DraftDocumentTooLargeError';
  }
}

/** Throws {@link DraftDocumentTooLargeError} if JSON is too large for the `drafts.document` column. */
export function assertDraftDocumentJsonWithinLimit(json: string): void {
  if (json.length > MAX_DRAFT_DOCUMENT_CHARS) {
    throw new DraftDocumentTooLargeError(
      `Draft document JSON is ${json.length} characters; storage allows at most ${MAX_DRAFT_DOCUMENT_CHARS} in the document column. Shorten description, tags, or platform-specific fields.`
    );
  }
}

const VISIBILITY_SET = new Set<PlatformUploadVisibility>(['public', 'unlisted', 'private']);

const PLATFORM_SET = new Set<string>(CONNECTED_ACCOUNT_PLATFORMS);

/**
 * Executes is connected account platform.
 * @param value - Input value for value.
 * @returns The computed result.
 */
export function isConnectedAccountPlatform(value: unknown): value is ConnectedAccountPlatform {
  return typeof value === 'string' && PLATFORM_SET.has(value);
}

/**
 * Executes is platform upload visibility.
 * @param value - Input value for value.
 * @returns The computed result.
 */
export function isPlatformUploadVisibility(value: unknown): value is PlatformUploadVisibility {
  return typeof value === 'string' && VISIBILITY_SET.has(value as PlatformUploadVisibility);
}

/** API / loose values → visibility (invalid → public). */
export function visibilityFromRow(value: unknown): PlatformUploadVisibility {
  return isPlatformUploadVisibility(value) ? value : DEFAULT_DRAFT_VISIBILITY;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeTagList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((t): t is string => typeof t === 'string');
}

function parseTargetsFromDocument(value: unknown): ConnectedAccountPlatform[] {
  if (!Array.isArray(value)) return [];
  const out = value.filter(isConnectedAccountPlatform);
  return [...new Set(out)];
}

/**
 * Tags at document root. If missing, derive from legacy `platforms.*.tags` (first non-empty).
 */
function tagsFromDocumentObject(o: Record<string, unknown>): string[] {
  const top = normalizeTagList(o.tags);
  if (top.length > 0) return top;

  const platforms = o.platforms;
  if (!isPlainObject(platforms)) return [];

  const yt = platforms.youtube;
  if (isPlainObject(yt)) {
    const fromYt = normalizeTagList(yt.tags);
    if (fromYt.length > 0) return fromYt;
  }
  const vm = platforms.vimeo;
  if (isPlainObject(vm)) {
    const fromVm = normalizeTagList(vm.tags);
    if (fromVm.length > 0) return fromVm;
  }
  return [];
}

function trimStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

/**
 * Normalizes a thumbnail override string when the key is present on stored draft JSON.
 * Preserves an explicit empty string so per-platform "no thumbnail" round-trips reliably.
 * @param v - Raw field value from draft document JSON.
 * @returns Trimmed key, `''` when explicitly empty, or `undefined` when not a string.
 */
function normalizePresentThumbnailOverrideString(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  return trimmed === '' ? '' : trimmed;
}

/**
 * Normalizes a title/description override string when the key is present.
 * Preserves an explicit empty string so per-platform blanks round-trip (do not fall back to shared).
 * @param v - Raw field value from draft document JSON or PATCH body.
 * @returns Trimmed value, `''` when explicitly empty, or `undefined` when not a string.
 */
function normalizePresentCopyOverrideString(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  return trimmed === '' ? '' : trimmed;
}

/**
 * Applies a string copy-override PATCH field (`titleOverride` / `descriptionOverride`).
 * @param value - Raw patch value (`null` clears; `''` keeps explicit blank).
 * @returns Stored override value, or `undefined` when cleared / invalid.
 */
function mergeStringCopyOverridePatch(value: unknown): string | undefined {
  if (value === null) return undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? '' : trimmed;
}

/**
 * Normalizes `dateOverride`, migrating a legacy calendar-date field when present.
 * @param o - Raw platform fields object.
 * @param legacyKey - Former platform-only date key (`recordingDate` / `preachDate` / `publishedAt`).
 * @returns Object with `dateOverride` when set, otherwise empty.
 */
function normalizeDateOverrideFields(
  o: Record<string, unknown>,
  legacyKey?: 'recordingDate' | 'preachDate' | 'publishedAt'
): Pick<PerPlatformDateOverride, 'dateOverride'> {
  if ('dateOverride' in o) {
    const dateOverride = normalizePresentCopyOverrideString(o.dateOverride);
    return dateOverride !== undefined ? { dateOverride } : {};
  }
  if (legacyKey !== undefined && legacyKey in o) {
    const legacy = normalizePresentCopyOverrideString(o[legacyKey]);
    return legacy !== undefined ? { dateOverride: legacy } : {};
  }
  return {};
}

/**
 * Converts a `YYYY-MM-DD` (or already-ISO) value to Let's Church `publishedAt` ISO.
 * @param raw - Calendar date or ISO string.
 * @returns ISO timestamp string.
 */
function letsChurchPublishedAtFromCalendarDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const localMidnight = new Date(`${raw}T00:00:00`);
    return Number.isNaN(localMidnight.getTime()) ? raw : localMidnight.toISOString();
  }
  return raw;
}

/**
 * Builds backup naming for a destination, overlaying the resolved shared/per-platform date.
 * An explicit blank `dateOverride` (`''`) is distinct from an unset date: it suppresses the
 * date-derived filename prefix and year folder for that destination instead of falling back
 * to shared/`backupNaming` defaults (often today).
 * @param draft - Draft with shared `backupNaming` and `recordedDate`.
 * @param platform - Backup destination platform.
 * @returns Backup naming with `datePrefixDate` from the resolved date when available.
 */
function resolveBackupNamingForPlatform(
  draft: Draft,
  platform: 'google_drive' | 'sftp' | 'smb'
): BackupFileNameSettings | undefined {
  const base = draft.backupNaming;
  const override = draft.platforms[platform]?.dateOverride;
  if (override !== undefined && override !== null && override.trim() === '') {
    return normalizeBackupFileNameSettings({
      ...base,
      datePrefixEnabled: false,
      yearFolderEnabled: false,
    });
  }
  const resolvedDate = resolveDraftDateForPlatform(
    { recordedDate: draft.recordedDate, targets: draft.targets, platforms: draft.platforms },
    platform
  );
  if (resolvedDate === undefined) {
    return base;
  }
  return normalizeBackupFileNameSettings({
    ...base,
    datePrefixDate: resolvedDate,
  });
}

function stringList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((x): x is string => typeof x === 'string')
    .map((s) => s.trim())
    .filter(Boolean);
  return out;
}

function normalizePerPlatformTitleDescriptionOverrides(
  o: Record<string, unknown>
): Pick<PerPlatformCopyOverrides, 'titleOverride' | 'descriptionOverride'> {
  const out: Pick<PerPlatformCopyOverrides, 'titleOverride' | 'descriptionOverride'> = {};
  if ('titleOverride' in o) {
    const titleOverride = normalizePresentCopyOverrideString(o.titleOverride);
    if (titleOverride !== undefined) out.titleOverride = titleOverride;
  }
  if ('descriptionOverride' in o) {
    const descriptionOverride = normalizePresentCopyOverrideString(o.descriptionOverride);
    if (descriptionOverride !== undefined) out.descriptionOverride = descriptionOverride;
  }
  return out;
}

function normalizePerPlatformCopyOverrides(
  o: Record<string, unknown>
): Pick<PerPlatformCopyOverrides, 'titleOverride' | 'descriptionOverride' | 'tagsOverride'> {
  const out: Pick<
    PerPlatformCopyOverrides,
    'titleOverride' | 'descriptionOverride' | 'tagsOverride'
  > = {
    ...normalizePerPlatformTitleDescriptionOverrides(o),
  };
  if (Array.isArray(o.tagsOverride)) {
    out.tagsOverride = normalizeTagList(o.tagsOverride)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return out;
}

function normalizeThumbnailOverrideFields(
  o: Record<string, unknown>
): Pick<PerPlatformOverrides, 'thumbnailR2KeyOverride' | 'thumbnailContentTypeOverride'> {
  const out: Pick<PerPlatformOverrides, 'thumbnailR2KeyOverride' | 'thumbnailContentTypeOverride'> =
    {};

  if ('thumbnailR2KeyOverride' in o) {
    const thumbnailR2KeyOverride = normalizePresentThumbnailOverrideString(
      o.thumbnailR2KeyOverride
    );
    if (thumbnailR2KeyOverride !== undefined) {
      out.thumbnailR2KeyOverride = thumbnailR2KeyOverride;
    }
  }
  if ('thumbnailContentTypeOverride' in o) {
    const thumbnailContentTypeOverride = normalizePresentThumbnailOverrideString(
      o.thumbnailContentTypeOverride
    );
    if (thumbnailContentTypeOverride !== undefined) {
      out.thumbnailContentTypeOverride = thumbnailContentTypeOverride;
    }
  }

  return out;
}

function normalizePerPlatformOverrideFields(
  o: Record<string, unknown>
): Pick<
  YouTubeDraftFields,
  | 'titleOverride'
  | 'descriptionOverride'
  | 'tagsOverride'
  | 'visibilityOverride'
  | 'thumbnailR2KeyOverride'
  | 'thumbnailContentTypeOverride'
> {
  const visibilityOverride = isPlatformUploadVisibility(o.visibilityOverride)
    ? o.visibilityOverride
    : undefined;

  return {
    ...normalizePerPlatformCopyOverrides(o),
    ...(visibilityOverride !== undefined ? { visibilityOverride } : {}),
    ...normalizeThumbnailOverrideFields(o),
  };
}

const YT_LICENSE = new Set(['youtube', 'creativeCommon']);

const VIMEO_LICENSE = new Set<VimeoVideoLicense>([
  'by',
  'by-nc',
  'by-nc-nd',
  'by-nc-sa',
  'by-nd',
  'by-sa',
  'cc0',
]);

function normalizeYoutubeFields(y: Record<string, unknown>): YouTubeDraftFields {
  const categoryId = trimStr(y.categoryId);
  const madeForKids = typeof y.madeForKids === 'boolean' ? y.madeForKids : undefined;
  const defaultLanguage = trimStr(y.defaultLanguage);
  const defaultAudioLanguage = trimStr(y.defaultAudioLanguage);
  const embeddable = typeof y.embeddable === 'boolean' ? y.embeddable : undefined;
  const lic = trimStr(y.license);
  const license = lic && YT_LICENSE.has(lic) ? (lic as YouTubeDraftFields['license']) : undefined;
  const notifySubscribers =
    typeof y.notifySubscribers === 'boolean' ? y.notifySubscribers : undefined;
  const publishAt = trimStr(y.publishAt);
  let playlistIds: string[] | undefined;
  if (Array.isArray(y.playlistIds)) {
    playlistIds = y.playlistIds
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  let playlistTitles: string[] | undefined;
  if (Array.isArray(y.playlistTitles)) {
    playlistTitles = y.playlistTitles
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  // `null` clear sentinel in stored JSON → omit (shared series mode).

  return {
    ...normalizePerPlatformOverrideFields(y),
    ...normalizeDateOverrideFields(y, 'recordingDate'),
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(madeForKids !== undefined ? { madeForKids } : {}),
    ...(defaultLanguage !== undefined ? { defaultLanguage } : {}),
    ...(defaultAudioLanguage !== undefined ? { defaultAudioLanguage } : {}),
    ...(embeddable !== undefined ? { embeddable } : {}),
    ...(license !== undefined ? { license } : {}),
    ...(notifySubscribers !== undefined ? { notifySubscribers } : {}),
    ...(publishAt !== undefined ? { publishAt } : {}),
    ...(playlistIds !== undefined ? { playlistIds } : {}),
    ...(playlistTitles !== undefined ? { playlistTitles } : {}),
    ...(y.isShort === true ? { isShort: true } : {}),
  };
}

function normalizeVimeoContentRating(value: unknown): string[] | undefined {
  if (value === null) {
    return undefined;
  }
  return normalizeVimeoContentRatingCodes(value);
}

/** Trims, drops empties, and dedupes category URIs in first-seen order. */
function uniqueTrimmedVimeoCategoryUris(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const uris: string[] = [];

  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const uri = raw.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    uris.push(uri);
  }

  return uris;
}

function normalizeVimeoCategoryUris(v: Record<string, unknown>): string[] | undefined {
  if (!Array.isArray(v.categoryUris)) {
    return undefined;
  }

  const uris = uniqueTrimmedVimeoCategoryUris(v.categoryUris);
  return uris.length > 0 ? uris : undefined;
}

function normalizeVimeoFields(v: Record<string, unknown>): VimeoDraftFields {
  const categoryUris = normalizeVimeoCategoryUris(v);
  let license: VimeoVideoLicense | null | undefined;
  if (v.license === null) {
    license = null;
  } else {
    const licRaw = trimStr(v.license);
    license =
      licRaw && VIMEO_LICENSE.has(licRaw as VimeoVideoLicense)
        ? (licRaw as VimeoVideoLicense)
        : undefined;
  }
  const contentRating = normalizeVimeoContentRating(v.contentRating);

  return {
    ...normalizePerPlatformOverrideFields(v),
    ...(categoryUris !== undefined ? { categoryUris } : {}),
    ...(license !== undefined ? { license } : {}),
    ...(contentRating !== undefined ? { contentRating } : {}),
  };
}

function normalizeFacebookFields(f: Record<string, unknown>): FacebookDraftFields {
  const videoState =
    f.videoState === 'PUBLISHED' || f.videoState === 'SCHEDULED' ? f.videoState : undefined;
  const scheduledPublishTime =
    typeof f.scheduledPublishTime === 'number' && Number.isFinite(f.scheduledPublishTime)
      ? Math.floor(f.scheduledPublishTime)
      : undefined;

  return {
    ...normalizePerPlatformTitleDescriptionOverrides(f),
    ...normalizeThumbnailOverrideFields(f),
    ...(videoState !== undefined ? { videoState } : {}),
    ...(scheduledPublishTime !== undefined ? { scheduledPublishTime } : {}),
  };
}

/**
 * Normalizes a per-platform speaker name override when the key is present.
 * @param o - Raw platform fields object.
 * @returns Object with `speakerName` when set (including explicit `''`).
 */
function normalizeSpeakerNameOverrideFields(
  o: Record<string, unknown>
): { speakerName?: string } {
  if (!('speakerName' in o)) return {};
  const speakerName = normalizePresentCopyOverrideString(o.speakerName);
  return speakerName !== undefined ? { speakerName } : {};
}

/**
 * Normalizes a per-platform series title override when the key is present.
 * @param o - Raw platform fields object.
 * @param key - Platform series title key (`subtitle` / `seriesTitle`).
 * @returns Object with the title key when set (including explicit `''`).
 */
function normalizeSeriesTitleOverrideFields<K extends 'subtitle' | 'seriesTitle'>(
  o: Record<string, unknown>,
  key: K
): Partial<Record<K, string>> {
  if (!(key in o)) return {};
  const value = normalizePresentCopyOverrideString(o[key]);
  return value !== undefined ? ({ [key]: value } as Partial<Record<K, string>>) : {};
}

function normalizeLetsChurchFields(lc: Record<string, unknown>): LetsChurchDraftFields {
  const licenseRaw = trimStr(lc.license);
  const license: LetsChurchLicense | undefined =
    licenseRaw && isLetsChurchLicense(licenseRaw) ? licenseRaw : undefined;
  const commentsEnabled =
    typeof lc.commentsEnabled === 'boolean' ? lc.commentsEnabled : undefined;
  const downloadsEnabled =
    typeof lc.downloadsEnabled === 'boolean' ? lc.downloadsEnabled : undefined;
  const scheduledPublishAt = trimStr(lc.scheduledPublishAt);
  const seriesId = trimStr(lc.seriesId);
  const speakerId = trimStr(lc.speakerId);
  const visibilityOverride = isPlatformUploadVisibility(lc.visibilityOverride)
    ? lc.visibilityOverride
    : undefined;
  // Schedule mode owns publish timing; do not migrate publishedAt into dateOverride then.
  const dateOverrideFields =
    scheduledPublishAt !== undefined ? {} : normalizeDateOverrideFields(lc, 'publishedAt');

  return {
    ...normalizePerPlatformTitleDescriptionOverrides(lc),
    ...normalizeThumbnailOverrideFields(lc),
    ...dateOverrideFields,
    ...normalizeSpeakerNameOverrideFields(lc),
    ...normalizeSeriesTitleOverrideFields(lc, 'seriesTitle'),
    ...(visibilityOverride !== undefined ? { visibilityOverride } : {}),
    ...(license !== undefined ? { license } : {}),
    ...(commentsEnabled !== undefined ? { commentsEnabled } : {}),
    ...(downloadsEnabled !== undefined ? { downloadsEnabled } : {}),
    ...(scheduledPublishAt !== undefined ? { scheduledPublishAt } : {}),
    ...(seriesId !== undefined ? { seriesId } : {}),
    ...(speakerId !== undefined ? { speakerId } : {}),
  };
}

function resolveSermonAudioAutoPublishOnProcessed(
  fields: Pick<SermonAudioDraftFields, 'autoPublishOnProcessed' | 'publishTimestamp'> | undefined
): boolean {
  if (fields?.publishTimestamp !== undefined) return false;
  return fields?.autoPublishOnProcessed !== false;
}

function normalizeSermonAudioFields(sa: Record<string, unknown>): SermonAudioDraftFields {
  const speakerID =
    typeof sa.speakerID === 'number' && Number.isInteger(sa.speakerID) && sa.speakerID > 0
      ? sa.speakerID
      : undefined;
  const eventType = trimStr(sa.eventType);
  const seriesID =
    typeof sa.seriesID === 'number' && Number.isInteger(sa.seriesID) && sa.seriesID > 0
      ? sa.seriesID
      : undefined;
  const bibleText = trimStr(sa.bibleText);
  const displayTitle = trimStr(sa.displayTitle);
  const languageCode = trimStr(sa.languageCode);
  const autoPublishOnProcessed =
    typeof sa.autoPublishOnProcessed === 'boolean' ? sa.autoPublishOnProcessed : undefined;
  const publishTimestamp =
    typeof sa.publishTimestamp === 'number' && Number.isFinite(sa.publishTimestamp)
      ? Math.floor(sa.publishTimestamp)
      : typeof sa.publishDate === 'string' && sa.publishDate.trim() !== ''
        ? (() => {
            const parsed = Date.parse(sa.publishDate.trim());
            return Number.isNaN(parsed) ? undefined : Math.floor(parsed / 1000);
          })()
        : undefined;
  const crossPublish = normalizeSermonAudioCrossPublishSettings(sa.crossPublish);

  return {
    ...normalizePerPlatformCopyOverrides(sa),
    ...normalizeThumbnailOverrideFields(sa),
    ...normalizeDateOverrideFields(sa, 'preachDate'),
    ...normalizeSpeakerNameOverrideFields(sa),
    ...normalizeSeriesTitleOverrideFields(sa, 'subtitle'),
    ...(speakerID !== undefined ? { speakerID } : {}),
    ...(eventType !== undefined ? { eventType } : {}),
    ...(seriesID !== undefined ? { seriesID } : {}),
    ...(bibleText !== undefined ? { bibleText } : {}),
    ...(displayTitle !== undefined ? { displayTitle } : {}),
    ...(languageCode !== undefined ? { languageCode } : {}),
    ...(autoPublishOnProcessed !== undefined ? { autoPublishOnProcessed } : {}),
    ...(publishTimestamp !== undefined ? { publishTimestamp } : {}),
    ...(crossPublish !== undefined ? { crossPublish } : {}),
  };
}

/** Normalizes backup destination title and date override fields. */
function normalizeBackupOverrideFields(
  value: Record<string, unknown>
): Pick<PerPlatformCopyOverrides, 'titleOverride'> & Pick<PerPlatformDateOverride, 'dateOverride'> {
  return {
    ...normalizePerPlatformTitleDescriptionOverrides(value),
    ...normalizeDateOverrideFields(value),
  };
}

/** Backup destinations; preserve `{}` when sent by clients with no overrides. */
function normalizeGoogleDriveFields(value: Record<string, unknown>): GoogleDriveDraftFields {
  return normalizeBackupOverrideFields(value);
}

/** Backup destinations; preserve `{}` when sent by clients with no overrides. */
function normalizeSftpFields(value: Record<string, unknown>): SftpDraftFields {
  return normalizeBackupOverrideFields(value);
}

/** Backup destinations; preserve `{}` when sent by clients with no overrides. */
function normalizeSmbFields(value: Record<string, unknown>): SmbDraftFields {
  return normalizeBackupOverrideFields(value);
}

/**
 * Executes normalize draft platforms.
 * @param value - Input value for value.
 * @returns The computed result.
 */
export function normalizeDraftPlatforms(value: unknown): DraftPlatforms {
  if (!isPlainObject(value)) return {};
  const out: DraftPlatforms = {};

  if (isPlainObject(value.youtube)) {
    const yb = normalizeYoutubeFields(value.youtube);
    out.youtube = Object.keys(yb).length > 0 ? yb : undefined;
  }

  if (isPlainObject(value.vimeo)) {
    const vm = normalizeVimeoFields(value.vimeo);
    out.vimeo = Object.keys(vm).length > 0 ? vm : undefined;
  }

  if (isPlainObject(value.sermon_audio)) {
    const sa = normalizeSermonAudioFields(value.sermon_audio);
    out.sermon_audio = Object.keys(sa).length > 0 ? sa : undefined;
  }

  if (isPlainObject(value.facebook)) {
    const fb = normalizeFacebookFields(value.facebook);
    out.facebook = Object.keys(fb).length > 0 ? fb : undefined;
  }

  if (isPlainObject(value.lets_church)) {
    const lc = normalizeLetsChurchFields(value.lets_church);
    out.lets_church = Object.keys(lc).length > 0 ? lc : undefined;
  }

  if (isPlainObject(value.google_drive)) {
    const gd = normalizeGoogleDriveFields(value.google_drive);
    out.google_drive = Object.keys(gd).length > 0 ? gd : {};
  }

  if (isPlainObject(value.sftp)) {
    const sftp = normalizeSftpFields(value.sftp);
    out.sftp = Object.keys(sftp).length > 0 ? sftp : {};
  }

  if (isPlainObject(value.smb)) {
    const smb = normalizeSmbFields(value.smb);
    out.smb = Object.keys(smb).length > 0 ? smb : {};
  }

  return out;
}

/** Shape stored in the `document` column (JSON). */
export interface DraftDocumentStored {
  targets: readonly ConnectedAccountPlatform[];
  title: string;
  description: string;
  visibility: PlatformUploadVisibility;
  tags: string[];
  /** Shared calendar / recording date (`YYYY-MM-DD`). */
  recordedDate?: string;
  /** Shared speaker display name for SermonAudio / Let's Church. */
  speakerName?: string;
  /** Shared series / playlist display name for YouTube / SermonAudio / Let's Church. */
  seriesName?: string;
  /** Organizational draft labels (VideoSphere-only; not sent to platforms). */
  labels: string[];
  platforms: DraftPlatforms;
  backupNaming?: BackupFileNameSettings;
  /** R2 key for draft thumbnail; omitted when unset. */
  thumbnailR2Key?: string;
  thumbnailContentType?: string;
  /**
   * When this draft was first used to create an upload job.
   * Stored in the draft `document` JSON to avoid an expensive usage scan.
   */
  usedInUploadAt?: string;
}

/**
 * Executes stringify draft document for storage.
 * @param d - Input value for d.
 * @returns The computed result.
 */
export function stringifyDraftDocumentForStorage(d: DraftDocumentStored): string {
  const recordedDate =
    typeof d.recordedDate === 'string' && d.recordedDate.trim() !== ''
      ? d.recordedDate.trim()
      : undefined;
  const speakerName =
    typeof d.speakerName === 'string' && d.speakerName.trim() !== ''
      ? d.speakerName.trim()
      : undefined;
  const seriesName =
    typeof d.seriesName === 'string' && d.seriesName.trim() !== ''
      ? d.seriesName.trim()
      : undefined;
  return JSON.stringify({
    targets: d.targets,
    title: d.title,
    description: d.description,
    visibility: d.visibility,
    tags: d.tags,
    ...(recordedDate !== undefined ? { recordedDate } : {}),
    ...(speakerName !== undefined ? { speakerName } : {}),
    ...(seriesName !== undefined ? { seriesName } : {}),
    ...(d.labels.length > 0 ? { labels: d.labels } : {}),
    platforms: d.platforms,
    ...(d.backupNaming !== undefined ? { backupNaming: d.backupNaming } : {}),
    ...(typeof d.thumbnailR2Key === 'string' && d.thumbnailR2Key.trim() !== ''
      ? {
          thumbnailR2Key: d.thumbnailR2Key.trim(),
          ...(typeof d.thumbnailContentType === 'string' && d.thumbnailContentType.trim() !== ''
            ? { thumbnailContentType: d.thumbnailContentType.trim() }
            : {}),
        }
      : {}),
    ...(typeof d.usedInUploadAt === 'string' && d.usedInUploadAt.trim() !== ''
      ? { usedInUploadAt: d.usedInUploadAt }
      : {}),
  });
}

function emptyDraftDocument(): DraftDocumentStored {
  return {
    targets: [],
    title: '',
    description: '',
    visibility: DEFAULT_DRAFT_VISIBILITY,
    tags: [],
    labels: [],
    platforms: {},
    backupNaming: normalizeBackupFileNameSettings(undefined),
  };
}

/**
 * Seeds root `recordedDate` from legacy platform-only date fields when missing.
 * Does not use `backupNaming.datePrefixDate` — that field is often filled with
 * today's date by normalization and would incorrectly stamp every draft.
 * @param recordedDate - Explicit root date from document JSON.
 * @param platforms - Normalized platforms (legacy dates already migrated to `dateOverride`).
 * @param rawBackupDatePrefix - Explicit `datePrefixDate` from stored JSON before normalize defaults.
 * @returns Root recorded date when any source provides one.
 */
function seedRecordedDateFromLegacy(
  recordedDate: string | undefined,
  platforms: DraftPlatforms,
  rawBackupDatePrefix: string | undefined
): string | undefined {
  if (recordedDate !== undefined && recordedDate.trim() !== '') {
    return recordedDate.trim();
  }

  for (const platform of [
    'youtube',
    'sermon_audio',
    'lets_church',
    'google_drive',
    'sftp',
    'smb',
  ] as const) {
    const override = platforms[platform]?.dateOverride;
    if (typeof override === 'string' && override.trim() !== '') {
      return override.trim();
    }
  }

  const backupDate = rawBackupDatePrefix?.trim();
  return backupDate !== undefined && backupDate !== '' ? backupDate : undefined;
}

/**
 * Seeds root `speakerName` from platform speaker names when missing.
 * @param speakerName - Explicit root speaker name from document JSON.
 * @param platforms - Normalized platforms.
 * @returns Root speaker name when any source provides one.
 */
function seedSpeakerNameFromLegacy(
  speakerName: string | undefined,
  platforms: DraftPlatforms
): string | undefined {
  if (speakerName !== undefined && speakerName.trim() !== '') {
    return speakerName.trim();
  }
  for (const platform of ['sermon_audio', 'lets_church'] as const) {
    const name = platforms[platform]?.speakerName;
    if (typeof name === 'string' && name.trim() !== '') {
      return name.trim();
    }
  }
  return undefined;
}

/**
 * Seeds root `seriesName` from platform series / playlist titles when missing.
 * @param seriesName - Explicit root series name from document JSON.
 * @param platforms - Normalized platforms.
 * @returns Root series name when any source provides one.
 */
function seedSeriesNameFromLegacy(
  seriesName: string | undefined,
  platforms: DraftPlatforms
): string | undefined {
  if (seriesName !== undefined && seriesName.trim() !== '') {
    return seriesName.trim();
  }
  const ytTitle = platforms.youtube?.playlistTitles?.find(
    (t) => typeof t === 'string' && t.trim() !== ''
  );
  if (typeof ytTitle === 'string' && ytTitle.trim() !== '') {
    return ytTitle.trim();
  }
  const saSubtitle = platforms.sermon_audio?.subtitle;
  if (typeof saSubtitle === 'string' && saSubtitle.trim() !== '') {
    return saSubtitle.trim();
  }
  const lcTitle = platforms.lets_church?.seriesTitle;
  if (typeof lcTitle === 'string' && lcTitle.trim() !== '') {
    return lcTitle.trim();
  }
  return undefined;
}

/** Parse `drafts.document` (current schema; tolerates legacy per-platform `tags`). */
export function draftDocumentFromRow(row: Record<string, unknown>): DraftDocumentStored {
  const raw = row.document;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return emptyDraftDocument();
  }
  try {
    const o = JSON.parse(raw) as unknown;
    if (!isPlainObject(o)) {
      return emptyDraftDocument();
    }
    const thumbKey =
      typeof o.thumbnailR2Key === 'string' && o.thumbnailR2Key.trim() !== ''
        ? o.thumbnailR2Key.trim()
        : undefined;
    const thumbType =
      typeof o.thumbnailContentType === 'string' && o.thumbnailContentType.trim() !== ''
        ? o.thumbnailContentType.trim()
        : undefined;
    const platforms = normalizeDraftPlatforms(o.platforms);
    const backupNaming = normalizeBackupFileNameSettings(o.backupNaming);
    const rawBackupDatePrefix =
      isPlainObject(o.backupNaming) && typeof o.backupNaming.datePrefixDate === 'string'
        ? o.backupNaming.datePrefixDate
        : undefined;
    const recordedDate = seedRecordedDateFromLegacy(
      typeof o.recordedDate === 'string' ? o.recordedDate : undefined,
      platforms,
      rawBackupDatePrefix
    );
    const speakerName = seedSpeakerNameFromLegacy(
      typeof o.speakerName === 'string' ? o.speakerName : undefined,
      platforms
    );
    const seriesName = seedSeriesNameFromLegacy(
      typeof o.seriesName === 'string' ? o.seriesName : undefined,
      platforms
    );
    return {
      targets: parseTargetsFromDocument(o.targets),
      title: typeof o.title === 'string' ? o.title : '',
      description: typeof o.description === 'string' ? o.description : '',
      visibility: visibilityFromRow(o.visibility),
      tags: tagsFromDocumentObject(o),
      ...(recordedDate !== undefined ? { recordedDate } : {}),
      ...(speakerName !== undefined ? { speakerName } : {}),
      ...(seriesName !== undefined ? { seriesName } : {}),
      labels: normalizeDraftLabelList(o.labels),
      platforms,
      backupNaming,
      ...(thumbKey !== undefined ? { thumbnailR2Key: thumbKey } : {}),
      ...(thumbType !== undefined ? { thumbnailContentType: thumbType } : {}),
      usedInUploadAt: typeof o.usedInUploadAt === 'string' ? o.usedInUploadAt : undefined,
    };
  } catch {
    return emptyDraftDocument();
  }
}

/**
 * Validate `targets` from POST/PATCH body: non-empty, known platforms only.
 */
export function parseDraftTargetsFromRequestBody(
  value: unknown
): { ok: true; value: ConnectedAccountPlatform[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: 'targets must be a non-empty array of platform ids' };
  }
  const platforms = value.filter(isConnectedAccountPlatform);
  const unique = [...new Set(platforms)];
  if (unique.length === 0) {
    return {
      ok: false,
      error: `targets must include at least one of: ${CONNECTED_ACCOUNT_PLATFORMS.join(', ')}`,
    };
  }
  return { ok: true, value: unique };
}

/** Targets for minimal draft creation or PATCH that allows an empty selection until save. */
export function parseDraftTargetsAllowEmpty(
  value: unknown
): { ok: true; value: ConnectedAccountPlatform[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: 'targets must be an array of platform ids' };
  }
  const platforms = value.filter(isConnectedAccountPlatform);
  if (platforms.length !== value.length) {
    return { ok: false, error: 'targets contains unknown platform ids' };
  }
  return { ok: true, value: [...new Set(platforms)] };
}

/** Optional `tags` array on API bodies: strings only; unknown entries dropped. */
export function parseTagsFromRequestBody(
  value: unknown
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: [] };
  if (!Array.isArray(value)) {
    return { ok: false, error: 'tags must be an array of strings' };
  }
  return { ok: true, value: value.filter((t): t is string => typeof t === 'string') };
}

/**
 * Validate optional `platforms` on **POST** bodies: trims strings, drops empties, full normalized snapshot.
 * For **PATCH**, use {@link parseDraftPlatformsPatchBody} so fields like `categoryUris: []` still reach
 * {@link mergeDraftPlatformsPatch} and can clear stored values.
 */
export function parsePlatformsFromRequestBody(
  value: unknown
): { ok: true; value: DraftPlatforms } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: {} };
  if (value === null) return { ok: true, value: {} };
  if (!isPlainObject(value)) {
    return { ok: false, error: 'platforms must be a JSON object' };
  }
  return { ok: true, value: normalizeDraftPlatforms(value) };
}

/**
 * Validate `platforms` on **PATCH** bodies: must be a plain object or `null` (treated as `{}`).
 * Returns the raw value (no `normalizeDraftPlatforms`) so merge semantics — including clearing
 * with empty strings — match {@link mergeDraftPlatformsPatch}.
 */
export function parseDraftPlatformsPatchBody(
  value: unknown
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (value === null || value === undefined) {
    return { ok: true, value: {} };
  }
  if (!isPlainObject(value)) {
    return { ok: false, error: 'platforms must be a JSON object' };
  }
  return { ok: true, value };
}

/**
 * Executes merge draft platforms.
 * @param base - Input value for base.
 * @param patch - Input value for patch.
 * @returns The computed result.
 */
export function mergeDraftPlatforms(base: DraftPlatforms, patch: DraftPlatforms): DraftPlatforms {
  const next: DraftPlatforms = { ...base };
  if (patch.youtube !== undefined) {
    next.youtube = { ...base.youtube, ...patch.youtube };
  }
  if (patch.vimeo !== undefined) {
    next.vimeo = { ...base.vimeo, ...patch.vimeo };
  }
  if (patch.sermon_audio !== undefined) {
    next.sermon_audio = { ...base.sermon_audio, ...patch.sermon_audio };
  }
  if (patch.lets_church !== undefined) {
    next.lets_church = { ...base.lets_church, ...patch.lets_church };
  }
  if (patch.facebook !== undefined) {
    next.facebook = { ...base.facebook, ...patch.facebook };
  }
  if (patch.google_drive !== undefined) {
    next.google_drive = { ...base.google_drive, ...patch.google_drive };
  }
  if (patch.sftp !== undefined) {
    next.sftp = { ...base.sftp, ...patch.sftp };
  }
  if (patch.smb !== undefined) {
    next.smb = { ...base.smb, ...patch.smb };
  }
  return next;
}

/**
 * Merge a partial `platforms` object from PATCH JSON into the stored shape.
 * Only keys present on the patch object update that field.
 */
export function mergeDraftPlatformsPatch(base: DraftPlatforms, patch: unknown): DraftPlatforms {
  if (!isPlainObject(patch)) return base;
  const next: DraftPlatforms = { ...base };

  if (isPlainObject(patch.youtube)) {
    const p = patch.youtube;
    const yb = { ...base.youtube };
    if ('categoryId' in p) {
      const c = p.categoryId;
      yb.categoryId = typeof c === 'string' && c.trim() !== '' ? c.trim() : undefined;
    }
    if ('madeForKids' in p) {
      yb.madeForKids = typeof p.madeForKids === 'boolean' ? p.madeForKids : undefined;
    }
    if ('defaultLanguage' in p) {
      const s = p.defaultLanguage;
      yb.defaultLanguage = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('defaultAudioLanguage' in p) {
      const s = p.defaultAudioLanguage;
      yb.defaultAudioLanguage = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('embeddable' in p) {
      yb.embeddable = typeof p.embeddable === 'boolean' ? p.embeddable : undefined;
    }
    if ('license' in p) {
      const lic = p.license;
      yb.license = lic === 'youtube' || lic === 'creativeCommon' ? lic : undefined;
    }
    if ('notifySubscribers' in p) {
      yb.notifySubscribers =
        typeof p.notifySubscribers === 'boolean' ? p.notifySubscribers : undefined;
    }
    if ('publishAt' in p) {
      const s = p.publishAt;
      yb.publishAt = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('dateOverride' in p) {
      yb.dateOverride = mergeStringCopyOverridePatch(p.dateOverride);
    } else if ('recordingDate' in p) {
      // Legacy PATCH key → dateOverride
      yb.dateOverride = mergeStringCopyOverridePatch(p.recordingDate);
      yb.recordingDate = undefined;
    }
    if ('isShort' in p) {
      yb.isShort = p.isShort === true ? true : undefined;
    }
    if ('playlistIds' in p) {
      if (p.playlistIds === null) {
        yb.playlistIds = undefined;
      } else if (Array.isArray(p.playlistIds)) {
        yb.playlistIds = p.playlistIds
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        yb.playlistIds = undefined;
      }
    }
    if ('playlistTitles' in p) {
      if (p.playlistTitles === null) {
        yb.playlistTitles = undefined;
      } else if (Array.isArray(p.playlistTitles)) {
        yb.playlistTitles = p.playlistTitles
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        yb.playlistTitles = undefined;
      }
    }
    if ('titleOverride' in p) {
      yb.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('descriptionOverride' in p) {
      yb.descriptionOverride = mergeStringCopyOverridePatch(p.descriptionOverride);
    }
    if ('tagsOverride' in p) {
      if (Array.isArray(p.tagsOverride)) {
        yb.tagsOverride = p.tagsOverride
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        yb.tagsOverride = undefined;
      }
    }
    if ('visibilityOverride' in p) {
      const v = p.visibilityOverride;
      yb.visibilityOverride = isPlatformUploadVisibility(v) ? v : undefined;
    }
    next.youtube = applyThumbnailOverridePatch(yb, p);
  }

  if (isPlainObject(patch.vimeo)) {
    const p = patch.vimeo;
    const vm = { ...base.vimeo };
    if ('categoryUris' in p) {
      if (Array.isArray(p.categoryUris)) {
        const uris = uniqueTrimmedVimeoCategoryUris(p.categoryUris);
        vm.categoryUris = uris.length > 0 ? uris : undefined;
      } else {
        vm.categoryUris = undefined;
      }
    }
    if ('license' in p) {
      if (p.license === null) {
        vm.license = null;
      } else {
        const lic = trimStr(p.license);
        vm.license =
          lic && VIMEO_LICENSE.has(lic as VimeoVideoLicense)
            ? (lic as VimeoVideoLicense)
            : undefined;
      }
    }
    if ('contentRating' in p) {
      if (p.contentRating === null) {
        vm.contentRating = undefined;
      } else {
        vm.contentRating = normalizeVimeoContentRating(p.contentRating);
      }
    }
    if ('titleOverride' in p) {
      vm.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('descriptionOverride' in p) {
      vm.descriptionOverride = mergeStringCopyOverridePatch(p.descriptionOverride);
    }
    if ('tagsOverride' in p) {
      if (Array.isArray(p.tagsOverride)) {
        vm.tagsOverride = p.tagsOverride
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        vm.tagsOverride = undefined;
      }
    }
    if ('visibilityOverride' in p) {
      const v = p.visibilityOverride;
      vm.visibilityOverride = isPlatformUploadVisibility(v) ? v : undefined;
    }
    next.vimeo = applyThumbnailOverridePatch(vm, p);
  }

  if (isPlainObject(patch.sermon_audio)) {
    const p = patch.sermon_audio;
    const sa = { ...base.sermon_audio };
    if ('speakerName' in p) {
      sa.speakerName = mergeStringCopyOverridePatch(p.speakerName);
    }
    if ('speakerID' in p) {
      const id = p.speakerID;
      sa.speakerID = typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : undefined;
    }
    if ('dateOverride' in p) {
      sa.dateOverride = mergeStringCopyOverridePatch(p.dateOverride);
    } else if ('preachDate' in p) {
      // Legacy PATCH key → dateOverride
      sa.dateOverride = mergeStringCopyOverridePatch(p.preachDate);
      sa.preachDate = undefined;
    }
    if ('eventType' in p) {
      const s = p.eventType;
      sa.eventType = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('subtitle' in p) {
      sa.subtitle = mergeStringCopyOverridePatch(p.subtitle);
      if (
        (sa.subtitle === undefined || sa.subtitle === '') &&
        !('seriesID' in p)
      ) {
        sa.seriesID = undefined;
      }
    }
    if ('seriesID' in p) {
      const id = p.seriesID;
      sa.seriesID = typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : undefined;
    }
    if ('bibleText' in p) {
      const s = p.bibleText;
      sa.bibleText = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('displayTitle' in p) {
      const s = p.displayTitle;
      // `null` / `''` clear any stored short title; omitting the key leaves the previous value.
      sa.displayTitle =
        typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('languageCode' in p) {
      const s = p.languageCode;
      sa.languageCode = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('autoPublishOnProcessed' in p) {
      sa.autoPublishOnProcessed =
        typeof p.autoPublishOnProcessed === 'boolean' ? p.autoPublishOnProcessed : undefined;
    }
    if ('publishTimestamp' in p) {
      const ts = p.publishTimestamp;
      sa.publishTimestamp =
        typeof ts === 'number' && Number.isFinite(ts) ? Math.floor(ts) : undefined;
    }
    if ('crossPublish' in p) {
      sa.crossPublish = normalizeSermonAudioCrossPublishSettings(p.crossPublish);
    }
    if ('titleOverride' in p) {
      sa.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('descriptionOverride' in p) {
      sa.descriptionOverride = mergeStringCopyOverridePatch(p.descriptionOverride);
    }
    if ('tagsOverride' in p) {
      if (Array.isArray(p.tagsOverride)) {
        sa.tagsOverride = p.tagsOverride
          .filter((x): x is string => typeof x === 'string')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        sa.tagsOverride = undefined;
      }
    }
    next.sermon_audio = applyThumbnailOverridePatch(sa, p);
  }

  if (isPlainObject(patch.facebook)) {
    const p = patch.facebook;
    const fb = { ...base.facebook };
    if ('videoState' in p) {
      const vs = p.videoState;
      fb.videoState = vs === 'PUBLISHED' || vs === 'SCHEDULED' ? vs : undefined;
    }
    if ('scheduledPublishTime' in p) {
      const ts = p.scheduledPublishTime;
      fb.scheduledPublishTime =
        typeof ts === 'number' && Number.isFinite(ts) ? Math.floor(ts) : undefined;
    }
    if ('titleOverride' in p) {
      fb.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('descriptionOverride' in p) {
      fb.descriptionOverride = mergeStringCopyOverridePatch(p.descriptionOverride);
    }
    next.facebook = applyThumbnailOverridePatch(fb, p);
  }

  if (isPlainObject(patch.lets_church)) {
    const p = patch.lets_church;
    const lc = { ...base.lets_church };
    if ('license' in p) {
      const lic = typeof p.license === 'string' ? p.license.trim() : '';
      lc.license = lic && isLetsChurchLicense(lic) ? lic : undefined;
    }
    if ('commentsEnabled' in p) {
      lc.commentsEnabled = typeof p.commentsEnabled === 'boolean' ? p.commentsEnabled : undefined;
    }
    if ('downloadsEnabled' in p) {
      lc.downloadsEnabled =
        typeof p.downloadsEnabled === 'boolean' ? p.downloadsEnabled : undefined;
    }
    if ('dateOverride' in p) {
      lc.dateOverride = mergeStringCopyOverridePatch(p.dateOverride);
    } else if ('publishedAt' in p) {
      // Legacy PATCH key → dateOverride (Now mode)
      lc.dateOverride = mergeStringCopyOverridePatch(p.publishedAt);
      lc.publishedAt = undefined;
    }
    if ('scheduledPublishAt' in p) {
      const s = p.scheduledPublishAt;
      lc.scheduledPublishAt = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
      if (lc.scheduledPublishAt !== undefined) {
        lc.dateOverride = undefined;
        lc.publishedAt = undefined;
      }
    }
    if ('seriesId' in p) {
      const s = p.seriesId;
      lc.seriesId =
        typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('seriesTitle' in p) {
      lc.seriesTitle = mergeStringCopyOverridePatch(p.seriesTitle);
    }
    if ('speakerId' in p) {
      const s = p.speakerId;
      lc.speakerId = typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined;
    }
    if ('speakerName' in p) {
      lc.speakerName = mergeStringCopyOverridePatch(p.speakerName);
    }
    if ('titleOverride' in p) {
      lc.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('descriptionOverride' in p) {
      lc.descriptionOverride = mergeStringCopyOverridePatch(p.descriptionOverride);
    }
    if ('visibilityOverride' in p) {
      const v = p.visibilityOverride;
      lc.visibilityOverride = isPlatformUploadVisibility(v) ? v : undefined;
    }
    next.lets_church = applyThumbnailOverridePatch(lc, p);
  }

  if (isPlainObject(patch.sftp)) {
    const p = patch.sftp;
    const sftp = { ...base.sftp };
    if ('titleOverride' in p) {
      sftp.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('dateOverride' in p) {
      sftp.dateOverride = mergeStringCopyOverridePatch(p.dateOverride);
    }
    next.sftp = sftp;
  }

  if (isPlainObject(patch.smb)) {
    const p = patch.smb;
    const smb = { ...base.smb };
    if ('titleOverride' in p) {
      smb.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('dateOverride' in p) {
      smb.dateOverride = mergeStringCopyOverridePatch(p.dateOverride);
    }
    next.smb = smb;
  }

  if (isPlainObject(patch.google_drive)) {
    const p = patch.google_drive;
    const gd = { ...base.google_drive };
    if ('titleOverride' in p) {
      gd.titleOverride = mergeStringCopyOverridePatch(p.titleOverride);
    }
    if ('dateOverride' in p) {
      gd.dateOverride = mergeStringCopyOverridePatch(p.dateOverride);
    }
    next.google_drive = gd;
  }

  return next;
}

function resolveDraftCopyForPlatform(
  draft: Draft,
  platformFields?: {
    titleOverride?: string | null;
    descriptionOverride?: string | null;
    tagsOverride?: string[] | null;
    visibilityOverride?: PlatformUploadVisibility | null;
  }
): { title: string; description: string; tags: string[] } {
  const title =
    platformFields?.titleOverride !== undefined && platformFields.titleOverride !== null
      ? platformFields.titleOverride.trim()
      : draft.title.trim();
  const description =
    platformFields?.descriptionOverride !== undefined &&
    platformFields.descriptionOverride !== null
      ? platformFields.descriptionOverride.trim()
      : draft.description.trim();
  const tagSource =
    platformFields?.tagsOverride !== undefined && platformFields.tagsOverride !== null
      ? platformFields.tagsOverride
      : draft.tags;
  const tags = tagSource.map((t) => t.trim()).filter((t) => t.length > 0);
  return { title, description, tags };
}

function resolveVisibilityForPlatform(
  draft: Draft,
  platformFields?: { visibilityOverride?: PlatformUploadVisibility | null }
): PlatformUploadVisibility {
  const override = platformFields?.visibilityOverride;
  return override !== undefined && override !== null ? override : draft.visibility;
}

function resolveThumbnailForPlatform(
  draft: Draft,
  platformFields?: Pick<
    PerPlatformOverrides,
    'thumbnailR2KeyOverride' | 'thumbnailContentTypeOverride'
  >
): { thumbnailR2Key?: string; thumbnailContentType?: string } {
  if (platformFields && 'thumbnailR2KeyOverride' in platformFields) {
    const rawOverride = platformFields.thumbnailR2KeyOverride;
    if (rawOverride !== null && rawOverride !== undefined) {
      const overrideKey = rawOverride.trim();
      if (overrideKey === '') {
        return {};
      }
      const rawType = platformFields.thumbnailContentTypeOverride;
      const overrideType = typeof rawType === 'string' ? rawType.trim() : '';
      return {
        thumbnailR2Key: overrideKey,
        ...(overrideType ? { thumbnailContentType: overrideType } : {}),
      };
    }
  }
  const thumbnailR2Key = draft.thumbnailR2Key?.trim() || undefined;
  const thumbnailContentType = draft.thumbnailContentType?.trim() || undefined;
  return { thumbnailR2Key, thumbnailContentType };
}

function applyThumbnailOverridePatch<T extends PerPlatformOverrides>(
  fields: T,
  patch: Record<string, unknown>
): T {
  const next = { ...fields };
  if ('thumbnailR2KeyOverride' in patch) {
    const s = patch.thumbnailR2KeyOverride;
    if (typeof s === 'string') {
      const trimmed = s.trim();
      next.thumbnailR2KeyOverride = trimmed === '' ? '' : trimmed;
    } else {
      delete next.thumbnailR2KeyOverride;
    }
  }
  if ('thumbnailContentTypeOverride' in patch) {
    const s = patch.thumbnailContentTypeOverride;
    if (typeof s === 'string') {
      const trimmed = s.trim();
      next.thumbnailContentTypeOverride = trimmed === '' ? '' : trimmed;
    } else {
      delete next.thumbnailContentTypeOverride;
    }
  }
  return next;
}

/**
 * Executes build metadata for platform.
 * @param draft - Input value for draft.
 * @param platform - Input value for platform.
 * @returns The computed result.
 */
export function buildMetadataForPlatform(
  draft: Draft,
  platform: ConnectedAccountPlatform
): PlatformUploadMetadata {
  const dateResolveInput = {
    recordedDate: draft.recordedDate,
    targets: draft.targets,
    platforms: draft.platforms,
  };

  if (platform === 'youtube') {
    const yt = draft.platforms.youtube;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, yt);
    const visibility = resolveVisibilityForPlatform(draft, yt);
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft, yt);
    const seriesResolveInput = {
      seriesName: draft.seriesName,
      targets: draft.targets,
      platforms: draft.platforms,
    };
    const resolvedSeriesName = resolveDraftSeriesNameForPlatform(seriesResolveInput, 'youtube');
    const playlistIds =
      Array.isArray(yt?.playlistIds) && yt.playlistIds.length > 0
        ? yt.playlistIds.filter((id) => typeof id === 'string' && id.trim() !== '')
        : undefined;
    const overrideTitles =
      yt?.playlistTitles !== undefined &&
      yt.playlistTitles !== null &&
      yt.playlistTitles.length > 0
        ? uniqueTrimmedPlaylistTitles(yt.playlistTitles)
        : undefined;
    // Prefer explicit playlistTitles overrides; fall back to root seriesName only when
    // creating by title (no playlistIds). Existing playlist ids alone do not need titles.
    const playlistTitles =
      overrideTitles !== undefined && overrideTitles.length > 0
        ? overrideTitles
        : playlistIds !== undefined && playlistIds.length > 0
          ? undefined
          : resolvedSeriesName !== undefined
            ? [resolvedSeriesName]
            : undefined;
    const recordingDate = resolveDraftDateForPlatform(dateResolveInput, 'youtube');
    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      categoryId: yt?.categoryId?.trim() || undefined,
      madeForKids: yt?.madeForKids,
      defaultLanguage: yt?.defaultLanguage,
      defaultAudioLanguage: yt?.defaultAudioLanguage,
      embeddable: yt?.embeddable,
      license: yt?.license,
      notifySubscribers: yt?.notifySubscribers,
      publishAt: yt?.publishAt,
      ...(recordingDate !== undefined ? { recordingDate } : {}),
      ...(playlistIds !== undefined && playlistIds.length > 0 ? { playlistIds } : {}),
      ...(playlistTitles !== undefined && playlistTitles.length > 0 ? { playlistTitles } : {}),
      isShort: yt?.isShort,
    };
  }
  if (platform === 'vimeo') {
    const vm = draft.platforms.vimeo;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, vm);
    const visibility = resolveVisibilityForPlatform(draft, vm);
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft, vm);
    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      vimeoCategoryUris:
        vm?.categoryUris && vm.categoryUris.length > 0
          ? vm.categoryUris.map((uri) => uri.trim()).filter(Boolean)
          : undefined,
      vimeo: vm,
    };
  }
  if (platform === 'sermon_audio') {
    const sa = draft.platforms.sermon_audio;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, sa);
    const keywords = formatSermonAudioKeywordsFromTags(tags);
    const visibility = draft.visibility;
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft, sa);
    const preachDate = resolveDraftDateForPlatform(dateResolveInput, 'sermon_audio');

    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      fullTitle: title,
      ...(title.length > 30 && sa?.displayTitle?.trim()
        ? { displayTitle: sa.displayTitle.trim() }
        : {}),
      ...(() => {
        const seriesID =
          typeof sa?.seriesID === 'number' && Number.isInteger(sa.seriesID) && sa.seriesID > 0
            ? sa.seriesID
            : undefined;
        const seriesName = resolveDraftSeriesNameForPlatform(
          {
            seriesName: draft.seriesName,
            targets: draft.targets,
            platforms: draft.platforms,
          },
          'sermon_audio'
        );
        return {
          ...(seriesID !== undefined ? { seriesID } : {}),
          ...(seriesName !== undefined ? { subtitle: seriesName } : {}),
        };
      })(),
      ...(() => {
        const speakerName = resolveDraftSpeakerNameForPlatform(
          {
            speakerName: draft.speakerName,
            targets: draft.targets,
            platforms: draft.platforms,
          },
          'sermon_audio'
        );
        return speakerName !== undefined ? { speakerName } : {};
      })(),
      ...(typeof sa?.speakerID === 'number' &&
      Number.isInteger(sa.speakerID) &&
      sa.speakerID > 0
        ? { speakerID: sa.speakerID }
        : {}),
      ...(preachDate !== undefined ? { preachDate } : {}),
      ...(sa?.eventType?.trim() ? { eventType: sa.eventType.trim() } : {}),
      ...(sa?.bibleText?.trim() ? { bibleText: sa.bibleText.trim() } : {}),
      moreInfoText: description,
      keywords,
      ...(sa?.languageCode?.trim() ? { languageCode: sa.languageCode.trim() } : {}),
      acceptCopyright: true,
      autoPublishOnProcessed: resolveSermonAudioAutoPublishOnProcessed(sa),
      ...(sa?.publishTimestamp !== undefined ? { publishTimestamp: sa.publishTimestamp } : {}),
      ...(sa?.crossPublish !== undefined ? { crossPublish: sa.crossPublish } : {}),
    };
  }
  if (platform === 'facebook') {
    const fb = draft.platforms.facebook;
    const { title, description } = resolveDraftCopyForPlatform(draft, fb);
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft, fb);
    return {
      title,
      description,
      tags: [],
      visibility: draft.visibility,
      thumbnailR2Key,
      thumbnailContentType,
      facebookVideoState: fb?.videoState,
      facebookScheduledPublishTime: fb?.scheduledPublishTime,
    };
  }

  if (platform === 'lets_church') {
    const lc = draft.platforms.lets_church;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, lc);
    const visibility = resolveVisibilityForPlatform(draft, lc);
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft, lc);
    const scheduledPublishAt = lc?.scheduledPublishAt?.trim();
    const publishedDate =
      scheduledPublishAt !== undefined && scheduledPublishAt !== ''
        ? undefined
        : resolveDraftDateForPlatform(dateResolveInput, 'lets_church');
    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      ...(lc?.license ? { letsChurchLicense: lc.license } : {}),
      ...(typeof lc?.commentsEnabled === 'boolean'
        ? { letsChurchCommentsEnabled: lc.commentsEnabled }
        : {}),
      ...(typeof lc?.downloadsEnabled === 'boolean'
        ? { letsChurchDownloadsEnabled: lc.downloadsEnabled }
        : {}),
      ...(publishedDate !== undefined
        ? { letsChurchPublishedAt: letsChurchPublishedAtFromCalendarDate(publishedDate) }
        : {}),
      ...(scheduledPublishAt
        ? { letsChurchScheduledPublishAt: scheduledPublishAt }
        : {}),
      ...(typeof lc?.seriesId === 'string' && lc.seriesId.trim()
        ? { letsChurchSeriesId: lc.seriesId.trim() }
        : {}),
      ...(lc?.speakerId?.trim() ? { letsChurchSpeakerId: lc.speakerId.trim() } : {}),
    };
  }

  if (platform === 'google_drive') {
    const gd = draft.platforms.google_drive;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, gd);
    const visibility = draft.visibility;
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft);
    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      backupNaming: resolveBackupNamingForPlatform(draft, 'google_drive'),
    };
  }

  if (platform === 'sftp') {
    const sftp = draft.platforms.sftp;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, sftp);
    const visibility = draft.visibility;
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft);
    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      backupNaming: resolveBackupNamingForPlatform(draft, 'sftp'),
    };
  }

  if (platform === 'smb') {
    const smb = draft.platforms.smb;
    const { title, description, tags } = resolveDraftCopyForPlatform(draft, smb);
    const visibility = draft.visibility;
    const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft);
    return {
      title,
      description,
      tags,
      visibility,
      thumbnailR2Key,
      thumbnailContentType,
      backupNaming: resolveBackupNamingForPlatform(draft, 'smb'),
    };
  }

  const { title, description, tags } = resolveDraftCopyForPlatform(draft);
  const visibility = draft.visibility;
  const { thumbnailR2Key, thumbnailContentType } = resolveThumbnailForPlatform(draft);
  return {
    title,
    description,
    tags,
    visibility,
    thumbnailR2Key,
    thumbnailContentType,
    backupNaming: draft.backupNaming,
  };
}

/**
 * Validate optional `backupNaming` on POST/PATCH bodies.
 * @param value - Raw request body value.
 * @returns Parsed settings or an error message.
 */
export function parseBackupNamingFromRequestBody(
  value: unknown
): { ok: true; value: BackupFileNameSettings } | { ok: false; error: string } {
  if (value === undefined) {
    return { ok: true, value: normalizeBackupFileNameSettings(undefined) };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'backupNaming must be an object' };
  }
  return { ok: true, value: normalizeBackupFileNameSettings(value) };
}
