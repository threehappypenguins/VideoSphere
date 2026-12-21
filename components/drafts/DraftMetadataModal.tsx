'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight, CircleCheck, Loader2, Trash2 } from 'lucide-react';
import { validateDraftForUpload, type DraftUploadFieldKey } from '@/lib/draft-upload-validation';
import { mergeSermonAudioDefaultFields } from '@/lib/platforms/sermon-audio-event-types';
import type { SermonAudioLanguageOption } from '@/lib/platforms/sermon-audio-languages';
import { getUsableConnectedPlatforms } from '@/lib/platforms/connection-status';
import { validateFacebookScheduledPublishTime } from '@/lib/platforms/facebook-schedule';
import {
  sermonAudioPublishTimestampToScheduleParts,
  validateSermonAudioScheduledPublishTime,
} from '@/lib/platforms/sermon-audio-schedule';
import { validateSchedulePublishAtIso, getScheduleMaxLeadLabel } from '@/lib/schedule-bounds';
import {
  buildBackupFileName,
  buildBackupRemoteRelativePath,
  MAX_BACKUP_METADATA_FIELD_LENGTH,
  MAX_BACKUP_SERIES_LENGTH,
  MAX_BACKUP_SUFFIX_LENGTH,
  normalizeBackupFileNameSettings,
  todayCalendarDateString,
} from '@/lib/backup-filename';
import {
  DRAFT_DATE_OVERRIDE_PLATFORM_ORDER,
  isDraftDateOverridePlatform,
  type DraftDateOverridePlatform,
} from '@/lib/draft-date';
import {
  DRAFT_SERIES_PLATFORM_ORDER,
  buildDraftSeriesFieldHelperText,
  platformUsesSharedSeries,
  type DraftSeriesPlatform,
} from '@/lib/draft-series';
import {
  DRAFT_SPEAKER_PLATFORM_ORDER,
  platformUsesSharedSpeaker,
  type DraftSpeakerPlatform,
} from '@/lib/draft-speaker';
import type { VimeoCategoryOption } from '@/lib/platforms/vimeo-categories';
import { vimeoCategorySlugFromUri } from '@/lib/platforms/vimeo-categories';
import type { VimeoLicenseOption } from '@/lib/platforms/vimeo-licenses';
import { SERMON_AUDIO_MAX_BIBLE_REFERENCES } from '@/lib/platforms/sermon-audio-bible-books';
import { parseBibleReferences } from '@/lib/platforms/sermon-audio-bible-references';
import {
  formatTooShortYouTubeTagMessage,
  mergeUniqueTags,
  parseSermonAudioHashtagInput,
  parseSharedTagInput,
  partitionYouTubeCompatibleTags,
} from '@/lib/platforms/sermon-audio-tags';
import { cn } from '@/lib/utils';
import { useMinSmViewport } from '@/lib/use-min-sm-viewport';
import {
  cancelMultipartUploadJob,
  getPartByteRange,
  type CompletedMultipartPart,
  type MultipartPresignResponse,
  uploadPartWithRetry,
} from '@/lib/uploads/browser-multipart-upload';
import { UploadErrorMessage } from '@/components/uploads/UploadErrorMessage';
import { UploadHistoryJobDiscard } from '@/components/uploads/UploadHistoryJobDiscard';
import { UploadHistoryPlatformActions } from '@/components/uploads/UploadHistoryPlatformActions';
import { UploadHistoryLetsChurchAttributionRetry } from '@/components/uploads/UploadHistoryLetsChurchAttributionRetry';
import { UploadHistorySermonAudioPublishRetry } from '@/components/uploads/UploadHistorySermonAudioPublishRetry';
import { platformUploadNeedsSourceReupload } from '@/lib/uploads/platform-upload-failure';
import { SermonAudioSpeakerCombobox } from '@/components/drafts/SermonAudioSpeakerCombobox';
import { SermonAudioCrossPublishFields } from '@/components/drafts/SermonAudioCrossPublishFields';
import { SermonAudioSeriesCombobox } from '@/components/drafts/SermonAudioSeriesCombobox';
import { SermonAudioBibleReferencesField } from '@/components/drafts/SermonAudioBibleReferencesField';
import { LetsChurchSpeakerCombobox } from '@/components/drafts/LetsChurchSpeakerCombobox';
import { LetsChurchSeriesCombobox } from '@/components/drafts/LetsChurchSeriesCombobox';
import {
  LETS_CHURCH_LICENSES,
  LETS_CHURCH_LICENSE_LABELS,
} from '@/lib/platforms/lets-church-licenses';
import { YouTubePlaylistCombobox } from '@/components/drafts/YouTubePlaylistCombobox';
import { SearchableSelect } from '@/components/drafts/SearchableSelect';
import { VimeoCategoryPicker } from '@/components/drafts/VimeoCategoryPicker';
import { YouTubeTimezoneSelect } from '@/components/drafts/YouTubeTimezoneSelect';
import { YouTubeImportModal } from '@/components/youtube-import/YouTubeImportModal';
import { retryYoutubeImportJob } from '@/lib/youtube-import/retry-import-client';
import {
  formatYoutubeImportStatusLabel,
  isActiveYoutubeImportStatus,
} from '@/lib/youtube-import/import-job-ui';
import { Progress } from '@/components/ui/progress';
import { RequiredFieldMarker } from '@/components/ui/required-field-marker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { DraftLabelInput, type DraftLabelInputHandle } from '@/components/drafts/DraftLabelInput';
import { DraftModalCard } from '@/components/drafts/DraftModalCard';
import { DraftPlatformToggles } from '@/components/drafts/DraftPlatformToggles';
import type {
  ApiResponse,
  BackupDateFormat,
  BackupDateSuffix,
  BackupFileNameSettings,
  ConnectedAccountPlatform,
  ConnectedAccountPublic,
  Draft,
  DraftLabelDefinition,
  DraftPlatforms,
  PerPlatformCopyOverrides,
  PerPlatformOverrides,
  PlatformUploadStatus,
  SermonAudioDraftFields,
  UploadJobStatus,
  VimeoDraftFields,
  VimeoVideoLicense,
  YouTubeDraftFields,
  FacebookDraftFields,
  LetsChurchDraftFields,
  YoutubeImportJob,
} from '@/types';
import {
  DRAFT_THUMBNAIL_DISALLOWED_TYPE_MESSAGE,
  DRAFT_THUMBNAIL_MAX_SIZE_LABEL,
  DRAFT_THUMBNAIL_PLATFORM_ORDER,
  draftThumbnailFileInputAccept,
  draftThumbnailMaxSizeExceededMessage,
  isAllowedDraftThumbnailContentType,
  isDraftThumbnailPlatform,
  MAX_DRAFT_THUMBNAIL_BYTES,
  type DraftThumbnailPlatform,
} from '@/lib/draft-thumbnail';
import { DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER } from '@/lib/draft-title';
import {
  DRAFT_DESCRIPTION_OVERRIDE_PLATFORM_ORDER,
  DRAFT_TAGS_OVERRIDE_PLATFORM_ORDER,
  DRAFT_VISIBILITY_OVERRIDE_PLATFORM_ORDER,
  SERMON_AUDIO_SHORT_TITLE_THRESHOLD,
} from '@/lib/draft-shared-roots';
import {
  PlatformIcon,
  PlatformOverrideLabel,
  PlatformSectionHeader,
  TitleTargetPlatformLabel,
  isPlatformBrandIcon,
} from '@/components/icons/PlatformIcon';
import { platformLabel } from '@/lib/ui/platform-label';
import { isPlatformUploadRowActive } from '@/lib/uploads/status';
import {
  buildYouTubeAccountDefaultsSeedPatch,
  resolveYouTubeOptionalFieldValue,
  type YouTubeAccountDefaults,
} from '@/lib/platforms/youtube-account-defaults';
import {
  buildVimeoAccountDefaultsSeedPatch,
  type VimeoAccountDefaults,
} from '@/lib/platforms/vimeo-account-defaults';
import {
  clampVisibilityForPrivacyUi,
  resolveVimeoSupportsUnlistedForPrivacyUi,
  visibilityOptionsForPrivacyUi,
} from '@/lib/platforms/vimeo-membership';
import {
  VIMEO_CONTENT_RATING_SAFE,
  VIMEO_CONTENT_RATING_TIER_MATURE,
  buildVimeoContentRatingPayload,
  buildVimeoPrimaryTierOptions,
  filterVimeoMatureDetailOptions,
  parseVimeoContentRatingTier,
} from '@/lib/platforms/vimeo-content-rating';
import {
  getDefaultScheduleDate,
  getDefaultScheduleTime,
  getLocalTimeZone,
  getSupportedTimeZones,
  isPublishAtInPast,
  utcIsoToZonedScheduleParts,
  zonedDateTimeToUtcIso,
} from '@/lib/youtube-schedule';
import { ScheduleDateTimeFields } from '@/components/scheduling/ScheduleDateTimeFields';

const DRAFT_THUMBNAIL_INPUT_ACCEPT = draftThumbnailFileInputAccept();

/** Shared draft thumbnail or a per-platform thumbnail override target. */
type ThumbnailUploadScope = 'shared' | DraftThumbnailPlatform;

/**
 * Defines the shape of draft editor values.
 */
export interface DraftEditorValues {
  id: string;
  title: string;
  description: string;
  tags: string[];
  /**
   * Shared calendar / recording date (`YYYY-MM-DD`) for date-capable platforms.
   * Overridable per platform via `platforms.*.dateOverride`.
   */
  recordedDate?: string;
  /**
   * Shared speaker display name for SermonAudio / Let's Church.
   * Per-platform name overrides live on `platforms.*.speakerName`.
   */
  speakerName?: string;
  /**
   * Shared series / playlist display name for YouTube / SermonAudio / Let's Church.
   * Per-platform overrides live on `playlistTitles` / `subtitle` / `seriesTitle`.
   */
  seriesName?: string;
  /** Organizational labels for grouping drafts in VideoSphere (not sent to platforms). */
  labels?: string[];
  visibility: Draft['visibility'];
  targets: ConnectedAccountPlatform[];
  platforms: DraftPlatforms;
  backupNaming?: BackupFileNameSettings;
  thumbnailR2Key?: string;
  thumbnailContentType?: string;
  thumbnailPreviewUrl?: string;
}

const YOUTUBE_LICENSE_OPTIONS = [
  { value: 'youtube', label: 'Standard YouTube License' },
  { value: 'creativeCommon', label: 'Creative Commons — Attribution' },
] as const;

/**
 * Select value for Vimeo’s “no Creative Commons license” choice.
 * Maps to `license: null` on save. Label matches Vimeo upload UI (“Select a license…”),
 * not “All Rights Reserved” (internal/API shorthand only).
 * When `license` is `undefined` on the draft, display falls back to account defaults instead.
 */
const VIMEO_LICENSE_NONE = '__vimeo_license_none__';
const VIMEO_LICENSE_NONE_LABEL = 'Select a license...';

/** Select sentinel for no Vimeo audience content rating selected. */
const VIMEO_CONTENT_RATING_NONE = '__vimeo_content_rating_none__';

const PREFERRED_PLATFORM_ORDER: ConnectedAccountPlatform[] = [
  'youtube',
  'vimeo',
  'google_drive',
  'sftp',
  'smb',
];

function comparePlatformsByPreference(
  a: ConnectedAccountPlatform,
  b: ConnectedAccountPlatform
): number {
  const ai = PREFERRED_PLATFORM_ORDER.indexOf(a);
  const bi = PREFERRED_PLATFORM_ORDER.indexOf(b);
  const aKnown = ai !== -1;
  const bKnown = bi !== -1;

  if (aKnown && bKnown) return ai - bi;
  if (aKnown) return -1;
  if (bKnown) return 1;
  return a.localeCompare(b);
}

const OVERRIDE_PLATFORMS = ['youtube', 'vimeo', 'sermon_audio', 'facebook', 'lets_church'] as const;

type OverridePlatform = (typeof OVERRIDE_PLATFORMS)[number];

/** Platforms whose APIs accept tags or hashtags on upload (Facebook Reels does not). */
const TAG_OVERRIDE_PLATFORMS = ['youtube', 'vimeo', 'sermon_audio'] as const;

type TagOverridePlatform = (typeof TAG_OVERRIDE_PLATFORMS)[number];

type CopyOverridePatch = Pick<PerPlatformCopyOverrides, 'titleOverride' | 'descriptionOverride'>;
type TagOverridePatch = Pick<PerPlatformCopyOverrides, 'tagsOverride'>;
type PrivacyOverridePatch = Pick<PerPlatformOverrides, 'visibilityOverride'>;

const OVERRIDE_PLATFORM_ORDER: OverridePlatform[] = [
  'youtube',
  'vimeo',
  'sermon_audio',
  'facebook',
  'lets_church',
];

const PRIVACY_PLATFORMS = ['youtube', 'vimeo', 'lets_church'] as const;

type PrivacyPlatform = (typeof PRIVACY_PLATFORMS)[number];

const PRIVACY_PLATFORM_ORDER: PrivacyPlatform[] = ['youtube', 'vimeo', 'lets_church'];

const BACKUP_TARGET_PLATFORMS: ConnectedAccountPlatform[] = ['google_drive', 'sftp', 'smb'];

type BackupTitlePlatform = (typeof BACKUP_TARGET_PLATFORMS)[number];

type TitleTargetPlatform = OverridePlatform | BackupTitlePlatform;

const BACKUP_DATE_FORMAT_OPTIONS: Array<{ value: BackupDateFormat; label: string }> = [
  { value: 'YYYYMMDD', label: 'YYYYMMDD' },
  { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD' },
  { value: 'YYYYDDMM', label: 'YYYYDDMM' },
  { value: 'YYYY-DD-MM', label: 'YYYY-DD-MM' },
];

const BACKUP_DATE_SUFFIX_OPTIONS: Array<{ value: BackupDateSuffix; label: string }> = [
  { value: 'AM', label: 'AM' },
  { value: '-AM', label: '-AM' },
  { value: 'PM', label: 'PM' },
  { value: '-PM', label: '-PM' },
];

function isBackupTarget(platform: ConnectedAccountPlatform): boolean {
  return BACKUP_TARGET_PLATFORMS.includes(platform);
}

function isBackupTitlePlatform(
  platform: ConnectedAccountPlatform
): platform is BackupTitlePlatform {
  return BACKUP_TARGET_PLATFORMS.includes(platform);
}

function isTitleTargetPlatform(
  platform: ConnectedAccountPlatform
): platform is TitleTargetPlatform {
  return isOverridePlatform(platform) || isBackupTitlePlatform(platform);
}

function sortTitleTargetPlatforms(platforms: TitleTargetPlatform[]): TitleTargetPlatform[] {
  return [...platforms].sort((a, b) => comparePlatformsByPreference(a, b));
}

function sortDraftThumbnailPlatforms(
  platforms: DraftThumbnailPlatform[]
): DraftThumbnailPlatform[] {
  return [...platforms].sort(
    (a, b) => DRAFT_THUMBNAIL_PLATFORM_ORDER.indexOf(a) - DRAFT_THUMBNAIL_PLATFORM_ORDER.indexOf(b)
  );
}

/**
 * Whether the draft editor should show the thumbnail upload section for the current target list.
 * @param targets - Selected distribute targets on the draft.
 * @returns True when at least one selected platform consumes draft thumbnails.
 */
function showDraftThumbnailUploadSection(targets: ConnectedAccountPlatform[]): boolean {
  if (targets.length === 0) return true;
  return targets.some((platform): platform is DraftThumbnailPlatform =>
    isDraftThumbnailPlatform(platform)
  );
}

/** SermonAudio short title (`displayTitle`) max length (including spaces). */
const SERMON_AUDIO_SHORT_TITLE_MAX_LENGTH = SERMON_AUDIO_SHORT_TITLE_THRESHOLD;

function isOverridePlatform(platform: ConnectedAccountPlatform): platform is OverridePlatform {
  return (OVERRIDE_PLATFORMS as readonly string[]).includes(platform);
}

function isTagOverridePlatform(
  platform: ConnectedAccountPlatform
): platform is TagOverridePlatform {
  return (TAG_OVERRIDE_PLATFORMS as readonly string[]).includes(platform);
}

function isPrivacyPlatform(platform: ConnectedAccountPlatform): platform is PrivacyPlatform {
  return (PRIVACY_PLATFORMS as readonly string[]).includes(platform);
}

function sortPrivacyPlatforms(platforms: PrivacyPlatform[]): PrivacyPlatform[] {
  return [...platforms].sort(
    (a, b) => PRIVACY_PLATFORM_ORDER.indexOf(a) - PRIVACY_PLATFORM_ORDER.indexOf(b)
  );
}

function platformUsesSharedTitle(fields: PerPlatformOverrides | undefined): boolean {
  const override = fields?.titleOverride;
  return override === undefined || override === null;
}

function platformUsesSharedDescription(fields: PerPlatformOverrides | undefined): boolean {
  const override = fields?.descriptionOverride;
  return override === undefined || override === null;
}

function platformUsesSharedTags(fields: PerPlatformOverrides | undefined): boolean {
  const override = fields?.tagsOverride;
  return override === undefined || override === null;
}

function platformUsesSharedVisibility(fields: PerPlatformOverrides | undefined): boolean {
  const override = fields?.visibilityOverride;
  return override === undefined || override === null;
}

function platformUsesSharedThumbnail(fields: PerPlatformOverrides | undefined): boolean {
  if (!fields || !('thumbnailR2KeyOverride' in fields)) return true;
  const key = fields.thumbnailR2KeyOverride;
  return key === undefined || key === null;
}

function platformUsesSharedDate(fields: { dateOverride?: string | null } | undefined): boolean {
  const override = fields?.dateOverride;
  return override === undefined || override === null;
}

function sortOverridePlatforms(platforms: OverridePlatform[]): OverridePlatform[] {
  return [...platforms].sort(
    (a, b) => OVERRIDE_PLATFORM_ORDER.indexOf(a) - OVERRIDE_PLATFORM_ORDER.indexOf(b)
  );
}

function sermonAudioEffectiveTitle(value: DraftEditorValues, usePerPlatformTitle: boolean): string {
  if (usePerPlatformTitle) {
    const override = value.platforms.sermon_audio?.titleOverride;
    if (override !== undefined && override !== null) return override;
  }
  return value.title;
}

function needsSermonAudioShortTitle(title: string): boolean {
  return title.length > SERMON_AUDIO_SHORT_TITLE_THRESHOLD;
}

function thumbnailInputIdForScope(scope: ThumbnailUploadScope): string {
  return scope === 'shared' ? 'draft-thumbnail-file-shared' : `draft-thumbnail-file-${scope}`;
}

function platformThumbnailSelectionLabel(
  platformFields: PerPlatformOverrides | undefined,
  fileName: string | undefined
): string {
  if (fileName) return fileName;
  if (platformFields?.thumbnailR2KeyOverride || platformFields?.thumbnailPreviewUrlOverride) {
    return platformFields.thumbnailR2KeyOverride?.split('/').pop() ?? 'Thumbnail selected';
  }
  return 'No file selected';
}

type SharedCopyField = 'title' | 'description' | 'tags';

function uploadFieldFocusId(field: DraftUploadFieldKey): string | null {
  if (field === 'title') return 'edit-title';
  if (field.startsWith('title:')) return `edit-title-${field.slice('title:'.length)}`;
  if (field === 'visibility') return 'edit-visibility';
  if (field.startsWith('visibility:'))
    return `edit-visibility-${field.slice('visibility:'.length)}`;
  if (field === 'speakerName') return 'edit-speaker';
  if (field === 'sermon_audio.speakerName') return 'edit-speaker-sermon_audio';
  if (field === 'recordedDate' || field === 'sermon_audio.preachDate') {
    return 'edit-recorded-date';
  }
  if (field.startsWith('recordedDate:')) {
    return `edit-recorded-date-${field.slice('recordedDate:'.length)}`;
  }
  if (field === 'sermon_audio.eventType') return 'draft-sermon-audio-event-type';
  if (field === 'sermon_audio.languageCode') return 'draft-sermon-audio-language';
  if (field === 'lets_church.speakerId') return 'edit-speaker-lets_church';
  return null;
}

/** Converts an ISO date-time string to a `datetime-local` input value (local time). */
function isoToDatetimeLocalValue(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Converts a `datetime-local` input value (local time) to an ISO string, or undefined when empty/invalid. */
function datetimeLocalValueToIso(local: string): string | undefined {
  if (!local) return undefined;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Human-readable local time zone name for schedule help text (e.g. "Atlantic Standard Time"). */
function localTimeZoneDisplayName(): string {
  try {
    const parts = new Intl.DateTimeFormat(undefined, { timeZoneName: 'long' }).formatToParts(
      new Date()
    );
    return parts.find((part) => part.type === 'timeZoneName')?.value ?? getLocalTimeZone();
  } catch {
    return getLocalTimeZone();
  }
}

/** Default `datetime-local` value for Let's Church schedule mode (local next default slot). */
function defaultLetsChurchScheduleLocalValue(): string {
  const tz = getLocalTimeZone();
  return `${getDefaultScheduleDate(tz)}T${getDefaultScheduleTime(tz)}`;
}

function SharedMetadataCheckbox({
  checked,
  onChange,
  hint,
  label = 'Use shared metadata',
}: {
  checked: boolean;
  onChange: (useShared: boolean) => void;
  hint: string;
  label?: string;
}) {
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" title={hint}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function SermonAudioShortTitleField({
  value,
  onChange,
  className,
  fieldBorderClassName,
}: {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  fieldBorderClassName: string;
}) {
  return (
    <div className={className}>
      <label
        htmlFor="draft-sermon-audio-display-title"
        className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
      >
        <PlatformIcon platform="sermon_audio" size={28} />
        <span>Short Title</span>
      </label>
      {/*
        maxLength blocks typing/paste in the UI; slice in onChange keeps controlled state
        ≤ 30 if autofill or a browser quirk bypasses the attribute (no-op for normal input).
      */}
      <input
        id="draft-sermon-audio-display-title"
        value={value}
        maxLength={SERMON_AUDIO_SHORT_TITLE_MAX_LENGTH}
        onChange={(event) =>
          onChange(event.target.value.slice(0, SERMON_AUDIO_SHORT_TITLE_MAX_LENGTH))
        }
        className={fieldBorderClassName}
      />
      <p className="mt-1 text-xs text-muted-foreground">
        Use when the main title is longer than {SERMON_AUDIO_SHORT_TITLE_THRESHOLD} characters.
      </p>
    </div>
  );
}

/** Tracks which YouTube metadata option endpoints have loaded successfully. */
interface YouTubeMetadataLoadedState {
  languages: boolean;
  categories: boolean;
  accountDefaults: boolean;
}

const EMPTY_YOUTUBE_METADATA_LOADED: YouTubeMetadataLoadedState = {
  languages: false,
  categories: false,
  accountDefaults: false,
};

function isYouTubeMetadataFullyLoaded(state: YouTubeMetadataLoadedState): boolean {
  return state.languages && state.categories && state.accountDefaults;
}

type UploadModalPhase = 'confirm' | 'uploading' | 'complete' | 'queued' | 'clearPendingConfirm';
type ClearPendingConfirmIntent = 'closeDraft' | 'clearOnly';

interface DraftMetadataModalProps {
  mode: 'create' | 'edit';
  value: DraftEditorValues | null;
  initialConnectedPlatforms?: ConnectedAccountPlatform[];
  initialConnectionsResolved?: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSave: (options?: {
    closeAfterSave?: boolean;
  }) => Promise<{ saved: boolean; draftId?: string; message?: string }>;
  onUploadComplete?: () => Promise<void> | void;
  onDelete?: (draftId: string) => Promise<boolean>;
  onChange: (next: DraftEditorValues) => void;
  /** Saved label library for chip colors in the label editor. */
  labelLibrary?: DraftLabelDefinition[];
  /** Called when the label library changes during editing (for example, color updates). */
  onLabelLibraryChange?: (library: DraftLabelDefinition[]) => void;
  /** Disable Dialog focus trap and scroll lock, e.g. when an onboarding tour overlay is active. */
  disableInteractionLock?: boolean;
}

interface DraftUploadHistoryItem {
  uploadJobId: string;
  status: UploadJobStatus;
  createdAt: string;
  updatedAt: string;
  r2FileAvailable: boolean | null;
  platforms: Array<{
    platform: ConnectedAccountPlatform;
    status: PlatformUploadStatus;
    updatedAt: string;
    errorMessage: string | null;
    retryable: boolean;
    retryReason: string;
    sermonAudioAutoPublishOnProcessed?: boolean;
    platformVideoId?: string;
    letsChurchChannelId?: string;
  }>;
}

/** Bound in-memory cache for instant history when switching drafts; evicts oldest (LRU). */
const UPLOAD_HISTORY_CACHE_MAX = 8;

function getCachedUploadHistory(
  map: Map<string, DraftUploadHistoryItem[]>,
  id: string
): DraftUploadHistoryItem[] | undefined {
  const v = map.get(id);
  if (v === undefined) return undefined;
  map.delete(id);
  map.set(id, v);
  return v;
}

function setCachedUploadHistory(
  map: Map<string, DraftUploadHistoryItem[]>,
  id: string,
  items: DraftUploadHistoryItem[]
) {
  if (map.has(id)) map.delete(id);
  map.set(id, items);
  while (map.size > UPLOAD_HISTORY_CACHE_MAX) {
    const k = map.keys().next().value as string | undefined;
    if (k === undefined) break;
    map.delete(k);
  }
}

/** Extract best-effort partial field values from a partially-assembled JSON string. */
/**
 * Renders the draft metadata modal component.
 * @param props - Component props.
 * @returns The rendered UI output.
 */
export function DraftMetadataModal({
  mode,
  value,
  initialConnectedPlatforms,
  initialConnectionsResolved,
  isSaving,
  onClose,
  onSave,
  onUploadComplete,
  onDelete,
  onChange,
  labelLibrary,
  onLabelLibraryChange,
  disableInteractionLock = false,
}: DraftMetadataModalProps) {
  const router = useRouter();
  const isMinSmViewport = useMinSmViewport();
  const draftId = value?.id ?? null;
  const youtubeTargetActive = value?.targets.includes('youtube') ?? false;
  const vimeoTargetActive = value?.targets.includes('vimeo') ?? false;
  const [connectedPlatforms, setConnectedPlatforms] = useState<ConnectedAccountPlatform[]>(
    initialConnectedPlatforms ?? []
  );
  const [usedPlatforms, setUsedPlatforms] = useState<ConnectedAccountPlatform[]>([]);
  const [isLoadingPlatforms, setIsLoadingPlatforms] = useState(false);
  const [hasLoadedConnections, setHasLoadedConnections] = useState(
    Boolean(initialConnectionsResolved)
  );
  const [connectionsError, setConnectionsError] = useState<string | null>(null);
  const [platformWarning, setPlatformWarning] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const labelInputRef = useRef<DraftLabelInputHandle>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  /** True when server cancel failed after XHR abort; keeps retry/clear UI until resolved. */
  const [cancelServerFailed, setCancelServerFailed] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadComplete, setUploadComplete] = useState(false);
  const [currentUploadJobId, setCurrentUploadJobId] = useState<string | null>(null);
  const [isCancellingUpload, setIsCancellingUpload] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [uploadModalPhase, setUploadModalPhase] = useState<UploadModalPhase | null>(null);
  const showUploadModal = uploadModalPhase !== null;
  const [isDeleting, setIsDeleting] = useState(false);
  const [uploadHistory, setUploadHistory] = useState<DraftUploadHistoryItem[]>([]);
  const [isLoadingUploadHistory, setIsLoadingUploadHistory] = useState(false);
  const [showUploadHistory, setShowUploadHistory] = useState(false);
  const [showYouTubeImportModal, setShowYouTubeImportModal] = useState(false);
  const [youtubeImportDraftId, setYoutubeImportDraftId] = useState<string | null>(null);
  const [draftYoutubeImport, setDraftYoutubeImport] = useState<YoutubeImportJob | null>(null);
  const [showClearYoutubeImportConfirm, setShowClearYoutubeImportConfirm] = useState(false);
  const [showCancelYoutubeImportConfirm, setShowCancelYoutubeImportConfirm] = useState(false);
  const [isYoutubeImportConfirmBusy, setIsYoutubeImportConfirmBusy] = useState(false);
  const [showUploadProgressModalHistory, setShowUploadProgressModalHistory] = useState(false);
  const [expandedUploadHistoryIds, setExpandedUploadHistoryIds] = useState<Set<string>>(new Set());
  const [retryingUploadKey, setRetryingUploadKey] = useState<string | null>(null);
  const [platformOverrideTagInput, setPlatformOverrideTagInput] = useState<
    Partial<Record<OverridePlatform, string>>
  >({});
  const [ageRestrictionsExpanded, setAgeRestrictionsExpanded] = useState(false);
  const [showMoreExpanded, setShowMoreExpanded] = useState(false);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [scheduleTimeZone, setScheduleTimeZone] = useState('');
  const scheduleInitializedRef = useRef(false);
  const [fbScheduleDate, setFbScheduleDate] = useState('');
  const [fbScheduleTime, setFbScheduleTime] = useState('');
  const [fbScheduleTimeZone, setFbScheduleTimeZone] = useState('');
  const fbScheduleInitializedRef = useRef(false);
  const [saScheduleExpanded, setSaScheduleExpanded] = useState(false);
  const [saScheduleDate, setSaScheduleDate] = useState('');
  const [saScheduleTime, setSaScheduleTime] = useState('');
  const [saScheduleTimeZone, setSaScheduleTimeZone] = useState('');
  const saScheduleInitializedRef = useRef(false);
  const [letsChurchPublishMode, setLetsChurchPublishMode] = useState<'now' | 'schedule'>('now');
  const [letsChurchPublishModeDraftId, setLetsChurchPublishModeDraftId] = useState<string | null>(
    null
  );
  if (draftId !== letsChurchPublishModeDraftId) {
    setLetsChurchPublishModeDraftId(draftId);
    setLetsChurchPublishMode(value?.platforms.lets_church?.scheduledPublishAt ? 'schedule' : 'now');
  }
  const supportedTimeZones = useMemo(() => getSupportedTimeZones(), []);
  const [youtubeLanguages, setYoutubeLanguages] = useState<Array<{ id: string; name: string }>>([]);
  const [youtubeCategories, setYoutubeCategories] = useState<Array<{ id: string; title: string }>>(
    []
  );
  const [youtubeAccountDefaults, setYoutubeAccountDefaults] = useState<
    YouTubeAccountDefaults | undefined
  >();
  const youtubeDefaultsSeededRef = useRef<string | null>(null);
  const [vimeoContentRatings, setVimeoContentRatings] = useState<
    Array<{ code: string; name: string }>
  >([]);
  const [vimeoCategories, setVimeoCategories] = useState<VimeoCategoryOption[]>([]);
  const [vimeoLicenses, setVimeoLicenses] = useState<VimeoLicenseOption[]>([]);
  const [vimeoAccountDefaults, setVimeoAccountDefaults] = useState<
    VimeoAccountDefaults | undefined
  >();
  const [vimeoMetadataLoaded, setVimeoMetadataLoaded] = useState(false);
  const vimeoDefaultsSeededRef = useRef<string | null>(null);
  const vimeoMetadataLoadedRef = useRef(false);
  const vimeoMetadataRequestIdRef = useRef(0);
  const [vimeoMetadataLoadError, setVimeoMetadataLoadError] = useState<string | null>(null);
  const youtubeMetadataLoadedRef = useRef<YouTubeMetadataLoadedState>({
    ...EMPTY_YOUTUBE_METADATA_LOADED,
  });
  const youtubeMetadataRequestIdRef = useRef(0);
  const [uploadFieldErrors, setUploadFieldErrors] = useState<Set<DraftUploadFieldKey>>(new Set());
  /** Shared-speaker flow: LC match/create failure message (cleared on success). */
  const [sharedLetsChurchSpeakerError, setSharedLetsChurchSpeakerError] = useState<string | null>(
    null
  );
  /** Shared-series flow: LC match/create failure message (cleared on success). */
  const [sharedLetsChurchSeriesError, setSharedLetsChurchSeriesError] = useState<string | null>(
    null
  );
  const [sermonEventTypes, setSermonEventTypes] = useState<string[] | null>(null);
  const [sermonEventTypesLoadFailed, setSermonEventTypesLoadFailed] = useState(false);
  const [sermonLanguages, setSermonLanguages] = useState<SermonAudioLanguageOption[] | null>(null);
  const [sermonLanguagesLoadFailed, setSermonLanguagesLoadFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const thumbnailInputRefs = useRef<Partial<Record<ThumbnailUploadScope, HTMLInputElement>>>({});
  const thumbnailSectionRef = useRef<HTMLDivElement>(null);
  const thumbnailAnnouncerRef = useRef<HTMLDivElement>(null);
  const thumbnailAnnounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modalAnnouncerRef = useRef<HTMLDivElement>(null);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announceRafRef = useRef<number | null>(null);
  const latestAnnouncementIdRef = useRef(0);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [modalStatusMsg, setModalStatusMsg] = useState<string | null>(null);
  const thumbnailXhrRef = useRef<XMLHttpRequest | null>(null);
  const thumbnailRequestAbortRef = useRef<AbortController | null>(null);
  const [thumbnailUploadScope, setThumbnailUploadScope] = useState<ThumbnailUploadScope | null>(
    null
  );
  const [thumbnailUploadProgress, setThumbnailUploadProgress] = useState(0);
  const [thumbnailFileNames, setThumbnailFileNames] = useState<
    Partial<Record<ThumbnailUploadScope, string>>
  >({});
  const thumbnailUploading = thumbnailUploadScope !== null;
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const uploadSessionRef = useRef<{ uploadJobId: string; uploadId: string } | null>(null);
  const uploadCancelledRef = useRef(false);
  const clearPendingConfirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const clearPendingConfirmIntentRef = useRef<ClearPendingConfirmIntent>('clearOnly');
  const uploadHistoryCacheRef = useRef(new Map<string, DraftUploadHistoryItem[]>());
  const hadActiveJobsRef = useRef(false);
  const isMountedRef = useRef(true);
  /** Tracks the open modal’s draft id so we can ignore stale AI responses after close or draft switch. */
  const latestDraftIdRef = useRef<string | null>(null);
  latestDraftIdRef.current = draftId;
  /** Avoid stale closures in async flows (e.g. thumbnail upload). */
  const latestValueRef = useRef<DraftEditorValues | null>(null);
  useEffect(() => {
    latestValueRef.current = value ?? null;
  }, [value]);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
      if (announceRafRef.current !== null) cancelAnimationFrame(announceRafRef.current);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      if (thumbnailAnnounceTimerRef.current) clearTimeout(thumbnailAnnounceTimerRef.current);
    };
  }, []);

  // Announces a message to screen readers within the modal's focus context,
  // avoiding the re-read triggered by focus returning to the dialog after a
  // Sonner toast. Clears first so repeated identical strings re-announce.
  // Also shows a brief visual status banner inside the modal for sighted users.
  const announceInModal = useCallback((message: string) => {
    if (!isMountedRef.current) return;
    const announcementId = ++latestAnnouncementIdRef.current;

    // Visual status for sighted users (auto-dismiss after 4 s)
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setModalStatusMsg(message);
    statusTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      setModalStatusMsg(null);
    }, 4000);

    // Screen reader announcement
    if (!modalAnnouncerRef.current) return;
    if (announceTimerRef.current) {
      clearTimeout(announceTimerRef.current);
      announceTimerRef.current = null;
    }
    if (announceRafRef.current !== null) {
      cancelAnimationFrame(announceRafRef.current);
      announceRafRef.current = null;
    }
    // Remove existing children silently — aria-relevant="additions" means removals don't announce.
    while (modalAnnouncerRef.current.firstChild) {
      modalAnnouncerRef.current.removeChild(modalAnnouncerRef.current.firstChild);
    }
    announceRafRef.current = requestAnimationFrame(() => {
      announceRafRef.current = null;
      if (!isMountedRef.current) return;
      if (announcementId !== latestAnnouncementIdRef.current) return;
      if (modalAnnouncerRef.current) {
        // Appending a new text node IS an addition → announces exactly once.
        modalAnnouncerRef.current.appendChild(document.createTextNode(message));
        // Remove after 1.5 s so stale text isn't re-read during virtual navigation.
        // Removal is silent because aria-relevant="additions" excludes removals.
        const timerId = setTimeout(() => {
          if (!isMountedRef.current) return;
          if (announcementId !== latestAnnouncementIdRef.current) return;
          if (modalAnnouncerRef.current) {
            while (modalAnnouncerRef.current.firstChild) {
              modalAnnouncerRef.current.removeChild(modalAnnouncerRef.current.firstChild);
            }
          }
          if (announceTimerRef.current === timerId) {
            announceTimerRef.current = null;
          }
        }, 1500);
        announceTimerRef.current = timerId;
      }
    });
  }, []);

  // Announces a message inside the thumbnail section's own live region so
  // screen readers pick it up while focus is on the thumbnail container.
  const announceThumbnail = useCallback((message: string) => {
    const el = thumbnailAnnouncerRef.current;
    if (!el || !isMountedRef.current) return;
    if (thumbnailAnnounceTimerRef.current) {
      clearTimeout(thumbnailAnnounceTimerRef.current);
      thumbnailAnnounceTimerRef.current = null;
    }
    el.textContent = '';
    requestAnimationFrame(() => {
      if (!isMountedRef.current || !thumbnailAnnouncerRef.current) return;
      thumbnailAnnouncerRef.current.textContent = message;
      thumbnailAnnounceTimerRef.current = setTimeout(() => {
        if (thumbnailAnnouncerRef.current) thumbnailAnnouncerRef.current.textContent = '';
        thumbnailAnnounceTimerRef.current = null;
      }, 4000);
    });
  }, []);

  const resetThumbnailUploadUi = useCallback(() => {
    setThumbnailUploadScope(null);
    setThumbnailUploadProgress(0);
    for (const input of Object.values(thumbnailInputRefs.current)) {
      if (input) {
        input.value = '';
      }
    }
  }, []);

  const abortThumbnailUploadFlow = useCallback(() => {
    thumbnailRequestAbortRef.current?.abort();
    thumbnailRequestAbortRef.current = null;
    if (thumbnailXhrRef.current) {
      thumbnailXhrRef.current.abort();
      thumbnailXhrRef.current = null;
    }
  }, []);

  const snapshotEditor = (editor: DraftEditorValues): DraftEditorValues => ({
    ...editor,
    tags: [...editor.tags],
    labels: [...(editor.labels ?? [])],
    targets: [...editor.targets],
    backupNaming: { ...normalizeBackupFileNameSettings(editor.backupNaming) },
    platforms: {
      youtube: editor.platforms.youtube !== undefined ? { ...editor.platforms.youtube } : undefined,
      vimeo: editor.platforms.vimeo !== undefined ? { ...editor.platforms.vimeo } : undefined,
      google_drive:
        editor.platforms.google_drive !== undefined
          ? { ...editor.platforms.google_drive }
          : undefined,
      sftp: editor.platforms.sftp !== undefined ? { ...editor.platforms.sftp } : undefined,
      smb: editor.platforms.smb !== undefined ? { ...editor.platforms.smb } : undefined,
      sermon_audio:
        editor.platforms.sermon_audio !== undefined
          ? { ...editor.platforms.sermon_audio }
          : undefined,
      lets_church:
        editor.platforms.lets_church !== undefined
          ? { ...editor.platforms.lets_church }
          : undefined,
    },
    ...(editor.thumbnailR2Key !== undefined ? { thumbnailR2Key: editor.thumbnailR2Key } : {}),
    ...(editor.thumbnailContentType !== undefined
      ? { thumbnailContentType: editor.thumbnailContentType }
      : {}),
    ...(editor.thumbnailPreviewUrl !== undefined
      ? { thumbnailPreviewUrl: editor.thumbnailPreviewUrl }
      : {}),
  });

  const loadUploadHistory = async (id: string, signal?: AbortSignal) => {
    const skipIfAborted = () => Boolean(signal?.aborted);
    // Background refresh when we already have cached rows for this draft — avoids
    // flashing the loading UI on draft switches (draftId effect hydrates from cache first).
    const hadCached = uploadHistoryCacheRef.current.has(id);
    let showedLoading = false;
    if (!hadCached) {
      setIsLoadingUploadHistory(true);
      showedLoading = true;
    }
    try {
      const response = await fetch(`/api/drafts/${id}/upload-history`, {
        cache: 'no-store',
        signal,
      });
      if (skipIfAborted()) return;

      if (!response.ok) {
        if (skipIfAborted()) return;
        setUploadHistory([]);
        setCachedUploadHistory(uploadHistoryCacheRef.current, id, []);
        return;
      }
      const payload = (await response.json()) as ApiResponse<DraftUploadHistoryItem[]>;
      if (skipIfAborted()) return;
      const history = Array.isArray(payload.data) ? payload.data : [];
      setUploadHistory(history);
      setCachedUploadHistory(uploadHistoryCacheRef.current, id, history);
    } catch (error) {
      if (skipIfAborted()) return;
      const isAbortError =
        (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError';
      if (isAbortError) return;
      if (skipIfAborted()) return;
      setUploadHistory([]);
      setCachedUploadHistory(uploadHistoryCacheRef.current, id, []);
    } finally {
      if (!signal?.aborted && showedLoading) {
        setIsLoadingUploadHistory(false);
      }
    }
  };

  /**
   * Loads the draft's YouTube import job into state.
   *
   * A failed or aborted load keeps the job already shown (so a transient error cannot hide a
   * running import or stop its polling); it only drops a job that belongs to another draft.
   * @param id - Draft id to load the import for.
   * @param signal - Optional abort signal for the request.
   * @returns `true` when the server response was applied, `false` on failure or abort.
   */
  const loadDraftYoutubeImport = useCallback(
    async (id: string, signal?: AbortSignal): Promise<boolean> => {
      const dropStaleImport = () =>
        setDraftYoutubeImport((current) => (current && current.draftId !== id ? null : current));
      try {
        const response = await fetch(`/api/drafts/${id}/youtube-import`, {
          cache: 'no-store',
          signal,
        });
        if (signal?.aborted) return false;
        if (!response.ok) {
          dropStaleImport();
          return false;
        }
        const payload = (await response.json()) as ApiResponse<YoutubeImportJob | null>;
        setDraftYoutubeImport(payload.data ?? null);
        return true;
      } catch (error) {
        if (signal?.aborted) return false;
        const isAbortError =
          (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError';
        if (isAbortError) return false;
        dropStaleImport();
        return false;
      }
    },
    []
  );

  /** Reconcile thumbnail fields with the server after distribute consumes and clears them. */
  const syncDraftThumbnailFromServer = useCallback(
    async (id: string) => {
      try {
        const response = await fetch(`/api/drafts/${id}`, { cache: 'no-store' });
        if (!response.ok) return;
        const payload = (await response.json()) as ApiResponse<
          Draft & { thumbnailPreviewUrl?: string }
        >;
        const serverDraft = payload.data;
        if (!serverDraft || latestDraftIdRef.current !== id) return;

        const latest = latestValueRef.current;
        if (!latest) return;

        const serverKey = serverDraft.thumbnailR2Key;
        const serverType = serverDraft.thumbnailContentType;
        const serverPreview = serverDraft.thumbnailPreviewUrl;

        const unchanged =
          (latest.thumbnailR2Key ?? undefined) === (serverKey ?? undefined) &&
          (latest.thumbnailContentType ?? undefined) === (serverType ?? undefined) &&
          (latest.thumbnailPreviewUrl ?? undefined) === (serverPreview ?? undefined);

        if (unchanged) return;

        onChange({
          ...latest,
          thumbnailR2Key: serverKey,
          thumbnailContentType: serverType,
          thumbnailPreviewUrl: serverPreview,
        });
      } catch {
        // Best-effort; modal stays usable if refresh fails.
      }
    },
    [onChange]
  );

  const retryPlatformUpload = async (uploadJobId: string, platform: ConnectedAccountPlatform) => {
    const retryKey = `${uploadJobId}:${platform}`;
    setRetryingUploadKey(retryKey);
    try {
      const response = await fetch(`/api/uploads/jobs/${uploadJobId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platforms: [platform] }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? 'Retry failed');
      }
      toast.success('Retry started');
      if (draftId) {
        await loadUploadHistory(draftId);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Retry failed');
    } finally {
      setRetryingUploadKey(null);
    }
  };

  const retrySpeakerAttribution = async (uploadJobId: string) => {
    const retryKey = `${uploadJobId}:lets_church:speaker-attribution`;
    setRetryingUploadKey(retryKey);
    try {
      const response = await fetch(`/api/uploads/jobs/${uploadJobId}/retry-speaker-attribution`, {
        method: 'POST',
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? 'Speaker attribution retry failed');
      }
      toast.success('Speaker attribution retry started');
      if (draftId) {
        await loadUploadHistory(draftId);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Speaker attribution retry failed');
    } finally {
      setRetryingUploadKey(null);
    }
  };

  const retrySermonAudioPublish = async (uploadJobId: string) => {
    const retryKey = `${uploadJobId}:sermon_audio:publish`;
    setRetryingUploadKey(retryKey);
    try {
      const response = await fetch(`/api/uploads/jobs/${uploadJobId}/retry-sermon-audio-publish`, {
        method: 'POST',
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? 'SermonAudio publish retry failed');
      }
      toast.success('SermonAudio publish retry started');
      if (draftId) {
        await loadUploadHistory(draftId);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'SermonAudio publish retry failed');
    } finally {
      setRetryingUploadKey(null);
    }
  };

  const activeUploadJobIds = useMemo(
    () =>
      uploadHistory
        .filter(
          (item) =>
            item.status === 'pending' ||
            item.status === 'uploading' ||
            item.status === 'distributing' ||
            item.platforms.some((platform) =>
              isPlatformUploadRowActive({
                platform: platform.platform,
                status: platform.status,
                sermonAudioAutoPublishOnProcessed: platform.sermonAudioAutoPublishOnProcessed,
                updatedAt: platform.updatedAt,
              })
            )
        )
        .map((item) => item.uploadJobId),
    [uploadHistory]
  );
  const activeUploadJobSetKey = useMemo(
    () => [...activeUploadJobIds].sort().join('|'),
    [activeUploadJobIds]
  );
  const latestActiveUploadJobIdsRef = useRef<string[]>([]);
  latestActiveUploadJobIdsRef.current = activeUploadJobIds;
  const latestActiveJobSetKeyRef = useRef('');
  latestActiveJobSetKeyRef.current = activeUploadJobSetKey;

  useEffect(() => {
    if (!draftId) {
      uploadHistoryCacheRef.current.clear();
      setUsedPlatforms([]);
      setUploadHistory([]);
      setShowUploadHistory(false);
      setShowUploadProgressModalHistory(false);
      setExpandedUploadHistoryIds(new Set());
      setIsLoadingUploadHistory(false);
      return;
    }
    // Prevent stale history from the previously opened draft from flashing
    // while the current draft's history request is in flight.
    const cached = getCachedUploadHistory(uploadHistoryCacheRef.current, draftId);
    setUploadHistory(cached ?? []);
    setIsLoadingUploadHistory(cached === undefined);
  }, [draftId]);

  useEffect(() => {
    return () => {};
  }, [draftId]);

  useEffect(() => {
    return () => {
      if (xhrRef.current) {
        xhrRef.current.abort();
        xhrRef.current = null;
      }
      abortThumbnailUploadFlow();
    };
  }, [abortThumbnailUploadFlow]);

  useEffect(() => {
    return () => {
      abortThumbnailUploadFlow();
      resetThumbnailUploadUi();
    };
  }, [abortThumbnailUploadFlow, draftId, resetThumbnailUploadUi]);

  useEffect(() => {
    if (initialConnectedPlatforms) {
      setConnectedPlatforms(initialConnectedPlatforms);
    }
  }, [initialConnectedPlatforms]);

  useEffect(() => {
    if (typeof initialConnectionsResolved === 'boolean') {
      setHasLoadedConnections(initialConnectionsResolved);
    }
  }, [initialConnectionsResolved]);

  useEffect(() => {
    if (!value) return;
    if (!hasLoadedConnections || connectionsError !== null) return;

    const connectedSet = new Set(connectedPlatforms);
    const connectedTargets = value.targets.filter((platform) => connectedSet.has(platform));
    if (connectedTargets.length === value.targets.length) return;

    const nextTargets =
      connectedTargets.length > 0
        ? connectedTargets
        : [...connectedPlatforms].sort(comparePlatformsByPreference);

    if (nextTargets.length === 0) return;

    onChange({
      ...value,
      targets: nextTargets,
    });
  }, [connectedPlatforms, connectionsError, hasLoadedConnections, onChange, value]);

  useEffect(() => {
    if (!draftId) return;
    const controller = new AbortController();

    setUsedPlatforms([]);

    const loadUsedPlatforms = async () => {
      try {
        const response = await fetch(`/api/drafts/${draftId}/used-platforms`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) return;
        const payload = (await response.json()) as ApiResponse<ConnectedAccountPlatform[]>;
        if (!Array.isArray(payload.data)) return;
        setUsedPlatforms(payload.data);
      } catch {
        if (controller.signal.aborted) return;
        // Best-effort enhancement; keep modal usable if this request fails.
        setUsedPlatforms([]);
      }
    };

    void loadUsedPlatforms();
    return () => controller.abort();
  }, [draftId]);

  useEffect(() => {
    if (!draftId) return;
    const controller = new AbortController();
    void loadUploadHistory(draftId, controller.signal);
    void loadDraftYoutubeImport(draftId, controller.signal);
    return () => controller.abort();
  }, [draftId, loadDraftYoutubeImport]);

  const draftYoutubeImportId = draftYoutubeImport?.id;
  const draftYoutubeImportStatus = draftYoutubeImport?.status;

  useEffect(() => {
    if (
      !draftId ||
      !draftYoutubeImportId ||
      draftYoutubeImportStatus == null ||
      !isActiveYoutubeImportStatus(draftYoutubeImportStatus)
    ) {
      return;
    }

    const controller = new AbortController();
    const intervalId = window.setInterval(() => {
      void loadDraftYoutubeImport(draftId, controller.signal);
    }, 3000);

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [draftId, draftYoutubeImportId, draftYoutubeImportStatus, loadDraftYoutubeImport]);

  const needsLiveUploadHistoryUpdates =
    uploading || uploadComplete || showUploadHistory || showUploadModal;

  useEffect(() => {
    if (!activeUploadJobSetKey) {
      // If we just transitioned from active -> idle, do one final full refresh
      // to avoid stale "uploading" states from the last targeted poll tick.
      if (hadActiveJobsRef.current && draftId) {
        hadActiveJobsRef.current = false;
        void (async () => {
          await loadUploadHistory(draftId);
          await syncDraftThumbnailFromServer(draftId);
        })();
      }
      return;
    }
    // Retry buttons and terminal failure states come from upload-history GET; polling is only
    // for live in-flight work (current upload, or expanded history while rows may still change).
    if (!needsLiveUploadHistoryUpdates) {
      return;
    }
    hadActiveJobsRef.current = true;
    const pollDraftId = draftId;
    const pollJobSetKey = activeUploadJobSetKey;
    const controller = new AbortController();
    let disposed = false;

    const pollActiveJobs = async () => {
      if (disposed) return;
      const idsToPoll = latestActiveUploadJobIdsRef.current;
      if (idsToPoll.length === 0) return;
      const responses = await Promise.all(
        idsToPoll.map(async (uploadJobId) => {
          try {
            const response = await fetch(`/api/uploads/jobs/${uploadJobId}`, {
              cache: 'no-store',
              signal: controller.signal,
            });
            if (!response.ok) return null;
            const payload = (await response.json()) as ApiResponse<DraftUploadHistoryItem>;
            return payload.data;
          } catch {
            if (controller.signal.aborted) return null;
            return null;
          }
        })
      );

      if (disposed || controller.signal.aborted) return;
      if (!pollDraftId || latestDraftIdRef.current !== pollDraftId) return;
      if (latestActiveJobSetKeyRef.current !== pollJobSetKey) return;

      const byId = new Map(
        responses
          .filter((item): item is DraftUploadHistoryItem => item !== null)
          .map((item) => [item.uploadJobId, item])
      );

      if (byId.size === 0) return;

      setUploadHistory((prev) => prev.map((item) => byId.get(item.uploadJobId) ?? item));
    };

    // Poll immediately so UI updates without waiting for first interval tick.
    void pollActiveJobs();
    const intervalId = window.setInterval(() => {
      void pollActiveJobs();
    }, 3000);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [activeUploadJobSetKey, draftId, needsLiveUploadHistoryUpdates, syncDraftThumbnailFromServer]);

  useEffect(() => {
    if (!draftId) return;

    // Drafts page (and similar parents) may already fetch connections with the same
    // freshness guarantees; avoid a duplicate request on every modal open.
    if (initialConnectionsResolved) {
      setConnectionsError(null);
      setIsLoadingPlatforms(false);
      return;
    }

    const controller = new AbortController();

    const loadConnections = async () => {
      setConnectionsError(null);
      setIsLoadingPlatforms(true);
      setHasLoadedConnections(false);
      try {
        const response = await fetch('/api/platforms/connections', {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) {
          const err = (await response.json().catch(() => null)) as { message?: string } | null;
          throw new Error(err?.message ?? 'Failed to load connected platforms');
        }
        const payload = (await response.json()) as ApiResponse<ConnectedAccountPublic[]>;
        const platforms = Array.isArray(payload.data)
          ? getUsableConnectedPlatforms(payload.data)
          : [];
        setConnectedPlatforms(platforms);
      } catch (error) {
        if (controller.signal.aborted) return;
        setConnectedPlatforms([]);
        setConnectionsError(
          error instanceof Error ? error.message : 'Failed to load connected platforms'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingPlatforms(false);
          setHasLoadedConnections(true);
        }
      }
    };

    void loadConnections();
    return () => controller.abort();
  }, [draftId, initialConnectionsResolved]);

  useEffect(() => {
    if (draftId) {
      youtubeDefaultsSeededRef.current = null;
      vimeoDefaultsSeededRef.current = null;
      vimeoMetadataLoadedRef.current = false;
      setVimeoMetadataLoaded(false);
      setVimeoAccountDefaults(undefined);
      return;
    }

    setYoutubeLanguages([]);
    setYoutubeCategories([]);
    setYoutubeAccountDefaults(undefined);
    youtubeMetadataLoadedRef.current = { ...EMPTY_YOUTUBE_METADATA_LOADED };
    setVimeoContentRatings([]);
    setVimeoCategories([]);
    setVimeoLicenses([]);
    setVimeoAccountDefaults(undefined);
    vimeoMetadataLoadedRef.current = false;
    setVimeoMetadataLoaded(false);
    setVimeoMetadataLoadError(null);
  }, [draftId]);

  useEffect(() => {
    if (!youtubeTargetActive || !draftId) {
      return;
    }
    if (isYouTubeMetadataFullyLoaded(youtubeMetadataLoadedRef.current)) {
      return;
    }

    const requestId = ++youtubeMetadataRequestIdRef.current;
    const loadedAtStart = youtubeMetadataLoadedRef.current;

    const loadYouTubeMetadataOptions = async () => {
      try {
        const [languagesResponse, categoriesResponse, accountDefaultsResponse] = await Promise.all([
          loadedAtStart.languages
            ? Promise.resolve(null)
            : fetch('/api/platforms/youtube/languages', { cache: 'no-store' }),
          loadedAtStart.categories
            ? Promise.resolve(null)
            : fetch('/api/platforms/youtube/categories', { cache: 'no-store' }),
          loadedAtStart.accountDefaults
            ? Promise.resolve(null)
            : fetch('/api/platforms/youtube/account-defaults', { cache: 'no-store' }),
        ]);

        if (requestId !== youtubeMetadataRequestIdRef.current) {
          return;
        }

        if (languagesResponse?.ok) {
          const payload = (await languagesResponse.json()) as ApiResponse<
            Array<{ id: string; name: string }>
          >;
          if (Array.isArray(payload.data)) {
            setYoutubeLanguages(payload.data);
          }
          youtubeMetadataLoadedRef.current.languages = true;
        }

        if (categoriesResponse?.ok) {
          const payload = (await categoriesResponse.json()) as ApiResponse<
            Array<{ id: string; title: string }>
          >;
          if (Array.isArray(payload.data)) {
            setYoutubeCategories(payload.data);
          }
          youtubeMetadataLoadedRef.current.categories = true;
        }

        if (accountDefaultsResponse?.ok) {
          const payload =
            (await accountDefaultsResponse.json()) as ApiResponse<YouTubeAccountDefaults>;
          if (payload.data) {
            setYoutubeAccountDefaults(payload.data);
          }
          youtubeMetadataLoadedRef.current.accountDefaults = true;
        }
      } catch {
        // Language/category/account-default lists are optional for editing.
      }
    };

    void loadYouTubeMetadataOptions();

    return () => {
      youtubeMetadataRequestIdRef.current += 1;
    };
  }, [draftId, youtubeTargetActive]);

  useEffect(() => {
    if (!vimeoTargetActive || !draftId) {
      setVimeoMetadataLoaded(false);
      return;
    }
    if (vimeoMetadataLoadedRef.current) {
      setVimeoMetadataLoaded(true);
      return;
    }

    const requestId = ++vimeoMetadataRequestIdRef.current;
    setVimeoMetadataLoadError(null);

    const loadVimeoMetadataOptions = async () => {
      try {
        const response = await fetch('/api/platforms/vimeo/metadata-options', {
          cache: 'no-store',
        });

        if (requestId !== vimeoMetadataRequestIdRef.current) {
          return;
        }

        const payload = (await response.json().catch(() => null)) as ApiResponse<{
          contentRatings: Array<{ code: string; name: string }>;
          categories: VimeoCategoryOption[];
          licenses: VimeoLicenseOption[];
          accountDefaults: VimeoAccountDefaults;
        }> | null;

        if (response.ok) {
          const bundle = payload?.data;
          if (
            bundle &&
            typeof bundle === 'object' &&
            !Array.isArray(bundle) &&
            Array.isArray(bundle.contentRatings) &&
            Array.isArray(bundle.categories) &&
            Array.isArray(bundle.licenses) &&
            bundle.accountDefaults &&
            typeof bundle.accountDefaults === 'object'
          ) {
            setVimeoContentRatings(bundle.contentRatings);
            setVimeoCategories(bundle.categories);
            setVimeoLicenses(bundle.licenses);
            setVimeoAccountDefaults(bundle.accountDefaults);
            vimeoMetadataLoadedRef.current = true;
            setVimeoMetadataLoaded(true);
            setVimeoMetadataLoadError(null);
            return;
          }
        }

        setVimeoMetadataLoadError(
          payload?.message ??
            'Failed to load Vimeo metadata. Reconnect Vimeo in Settings if this persists.'
        );
        setVimeoMetadataLoaded(true);
      } catch {
        if (requestId !== vimeoMetadataRequestIdRef.current) {
          return;
        }
        setVimeoMetadataLoadError(
          'Failed to load Vimeo metadata. Check your connection and try reopening the draft.'
        );
        setVimeoMetadataLoaded(true);
      }
    };

    void loadVimeoMetadataOptions();

    return () => {
      vimeoMetadataRequestIdRef.current += 1;
    };
  }, [draftId, vimeoTargetActive]);

  useEffect(() => {
    if (!youtubeTargetActive) {
      youtubeMetadataLoadedRef.current = { ...EMPTY_YOUTUBE_METADATA_LOADED };
    }
  }, [youtubeTargetActive]);

  useEffect(() => {
    if (!vimeoTargetActive) {
      vimeoMetadataLoadedRef.current = false;
      setVimeoMetadataLoaded(false);
    }
  }, [vimeoTargetActive]);

  useEffect(() => {
    if (!value) {
      abortThumbnailUploadFlow();
      resetThumbnailUploadUi();
      setPlatformWarning(null);
      setTagInput('');
      setUploadComplete(false);
      setUploadModalPhase(null);
      setShowUploadProgressModalHistory(false);
      clearPendingConfirmResolverRef.current?.(false);
      clearPendingConfirmResolverRef.current = null;
      clearPendingConfirmIntentRef.current = 'clearOnly';
      return;
    }
    if (value.targets.length > 0) {
      setPlatformWarning(null);
    }
  }, [abortThumbnailUploadFlow, resetThumbnailUploadUi, value]);

  useEffect(() => {
    setThumbnailFileNames({});
  }, [draftId]);

  useEffect(() => {
    if (!value?.targets.includes('sermon_audio')) {
      return;
    }

    let cancelled = false;

    const loadSermonEventTypes = async () => {
      try {
        const response = await fetch(
          '/api/platforms/sermon-audio/filter-options/sermon-event-types',
          {
            cache: 'no-store',
          }
        );
        if (!response.ok) {
          throw new Error('Failed to load SermonAudio event types');
        }
        const payload = (await response.json()) as ApiResponse<string[]>;
        const types = Array.isArray(payload.data)
          ? payload.data.filter((item) => typeof item === 'string' && item.trim() !== '')
          : [];
        if (!cancelled) {
          setSermonEventTypes(types);
          setSermonEventTypesLoadFailed(types.length === 0);
        }
      } catch {
        if (!cancelled) {
          setSermonEventTypes(null);
          setSermonEventTypesLoadFailed(true);
        }
      }
    };

    void loadSermonEventTypes();
    return () => {
      cancelled = true;
    };
  }, [value?.targets]);

  useEffect(() => {
    if (!value?.targets.includes('sermon_audio')) {
      return;
    }

    let cancelled = false;

    const loadSermonLanguages = async () => {
      try {
        const response = await fetch('/api/platforms/sermon-audio/languages', {
          cache: 'no-store',
        });
        if (!response.ok) {
          throw new Error('Failed to load SermonAudio languages');
        }
        const payload = (await response.json()) as ApiResponse<SermonAudioLanguageOption[]>;
        const languages = Array.isArray(payload.data)
          ? payload.data.filter(
              (item) =>
                item &&
                typeof item === 'object' &&
                typeof item.code === 'string' &&
                item.code.trim() !== '' &&
                typeof item.name === 'string' &&
                item.name.trim() !== ''
            )
          : [];
        if (!cancelled) {
          setSermonLanguages(languages);
          setSermonLanguagesLoadFailed(languages.length === 0);
        }
      } catch {
        if (!cancelled) {
          setSermonLanguages(null);
          setSermonLanguagesLoadFailed(true);
        }
      }
    };

    void loadSermonLanguages();
    return () => {
      cancelled = true;
    };
  }, [value?.targets]);

  useEffect(() => {
    if (!value?.targets.includes('sermon_audio')) return;
    const defaults = mergeSermonAudioDefaultFields(value.platforms.sermon_audio);
    if (Object.keys(defaults).length === 0) return;
    onChange({
      ...value,
      platforms: {
        ...value.platforms,
        sermon_audio: {
          ...value.platforms.sermon_audio,
          ...defaults,
        },
      },
    });
  }, [
    onChange,
    value,
    value?.platforms.sermon_audio?.eventType,
    value?.platforms.sermon_audio?.languageCode,
    value?.targets,
  ]);

  useEffect(() => {
    if (!value) return;
    const needsDateDefault =
      value.targets.includes('sermon_audio') || value.targets.some(isBackupTarget);
    if (!needsDateDefault) return;
    if ((value.recordedDate ?? '').trim() !== '') return;
    const hasOverride = DRAFT_DATE_OVERRIDE_PLATFORM_ORDER.some((platform) => {
      if (!value.targets.includes(platform)) return false;
      const override = value.platforms[platform]?.dateOverride;
      return override !== undefined && override !== null && override.trim() !== '';
    });
    if (hasOverride) return;
    onChange({
      ...value,
      recordedDate: todayCalendarDateString(),
    });
  }, [onChange, value, value?.recordedDate, value?.targets, value?.platforms]);

  const selectedOverridePlatforms = useMemo(() => {
    if (!value) return [] as OverridePlatform[];
    return sortOverridePlatforms(value.targets.filter(isOverridePlatform));
  }, [value]);

  const selectedTagPlatforms = useMemo(() => {
    if (!value) return [] as TagOverridePlatform[];
    return value.targets.filter(isTagOverridePlatform);
  }, [value]);

  const selectedPrivacyPlatforms = useMemo(() => {
    if (!value) return [] as PrivacyPlatform[];
    return sortPrivacyPlatforms(value.targets.filter(isPrivacyPlatform));
  }, [value]);

  const selectedTitleTargetPlatforms = useMemo(() => {
    if (!value) return [] as TitleTargetPlatform[];
    return sortTitleTargetPlatforms(value.targets.filter(isTitleTargetPlatform));
  }, [value]);

  const selectedBackupTitlePlatforms = useMemo(
    () => selectedTitleTargetPlatforms.filter(isBackupTitlePlatform),
    [selectedTitleTargetPlatforms]
  );

  const selectedDateTargetPlatforms = useMemo(() => {
    if (!value) return [] as DraftDateOverridePlatform[];
    const letsChurchInScheduleMode =
      value.targets.includes('lets_church') &&
      (letsChurchPublishMode === 'schedule' ||
        Boolean(value.platforms.lets_church?.scheduledPublishAt?.trim()));
    return DRAFT_DATE_OVERRIDE_PLATFORM_ORDER.filter((platform) => {
      if (!value.targets.includes(platform)) return false;
      if (platform === 'lets_church' && letsChurchInScheduleMode) return false;
      return true;
    });
  }, [value, letsChurchPublishMode]);

  const selectedSpeakerPlatforms = useMemo(() => {
    if (!value) return [] as DraftSpeakerPlatform[];
    return DRAFT_SPEAKER_PLATFORM_ORDER.filter((platform) => value.targets.includes(platform));
  }, [value]);

  const selectedSeriesPlatforms = useMemo(() => {
    if (!value) return [] as DraftSeriesPlatform[];
    return DRAFT_SERIES_PLATFORM_ORDER.filter((platform) => value.targets.includes(platform));
  }, [value]);

  const usesSharedTitleGlobally = useMemo(() => {
    if (selectedTitleTargetPlatforms.length < 2) return true;
    return selectedTitleTargetPlatforms.every((platform) =>
      platformUsesSharedTitle(value?.platforms[platform])
    );
  }, [selectedTitleTargetPlatforms, value?.platforms]);

  const usesSharedDateGlobally = useMemo(() => {
    if (selectedDateTargetPlatforms.length < 2) return true;
    return selectedDateTargetPlatforms.every((platform) =>
      platformUsesSharedDate(value?.platforms[platform])
    );
  }, [selectedDateTargetPlatforms, value?.platforms]);

  const usesSharedSpeakerGlobally = useMemo(() => {
    if (selectedSpeakerPlatforms.length < 2) return true;
    return selectedSpeakerPlatforms.every((platform) =>
      platformUsesSharedSpeaker(value?.platforms[platform])
    );
  }, [selectedSpeakerPlatforms, value?.platforms]);

  const usesSharedSeriesGlobally = useMemo(() => {
    if (selectedSeriesPlatforms.length < 2) return true;
    if (!value) return true;
    return selectedSeriesPlatforms.every((platform) =>
      platformUsesSharedSeries(platform, value.platforms)
    );
  }, [selectedSeriesPlatforms, value]);

  const usesSharedDescriptionGlobally = useMemo(() => {
    if (selectedOverridePlatforms.length < 2) return true;
    return selectedOverridePlatforms.every((platform) =>
      platformUsesSharedDescription(value?.platforms[platform])
    );
  }, [selectedOverridePlatforms, value?.platforms]);

  const usesSharedTagsGlobally = useMemo(() => {
    if (selectedTagPlatforms.length < 2) return true;
    return selectedTagPlatforms.every((platform) =>
      platformUsesSharedTags(value?.platforms[platform])
    );
  }, [selectedTagPlatforms, value?.platforms]);

  const usesSharedVisibilityGlobally = useMemo(() => {
    if (selectedPrivacyPlatforms.length < 2) return true;
    return selectedPrivacyPlatforms.every((platform) =>
      platformUsesSharedVisibility(value?.platforms[platform])
    );
  }, [selectedPrivacyPlatforms, value?.platforms]);

  const showDateField = selectedDateTargetPlatforms.length > 0;
  const showDateSharedCheckbox = selectedDateTargetPlatforms.length >= 2;
  const showPerPlatformDate = showDateSharedCheckbox && !usesSharedDateGlobally;
  const dateFieldRequired = selectedDateTargetPlatforms.includes('sermon_audio');
  const showSpeakerField = selectedSpeakerPlatforms.length > 0;
  const showSpeakerSharedCheckbox = selectedSpeakerPlatforms.length >= 2;
  const showPerPlatformSpeaker = showSpeakerSharedCheckbox && !usesSharedSpeakerGlobally;
  const showSeriesField = selectedSeriesPlatforms.length > 0;
  const showSeriesSharedCheckbox = selectedSeriesPlatforms.length >= 2;
  const showPerPlatformSeries = showSeriesSharedCheckbox && !usesSharedSeriesGlobally;
  const seriesFieldLabel = selectedSeriesPlatforms.includes('youtube')
    ? 'Playlist / Series'
    : 'Series';
  const seriesFieldHelperText = buildDraftSeriesFieldHelperText(selectedSeriesPlatforms);
  const sharedSeriesDriver: 'youtube' | 'sermon_audio' | 'lets_church' | null =
    selectedSeriesPlatforms.includes('youtube')
      ? 'youtube'
      : selectedSeriesPlatforms.includes('sermon_audio')
        ? 'sermon_audio'
        : selectedSeriesPlatforms.includes('lets_church')
          ? 'lets_church'
          : null;
  const showTitleSharedCheckbox = selectedTitleTargetPlatforms.length >= 2;
  const showPerPlatformTitle = showTitleSharedCheckbox && !usesSharedTitleGlobally;
  const showPerPlatformDescription =
    selectedOverridePlatforms.length >= 2 && !usesSharedDescriptionGlobally;
  const showDescriptionField = selectedOverridePlatforms.length > 0;
  const showPerPlatformTags = selectedTagPlatforms.length >= 2 && !usesSharedTagsGlobally;
  const sermonAudioOnlySharedTagInput =
    !showPerPlatformTags &&
    selectedTagPlatforms.length === 1 &&
    selectedTagPlatforms[0] === 'sermon_audio';
  const showPrivacyField = selectedPrivacyPlatforms.length > 0;
  const showPerPlatformPrivacy =
    selectedPrivacyPlatforms.length >= 2 && !usesSharedVisibilityGlobally;

  const vimeoSupportsUnlisted = useMemo(
    () =>
      resolveVimeoSupportsUnlistedForPrivacyUi({
        vimeoTargetActive,
        metadataLoaded: vimeoMetadataLoaded,
        accountDefaults: vimeoAccountDefaults,
      }),
    [vimeoTargetActive, vimeoMetadataLoaded, vimeoAccountDefaults]
  );
  const vimeoPlanTierUnresolved =
    vimeoTargetActive && vimeoMetadataLoaded && vimeoSupportsUnlisted === null;

  const sharedVisibilityOptions = useMemo(
    () =>
      visibilityOptionsForPrivacyUi({
        scope: 'shared',
        vimeoSupportsUnlisted,
        selectedPrivacyPlatforms,
      }),
    [selectedPrivacyPlatforms, vimeoSupportsUnlisted]
  );

  const youtubeVisibilityOptions = useMemo(
    () =>
      visibilityOptionsForPrivacyUi({
        scope: 'youtube',
        vimeoSupportsUnlisted,
        selectedPrivacyPlatforms,
      }),
    [selectedPrivacyPlatforms, vimeoSupportsUnlisted]
  );

  const vimeoVisibilityOptions = useMemo(
    () =>
      visibilityOptionsForPrivacyUi({
        scope: 'vimeo',
        vimeoSupportsUnlisted,
        selectedPrivacyPlatforms,
      }),
    [selectedPrivacyPlatforms, vimeoSupportsUnlisted]
  );

  const letsChurchVisibilityOptions = useMemo(
    () =>
      visibilityOptionsForPrivacyUi({
        scope: 'lets_church',
        vimeoSupportsUnlisted,
        selectedPrivacyPlatforms,
      }),
    [selectedPrivacyPlatforms, vimeoSupportsUnlisted]
  );

  useEffect(() => {
    if (!value || vimeoSupportsUnlisted !== false) {
      return;
    }

    const privacyParams = {
      vimeoSupportsUnlisted,
      selectedPrivacyPlatforms,
    };

    let nextVisibility = value.visibility;
    let nextPlatforms = value.platforms;

    if (
      usesSharedVisibilityGlobally &&
      selectedPrivacyPlatforms.includes('vimeo') &&
      value.visibility === 'unlisted'
    ) {
      nextVisibility = clampVisibilityForPrivacyUi(value.visibility, {
        scope: 'shared',
        ...privacyParams,
      });
    }

    const vimeoVisibility = value.platforms.vimeo?.visibilityOverride ?? value.visibility;
    if (
      !usesSharedVisibilityGlobally &&
      value.targets.includes('vimeo') &&
      vimeoVisibility === 'unlisted'
    ) {
      const clamped = clampVisibilityForPrivacyUi(vimeoVisibility, {
        scope: 'vimeo',
        ...privacyParams,
      });
      if (clamped !== vimeoVisibility) {
        nextPlatforms = {
          ...value.platforms,
          vimeo: {
            ...value.platforms.vimeo,
            visibilityOverride: clamped,
          },
        };
      }
    }

    if (nextVisibility !== value.visibility || nextPlatforms !== value.platforms) {
      onChange({
        ...value,
        visibility: nextVisibility,
        platforms: nextPlatforms,
      });
    }
  }, [
    onChange,
    selectedPrivacyPlatforms,
    usesSharedVisibilityGlobally,
    value,
    vimeoSupportsUnlisted,
  ]);

  const showSermonAudioFields = value?.targets.includes('sermon_audio') ?? false;
  const showYouTubeFields = value?.targets.includes('youtube') ?? false;
  const showVimeoFields = value?.targets.includes('vimeo') ?? false;
  const showFacebookFields = value?.targets.includes('facebook') ?? false;
  const showLetsChurchFields = value?.targets.includes('lets_church') ?? false;
  const showBackupFileNameFields = value?.targets.some(isBackupTarget) ?? false;
  const backupNaming = normalizeBackupFileNameSettings(value?.backupNaming);
  const effectiveBackupDatePrefix = useMemo(() => {
    if (!value) return backupNaming.datePrefixDate ?? todayCalendarDateString();
    if (usesSharedDateGlobally || !showPerPlatformDate) {
      const shared = value.recordedDate?.trim();
      if (shared) return shared;
    } else {
      for (const platform of selectedBackupTitlePlatforms) {
        if (!isDraftDateOverridePlatform(platform)) continue;
        const override = value.platforms[platform]?.dateOverride;
        if (override !== undefined && override !== null && override.trim() !== '') {
          return override.trim();
        }
      }
      const shared = value.recordedDate?.trim();
      if (shared) return shared;
    }
    return backupNaming.datePrefixDate ?? todayCalendarDateString();
  }, [
    value,
    backupNaming.datePrefixDate,
    usesSharedDateGlobally,
    showPerPlatformDate,
    selectedBackupTitlePlatforms,
  ]);
  const showBackupDateFormatControls =
    (backupNaming.datePrefixEnabled ?? true) || (backupNaming.yearFolderEnabled ?? true);
  const backupPreviewTitle = useMemo(() => {
    if (!value || selectedBackupTitlePlatforms.length === 0) return 'Title of Video';
    if (usesSharedTitleGlobally) {
      return value.title.trim() || 'Title of Video';
    }
    const platform = selectedBackupTitlePlatforms[0];
    return (value.platforms[platform]?.titleOverride ?? value.title).trim() || 'Title of Video';
  }, [value, usesSharedTitleGlobally, selectedBackupTitlePlatforms]);
  const backupMetadataYear = effectiveBackupDatePrefix.slice(0, 4);
  const backupFileNamePreview = useMemo(() => {
    if (!value) return '';
    const previewSettings = {
      ...backupNaming,
      datePrefixDate: effectiveBackupDatePrefix,
    };
    const fileName = buildBackupFileName({
      title: backupPreviewTitle,
      contentType: videoFile?.type,
      settings: previewSettings,
      includeExtension: videoFile != null,
    });
    return buildBackupRemoteRelativePath({
      fileName,
      settings: previewSettings,
    });
  }, [value, backupNaming, backupPreviewTitle, effectiveBackupDatePrefix, videoFile]);
  const showPlatformSectionHeaders =
    [
      showYouTubeFields,
      showVimeoFields,
      showSermonAudioFields,
      showFacebookFields,
      showLetsChurchFields,
    ].filter(Boolean).length >= 2;
  const showDraftThumbnailUpload = value != null && showDraftThumbnailUploadSection(value.targets);
  const selectedThumbnailPlatforms = useMemo(() => {
    if (!value) return [] as DraftThumbnailPlatform[];
    return sortDraftThumbnailPlatforms(value.targets.filter(isDraftThumbnailPlatform));
  }, [value]);
  const usesSharedThumbnailGlobally = useMemo(() => {
    if (selectedThumbnailPlatforms.length < 2) return true;
    return selectedThumbnailPlatforms.every((platform) =>
      platformUsesSharedThumbnail(value?.platforms[platform])
    );
  }, [selectedThumbnailPlatforms, value?.platforms]);
  const showPerPlatformThumbnail =
    selectedThumbnailPlatforms.length >= 2 && !usesSharedThumbnailGlobally;
  const sharedThumbnailSelectionLabel =
    thumbnailFileNames.shared ??
    (value?.thumbnailR2Key || value?.thumbnailPreviewUrl
      ? (value.thumbnailR2Key?.split('/').pop() ?? 'Thumbnail selected')
      : 'No file selected');
  const sermonAudioFields = value?.platforms.sermon_audio;
  const youtubeFields = value?.platforms.youtube;
  const youtubeIsShort = youtubeFields?.isShort ?? false;
  const vimeoFields = value?.platforms.vimeo;
  const facebookFields = value?.platforms.facebook;
  const letsChurchFields = value?.platforms.lets_church;
  const sermonAudioEffectiveTitleText = value
    ? sermonAudioEffectiveTitle(value, showPerPlatformTitle)
    : '';
  const showSermonAudioShortTitleUnderSharedTitle =
    showSermonAudioFields &&
    !showPerPlatformTitle &&
    needsSermonAudioShortTitle(sermonAudioEffectiveTitleText);

  const clearUploadFieldError = useCallback((field: DraftUploadFieldKey) => {
    setUploadFieldErrors((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  }, []);

  const fieldBorderClass = useCallback(
    (field: DraftUploadFieldKey) =>
      cn(
        'mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground',
        uploadFieldErrors.has(field)
          ? 'border-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-red-500'
          : 'border-border'
      ),
    [uploadFieldErrors]
  );

  const updateCopyOverridePlatformFields = (
    platform: OverridePlatform,
    patch: Partial<CopyOverridePatch>
  ) => {
    if (!value) return;
    onChange({
      ...value,
      platforms: {
        ...value.platforms,
        [platform]: {
          ...value.platforms[platform],
          ...patch,
        },
      },
    });
  };

  const updateTitleOverridePlatformFields = (
    platform: TitleTargetPlatform,
    patch: Pick<CopyOverridePatch, 'titleOverride'>
  ) => {
    if (!value) return;
    onChange({
      ...value,
      platforms: {
        ...value.platforms,
        [platform]: {
          ...value.platforms[platform],
          ...patch,
        },
      },
    });
  };

  const updateDateOverridePlatformFields = (
    platform: DraftDateOverridePlatform,
    patch: { dateOverride?: string | null }
  ) => {
    if (!value) return;
    onChange({
      ...value,
      platforms: {
        ...value.platforms,
        [platform]: {
          ...value.platforms[platform],
          ...patch,
        },
      },
    });
  };

  const setUseSharedDate = (useShared: boolean) => {
    if (!value) return;

    let nextPlatforms: DraftPlatforms = { ...value.platforms };
    let nextRecordedDate = value.recordedDate ?? '';
    if (useShared) {
      for (const platform of DRAFT_DATE_OVERRIDE_PLATFORM_ORDER) {
        if (!selectedDateTargetPlatforms.includes(platform)) continue;
        const override = nextPlatforms[platform]?.dateOverride;
        if (override === undefined || override === null) continue;
        const trimmedOverride = override.trim();
        if (!trimmedOverride) continue;
        nextRecordedDate = trimmedOverride;
        break;
      }
    }
    for (const platform of selectedDateTargetPlatforms) {
      const current = nextPlatforms[platform] ?? {};
      const next = useShared
        ? { ...current, dateOverride: null as string | null }
        : { ...current, dateOverride: value.recordedDate ?? '' };
      nextPlatforms = { ...nextPlatforms, [platform]: next };
    }

    const trimmed = nextRecordedDate.trim();
    onChange({
      ...value,
      recordedDate: trimmed === '' ? undefined : trimmed,
      platforms: nextPlatforms,
    });
  };

  const setUseSharedSpeaker = (useShared: boolean) => {
    if (!value) return;

    let nextPlatforms: DraftPlatforms = { ...value.platforms };
    let nextSpeakerName = value.speakerName ?? '';
    if (useShared) {
      for (const platform of DRAFT_SPEAKER_PLATFORM_ORDER) {
        if (!selectedSpeakerPlatforms.includes(platform)) continue;
        const override = nextPlatforms[platform]?.speakerName;
        if (override === undefined || override === null) continue;
        const trimmedOverride = override.trim();
        if (!trimmedOverride) continue;
        nextSpeakerName = trimmedOverride;
        break;
      }
    }
    for (const platform of selectedSpeakerPlatforms) {
      const current = nextPlatforms[platform] ?? {};
      if (useShared) {
        // Clear override-era catalog ids so upload cannot prefer a stale platform
        // speaker over the restored shared root name (SA prefers speakerID; LC uses speakerId).
        nextPlatforms = {
          ...nextPlatforms,
          [platform]:
            platform === 'sermon_audio'
              ? { ...current, speakerName: null, speakerID: null }
              : { ...current, speakerName: null, speakerId: null },
        };
      } else {
        nextPlatforms = {
          ...nextPlatforms,
          [platform]: { ...current, speakerName: value.speakerName ?? '' },
        };
      }
    }

    const trimmed = nextSpeakerName.trim();
    setSharedLetsChurchSpeakerError(null);

    if (!(useShared && trimmed && value.targets.includes('lets_church'))) {
      onChange({
        ...value,
        speakerName: trimmed === '' ? undefined : trimmed,
        platforms: nextPlatforms,
      });
      return;
    }

    void (async () => {
      const resolved = await resolveLetsChurchSpeakerByName(trimmed);
      if (!resolved) {
        setSharedLetsChurchSpeakerError(
          "Couldn't create or match a Let's Church speaker for this name. Try again, or uncheck shared metadata."
        );
        toast.error("Couldn't create Let's Church speaker");
      } else {
        clearUploadFieldError('speakerName');
        clearUploadFieldError('lets_church.speakerId');
      }
      onChange({
        ...value,
        speakerName: trimmed,
        platforms: {
          ...nextPlatforms,
          lets_church: {
            ...nextPlatforms.lets_church,
            speakerName: null,
            // Keep `null` when rematch fails so PATCH still clears a prior override id.
            speakerId: resolved?.id ?? null,
          },
        },
      });
    })();
  };

  /**
   * Finds a Let's Church channel speaker by exact display name.
   * @param name - Speaker display name from the shared / SermonAudio picker.
   * @returns Matching LC speaker option, or `null` when none / request fails.
   */
  const findLetsChurchSpeakerByName = async (
    name: string
  ): Promise<{ id: string; name: string } | null> => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const response = await fetch('/api/platforms/lets-church/speakers', { cache: 'no-store' });
      if (!response.ok) return null;
      const payload = (await response.json()) as ApiResponse<Array<{ id: string; name: string }>>;
      const speakers = Array.isArray(payload.data) ? payload.data : [];
      const needle = trimmed.toLowerCase();
      return speakers.find((speaker) => speaker.name.trim().toLowerCase() === needle) ?? null;
    } catch {
      return null;
    }
  };

  /**
   * Creates a Let's Church channel speaker.
   * @param name - Display name to create.
   * @returns Created speaker, or `null` when the request fails.
   */
  const createLetsChurchSpeaker = async (
    name: string
  ): Promise<{ id: string; name: string } | null> => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const response = await fetch('/api/platforms/lets-church/speakers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiResponse<{
        id: string;
        name: string;
      }> & { message?: string };
      if (!response.ok || !payload.data?.id) {
        return null;
      }
      return { id: payload.data.id, name: payload.data.name || trimmed };
    } catch {
      return null;
    }
  };

  /**
   * Resolves a Let's Church speaker by name, creating one when missing.
   * @param name - Shared speaker display name.
   * @returns Existing or newly created speaker, or `null` on failure.
   */
  const resolveLetsChurchSpeakerByName = async (
    name: string
  ): Promise<{ id: string; name: string } | null> => {
    const matched = await findLetsChurchSpeakerByName(name);
    if (matched) return matched;
    return createLetsChurchSpeaker(name);
  };

  const applySharedSpeakerFromSermonAudio = async (next: {
    speakerName: string;
    speakerID?: number;
  }) => {
    if (!value) return;
    clearUploadFieldError('speakerName');
    clearUploadFieldError('sermon_audio.speakerName');
    clearUploadFieldError('lets_church.speakerId');
    setSharedLetsChurchSpeakerError(null);

    const trimmedName = next.speakerName.trim();
    let nextPlatforms: DraftPlatforms = {
      ...value.platforms,
      sermon_audio: {
        ...value.platforms.sermon_audio,
        speakerName: null,
        // `null` clears a prior catalog id on save (JSON omits `undefined`).
        speakerID: next.speakerID ?? null,
      },
    };

    if (trimmedName && value.targets.includes('lets_church')) {
      const resolved = await resolveLetsChurchSpeakerByName(trimmedName);
      if (!resolved) {
        setSharedLetsChurchSpeakerError(
          "Couldn't create or match a Let's Church speaker for this name. Try again, or uncheck shared metadata."
        );
        toast.error("Couldn't create Let's Church speaker");
      }
      nextPlatforms = {
        ...nextPlatforms,
        lets_church: {
          ...value.platforms.lets_church,
          speakerName: null,
          speakerId: resolved?.id,
        },
      };
    } else if (value.targets.includes('lets_church')) {
      nextPlatforms = {
        ...nextPlatforms,
        lets_church: {
          ...value.platforms.lets_church,
          speakerName: null,
          speakerId: undefined,
        },
      };
    }

    onChange({
      ...value,
      speakerName: trimmedName === '' ? undefined : trimmedName,
      platforms: nextPlatforms,
    });
  };

  /**
   * Finds a Let's Church channel series by exact title.
   * @param title - Series title from the shared picker.
   * @returns Matching LC series, or `null` when none / request fails.
   */
  const findLetsChurchSeriesByTitle = async (
    title: string
  ): Promise<{ id: string; title: string } | null> => {
    const trimmed = title.trim();
    if (!trimmed) return null;
    try {
      const response = await fetch('/api/platforms/lets-church/series', { cache: 'no-store' });
      if (!response.ok) return null;
      const payload = (await response.json()) as ApiResponse<Array<{ id: string; title: string }>>;
      const rows = Array.isArray(payload.data) ? payload.data : [];
      const needle = trimmed.toLowerCase();
      return rows.find((row) => row.title.trim().toLowerCase() === needle) ?? null;
    } catch {
      return null;
    }
  };

  /**
   * Creates a Let's Church channel series.
   * @param title - Display title to create.
   * @returns Created series, or `null` when the request fails.
   */
  const createLetsChurchSeries = async (
    title: string
  ): Promise<{ id: string; title: string } | null> => {
    const trimmed = title.trim();
    if (!trimmed) return null;
    try {
      const response = await fetch('/api/platforms/lets-church/series', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiResponse<{
        id: string;
        title: string;
      }> & { message?: string };
      if (!response.ok || !payload.data?.id) return null;
      return { id: payload.data.id, title: payload.data.title || trimmed };
    } catch {
      return null;
    }
  };

  /**
   * Resolves a Let's Church series by title, creating one when missing.
   * @param title - Shared series display name.
   * @returns Existing or newly created series, or `null` on failure.
   */
  const resolveLetsChurchSeriesByTitle = async (
    title: string
  ): Promise<{ id: string; title: string } | null> => {
    const matched = await findLetsChurchSeriesByTitle(title);
    if (matched) return matched;
    return createLetsChurchSeries(title);
  };

  /**
   * Best-effort SermonAudio series match by exact title (search, then recent).
   * @param title - Series title from the shared picker.
   * @returns Matching SA series option, or `null` when none / request fails.
   */
  const findSermonAudioSeriesByTitle = async (
    title: string
  ): Promise<{ seriesID: number; title: string } | null> => {
    const trimmed = title.trim();
    if (!trimmed) return null;
    const needle = trimmed.toLowerCase();
    const matchIn = (rows: Array<{ seriesID: number; title: string }>) =>
      rows.find((row) => row.title.trim().toLowerCase() === needle) ?? null;
    try {
      const searchRes = await fetch(
        `/api/platforms/sermon-audio/series/search?q=${encodeURIComponent(trimmed)}`,
        { cache: 'no-store' }
      );
      if (searchRes.ok) {
        const payload = (await searchRes.json()) as ApiResponse<
          Array<{ seriesID: number; title: string }>
        >;
        const matched = matchIn(Array.isArray(payload.data) ? payload.data : []);
        if (matched) return matched;
      }
      const recentRes = await fetch('/api/platforms/sermon-audio/series/recent', {
        cache: 'no-store',
      });
      if (!recentRes.ok) return null;
      const recentPayload = (await recentRes.json()) as ApiResponse<
        Array<{ seriesID: number; title: string }>
      >;
      return matchIn(Array.isArray(recentPayload.data) ? recentPayload.data : []);
    } catch {
      return null;
    }
  };

  const setUseSharedSeries = (useShared: boolean) => {
    if (!value) return;

    let nextPlatforms: DraftPlatforms = { ...value.platforms };
    let nextSeriesName = value.seriesName ?? '';
    if (useShared) {
      for (const platform of DRAFT_SERIES_PLATFORM_ORDER) {
        if (!selectedSeriesPlatforms.includes(platform)) continue;
        if (platform === 'youtube') {
          const title = nextPlatforms.youtube?.playlistTitles?.find(
            (t) => typeof t === 'string' && t.trim() !== ''
          );
          if (title) {
            nextSeriesName = title;
            break;
          }
        } else if (platform === 'sermon_audio') {
          const override = nextPlatforms.sermon_audio?.subtitle;
          if (override === undefined || override === null) continue;
          const trimmedOverride = override.trim();
          if (!trimmedOverride) continue;
          nextSeriesName = trimmedOverride;
          break;
        } else {
          const override = nextPlatforms.lets_church?.seriesTitle;
          if (override === undefined || override === null) continue;
          const trimmedOverride = override.trim();
          if (!trimmedOverride) continue;
          nextSeriesName = trimmedOverride;
          break;
        }
      }
    }

    for (const platform of selectedSeriesPlatforms) {
      if (platform === 'youtube') {
        nextPlatforms = {
          ...nextPlatforms,
          youtube: useShared
            ? {
                ...nextPlatforms.youtube,
                // Clear override-era playlist ids so upload creates from shared title
                // instead of preferring a stale platform-specific playlist.
                playlistTitles: null,
                playlistIds: null,
              }
            : {
                ...nextPlatforms.youtube,
                playlistTitles: value.seriesName?.trim() ? [value.seriesName.trim()] : [],
              },
        };
      } else if (platform === 'sermon_audio') {
        nextPlatforms = {
          ...nextPlatforms,
          sermon_audio: useShared
            ? { ...nextPlatforms.sermon_audio, subtitle: null, seriesID: null }
            : { ...nextPlatforms.sermon_audio, subtitle: value.seriesName ?? '' },
        };
      } else {
        nextPlatforms = {
          ...nextPlatforms,
          lets_church: useShared
            ? { ...nextPlatforms.lets_church, seriesTitle: null, seriesId: null }
            : { ...nextPlatforms.lets_church, seriesTitle: value.seriesName ?? '' },
        };
      }
    }

    const trimmed = nextSeriesName.trim();
    setSharedLetsChurchSeriesError(null);

    if (!(useShared && trimmed && value.targets.includes('lets_church'))) {
      onChange({
        ...value,
        seriesName: trimmed === '' ? undefined : trimmed,
        platforms: nextPlatforms,
      });
      return;
    }

    void (async () => {
      const resolved = await resolveLetsChurchSeriesByTitle(trimmed);
      if (!resolved) {
        setSharedLetsChurchSeriesError(
          "Couldn't create or match a Let's Church series for this name. Try again, or uncheck shared metadata."
        );
        toast.error("Couldn't create Let's Church series");
      }
      onChange({
        ...value,
        seriesName: trimmed,
        platforms: {
          ...nextPlatforms,
          lets_church: {
            ...nextPlatforms.lets_church,
            seriesTitle: null,
            // Keep `null` when rematch fails so PATCH still clears a prior override id.
            seriesId: resolved?.id ?? null,
          },
        },
      });
    })();
  };

  /**
   * Applies a shared series selection from the YouTube playlist picker.
   * @param next - Playlist id and/or title from the combobox.
   */
  const applySharedSeriesFromYouTube = async (next: {
    playlistId?: string;
    playlistTitle?: string;
  }) => {
    if (!value) return;
    setSharedLetsChurchSeriesError(null);

    const trimmedName = (next.playlistTitle ?? '').trim();
    let nextPlatforms: DraftPlatforms = {
      ...value.platforms,
      youtube: {
        ...value.platforms.youtube,
        playlistTitles: null,
        playlistIds: next.playlistId ? [next.playlistId] : null,
      },
    };

    if (trimmedName && value.targets.includes('sermon_audio')) {
      const matched = await findSermonAudioSeriesByTitle(trimmedName);
      nextPlatforms = {
        ...nextPlatforms,
        sermon_audio: {
          ...value.platforms.sermon_audio,
          subtitle: null,
          seriesID: matched?.seriesID ?? null,
        },
      };
    } else if (value.targets.includes('sermon_audio')) {
      nextPlatforms = {
        ...nextPlatforms,
        sermon_audio: {
          ...value.platforms.sermon_audio,
          subtitle: null,
          seriesID: null,
        },
      };
    }

    if (trimmedName && value.targets.includes('lets_church')) {
      const resolved = await resolveLetsChurchSeriesByTitle(trimmedName);
      if (!resolved) {
        setSharedLetsChurchSeriesError(
          "Couldn't create or match a Let's Church series for this name. Try again, or uncheck shared metadata."
        );
        toast.error("Couldn't create Let's Church series");
      }
      nextPlatforms = {
        ...nextPlatforms,
        lets_church: {
          ...value.platforms.lets_church,
          seriesTitle: null,
          seriesId: resolved?.id ?? null,
        },
      };
    } else if (value.targets.includes('lets_church')) {
      nextPlatforms = {
        ...nextPlatforms,
        lets_church: {
          ...value.platforms.lets_church,
          seriesTitle: null,
          seriesId: null,
        },
      };
    }

    onChange({
      ...value,
      seriesName: trimmedName === '' ? undefined : trimmedName,
      platforms: nextPlatforms,
    });
  };

  /**
   * Applies a shared series selection from the SermonAudio series picker.
   * @param next - Series title and optional SA series id.
   */
  const applySharedSeriesFromSermonAudio = async (next: {
    subtitle: string;
    seriesID?: number;
  }) => {
    if (!value) return;
    setSharedLetsChurchSeriesError(null);

    const trimmedName = next.subtitle.trim();
    let nextPlatforms: DraftPlatforms = {
      ...value.platforms,
      sermon_audio: {
        ...value.platforms.sermon_audio,
        subtitle: null,
        seriesID: next.seriesID ?? null,
      },
    };

    if (value.targets.includes('youtube')) {
      nextPlatforms = {
        ...nextPlatforms,
        youtube: {
          ...value.platforms.youtube,
          // Shared mode: name lives on root `seriesName`; upload creates from title when no id.
          playlistTitles: null,
          playlistIds: null,
        },
      };
    }

    if (trimmedName && value.targets.includes('lets_church')) {
      const resolved = await resolveLetsChurchSeriesByTitle(trimmedName);
      if (!resolved) {
        setSharedLetsChurchSeriesError(
          "Couldn't create or match a Let's Church series for this name. Try again, or uncheck shared metadata."
        );
        toast.error("Couldn't create Let's Church series");
      }
      nextPlatforms = {
        ...nextPlatforms,
        lets_church: {
          ...value.platforms.lets_church,
          seriesTitle: null,
          seriesId: resolved?.id ?? null,
        },
      };
    } else if (value.targets.includes('lets_church')) {
      nextPlatforms = {
        ...nextPlatforms,
        lets_church: {
          ...value.platforms.lets_church,
          seriesTitle: null,
          seriesId: null,
        },
      };
    }

    onChange({
      ...value,
      seriesName: trimmedName === '' ? undefined : trimmedName,
      platforms: nextPlatforms,
    });
  };

  const updateTagOverridePlatformFields = (
    platform: TagOverridePlatform,
    patch: Partial<TagOverridePatch>
  ) => {
    if (!value) return;
    onChange({
      ...value,
      platforms: {
        ...value.platforms,
        [platform]: {
          ...value.platforms[platform],
          ...patch,
        },
      },
    });
  };

  const updatePrivacyOverridePlatformFields = (
    platform: PrivacyPlatform,
    patch: Partial<PrivacyOverridePatch>
  ) => {
    if (!value) return;
    onChange({
      ...value,
      platforms: {
        ...value.platforms,
        [platform]: {
          ...value.platforms[platform],
          ...patch,
        },
      },
    });
  };

  const setUseSharedCopyField = (field: SharedCopyField, useShared: boolean) => {
    if (!value) return;

    if (field === 'tags') {
      let nextPlatforms: DraftPlatforms = { ...value.platforms };
      let nextTags = value.tags;
      if (useShared) {
        for (const platform of DRAFT_TAGS_OVERRIDE_PLATFORM_ORDER) {
          if (!selectedTagPlatforms.includes(platform)) continue;
          const override = nextPlatforms[platform]?.tagsOverride;
          if (override !== undefined && override !== null) {
            nextTags = [...override];
            break;
          }
        }
      }
      for (const platform of selectedTagPlatforms) {
        const current = nextPlatforms[platform] ?? {};
        const next: DraftPlatforms[TagOverridePlatform] = useShared
          ? { ...current, tagsOverride: null }
          : { ...current, tagsOverride: [...value.tags] };
        nextPlatforms = { ...nextPlatforms, [platform]: next };
      }

      onChange({ ...value, tags: nextTags, platforms: nextPlatforms });
      if (useShared) {
        setPlatformOverrideTagInput({});
      }
      return;
    }

    let nextPlatforms: DraftPlatforms = { ...value.platforms };
    if (field === 'title') {
      let nextTitle = value.title;
      if (useShared) {
        for (const platform of DRAFT_TITLE_OVERRIDE_PLATFORM_ORDER) {
          if (!selectedTitleTargetPlatforms.includes(platform)) continue;
          const override = nextPlatforms[platform]?.titleOverride;
          if (override !== undefined && override !== null) {
            nextTitle = override;
            break;
          }
        }
      }
      for (const platform of selectedTitleTargetPlatforms) {
        const current = nextPlatforms[platform] ?? {};
        const next: DraftPlatforms[TitleTargetPlatform] = useShared
          ? { ...current, titleOverride: null }
          : { ...current, titleOverride: value.title };
        nextPlatforms = { ...nextPlatforms, [platform]: next };
      }

      onChange({ ...value, title: nextTitle, platforms: nextPlatforms });
      return;
    }

    let nextDescription = value.description;
    if (useShared) {
      for (const platform of DRAFT_DESCRIPTION_OVERRIDE_PLATFORM_ORDER) {
        if (!selectedOverridePlatforms.includes(platform)) continue;
        const override = nextPlatforms[platform]?.descriptionOverride;
        if (override !== undefined && override !== null) {
          nextDescription = override;
          break;
        }
      }
    }
    for (const platform of selectedOverridePlatforms) {
      const current = nextPlatforms[platform] ?? {};
      const next: DraftPlatforms[OverridePlatform] = useShared
        ? { ...current, descriptionOverride: null }
        : { ...current, descriptionOverride: value.description };
      nextPlatforms = { ...nextPlatforms, [platform]: next };
    }

    onChange({ ...value, description: nextDescription, platforms: nextPlatforms });
  };

  const setUseSharedVisibility = (useShared: boolean) => {
    if (!value) return;

    let nextPlatforms: DraftPlatforms = { ...value.platforms };
    let nextVisibility = value.visibility;
    if (useShared) {
      for (const platform of DRAFT_VISIBILITY_OVERRIDE_PLATFORM_ORDER) {
        if (!selectedPrivacyPlatforms.includes(platform)) continue;
        const override = nextPlatforms[platform]?.visibilityOverride;
        if (override !== undefined && override !== null) {
          nextVisibility = override;
          break;
        }
      }
    }
    for (const platform of selectedPrivacyPlatforms) {
      const current = nextPlatforms[platform] ?? {};
      const next: DraftPlatforms[PrivacyPlatform] = useShared
        ? { ...current, visibilityOverride: null }
        : { ...current, visibilityOverride: value.visibility };
      nextPlatforms = { ...nextPlatforms, [platform]: next };
    }

    onChange({ ...value, visibility: nextVisibility, platforms: nextPlatforms });
  };

  const setUseSharedThumbnail = (useShared: boolean) => {
    if (!value) return;

    let nextPlatforms: DraftPlatforms = { ...value.platforms };
    let nextThumbKey = value.thumbnailR2Key;
    let nextThumbType = value.thumbnailContentType;
    let nextThumbPreview = value.thumbnailPreviewUrl;
    if (useShared) {
      for (const platform of DRAFT_THUMBNAIL_PLATFORM_ORDER) {
        if (!selectedThumbnailPlatforms.includes(platform)) continue;
        const fields = nextPlatforms[platform];
        if (!fields || !('thumbnailR2KeyOverride' in fields)) continue;
        const key = fields.thumbnailR2KeyOverride;
        if (key === undefined || key === null) continue;
        nextThumbKey = key === '' ? undefined : key;
        const type = fields.thumbnailContentTypeOverride;
        nextThumbType = type === undefined || type === null || type === '' ? undefined : type;
        nextThumbPreview = fields.thumbnailPreviewUrlOverride;
        break;
      }
    }
    for (const platform of selectedThumbnailPlatforms) {
      const current = nextPlatforms[platform] ?? {};
      let next: DraftPlatforms[DraftThumbnailPlatform];

      if (useShared) {
        next = {
          ...current,
          thumbnailR2KeyOverride: null,
          thumbnailContentTypeOverride: null,
          thumbnailPreviewUrlOverride: undefined,
        };
      } else {
        next = {
          ...current,
          thumbnailR2KeyOverride: value.thumbnailR2Key ?? '',
          thumbnailContentTypeOverride: value.thumbnailContentType ?? '',
          thumbnailPreviewUrlOverride: value.thumbnailPreviewUrl,
        };
      }

      nextPlatforms = { ...nextPlatforms, [platform]: next };
    }

    onChange({
      ...value,
      thumbnailR2Key: nextThumbKey,
      thumbnailContentType: nextThumbType,
      thumbnailPreviewUrl: nextThumbPreview,
      platforms: nextPlatforms,
    });
    if (useShared) {
      setThumbnailFileNames((prev) => {
        const next = { ...prev };
        for (const platform of selectedThumbnailPlatforms) {
          delete next[platform];
        }
        return next;
      });
    }
  };

  const commitPlatformOverrideTags = (platform: TagOverridePlatform) => {
    if (!value) return;
    const raw = platformOverrideTagInput[platform]?.trim() ?? '';
    if (raw === '') return;
    const parsed =
      platform === 'sermon_audio' ? parseSermonAudioHashtagInput(raw) : parseSharedTagInput(raw);
    if (parsed.length === 0) return;

    let accepted = parsed;
    if (platform !== 'sermon_audio') {
      const partitioned = partitionYouTubeCompatibleTags(parsed);
      accepted = partitioned.accepted;
      if (partitioned.tooShort.length > 0) {
        toast.error(formatTooShortYouTubeTagMessage(partitioned.tooShort));
      }
      if (accepted.length === 0) {
        setPlatformOverrideTagInput((prev) => ({ ...prev, [platform]: '' }));
        return;
      }
    }

    const current = value.platforms[platform]?.tagsOverride ?? value.tags;
    updateTagOverridePlatformFields(platform, { tagsOverride: mergeUniqueTags(current, accepted) });
    setPlatformOverrideTagInput((prev) => ({ ...prev, [platform]: '' }));
  };

  const handlePlatformOverrideTagInputChange = (platform: TagOverridePlatform, next: string) => {
    if (platform !== 'sermon_audio' || !/\s/.test(next)) {
      setPlatformOverrideTagInput((prev) => ({ ...prev, [platform]: next }));
      return;
    }

    const segments = next.split(/\s+/);
    const remainder = segments.pop() ?? '';
    const complete = segments.filter(Boolean);
    if (complete.length > 0 && value) {
      const current = value.platforms[platform]?.tagsOverride ?? value.tags;
      const parsed = complete.flatMap((part) => parseSermonAudioHashtagInput(part));
      updateTagOverridePlatformFields(platform, { tagsOverride: mergeUniqueTags(current, parsed) });
    }
    setPlatformOverrideTagInput((prev) => ({ ...prev, [platform]: remainder }));
  };

  const updateSermonAudioFields = useCallback(
    (patch: Partial<SermonAudioDraftFields>) => {
      if (!value) return;
      const current: Record<string, unknown> = { ...(value.platforms.sermon_audio ?? {}) };
      for (const [key, fieldValue] of Object.entries(patch)) {
        if (fieldValue === undefined) {
          delete current[key];
        } else {
          current[key] = fieldValue;
        }
      }
      onChange({
        ...value,
        platforms: {
          ...value.platforms,
          sermon_audio:
            Object.keys(current).length > 0 ? (current as SermonAudioDraftFields) : undefined,
        },
      });
    },
    [onChange, value]
  );

  useEffect(() => {
    if (!value || !showSermonAudioFields) return;
    if (needsSermonAudioShortTitle(sermonAudioEffectiveTitleText)) return;
    // Auto-clear only a leftover non-empty short title when the field is hidden.
    // Skip if already cleared (`''` / `null` / omitted) so we do not fight the input onChange.
    // Use `null` (not `undefined`) so PATCH includes an explicit clear sentinel.
    const existing = sermonAudioFields?.displayTitle;
    if (existing == null || existing.trim() === '') return;
    updateSermonAudioFields({ displayTitle: null });
  }, [
    value,
    showSermonAudioFields,
    sermonAudioFields?.displayTitle,
    sermonAudioEffectiveTitleText,
    updateSermonAudioFields,
  ]);

  const updateYouTubeFields = useCallback(
    (patch: Partial<YouTubeDraftFields>) => {
      if (!value) return;
      const current: Record<string, unknown> = { ...(value.platforms.youtube ?? {}) };
      for (const [key, fieldValue] of Object.entries(patch)) {
        if (fieldValue === undefined) {
          delete current[key];
        } else {
          current[key] = fieldValue;
        }
      }
      onChange({
        ...value,
        platforms: {
          ...value.platforms,
          youtube: Object.keys(current).length > 0 ? (current as YouTubeDraftFields) : undefined,
        },
      });
    },
    [onChange, value]
  );

  const updateBackupNaming = useCallback(
    (patch: Partial<BackupFileNameSettings>) => {
      if (!value) return;
      onChange({
        ...value,
        backupNaming: normalizeBackupFileNameSettings({
          ...normalizeBackupFileNameSettings(value.backupNaming),
          ...patch,
        }),
      });
    },
    [onChange, value]
  );

  const updateVimeoFields = useCallback(
    (patch: Partial<VimeoDraftFields>) => {
      if (!value) return;
      const current: Record<string, unknown> = { ...(value.platforms.vimeo ?? {}) };
      for (const [key, fieldValue] of Object.entries(patch)) {
        if (fieldValue === undefined) {
          delete current[key];
        } else {
          current[key] = fieldValue;
        }
      }
      onChange({
        ...value,
        platforms: {
          ...value.platforms,
          vimeo: Object.keys(current).length > 0 ? (current as VimeoDraftFields) : undefined,
        },
      });
    },
    [onChange, value]
  );

  const updateFacebookFields = useCallback(
    (patch: Partial<FacebookDraftFields>) => {
      if (!value) return;
      const current: Record<string, unknown> = { ...(value.platforms.facebook ?? {}) };
      for (const [key, fieldValue] of Object.entries(patch)) {
        if (fieldValue === undefined) {
          delete current[key];
        } else {
          current[key] = fieldValue;
        }
      }
      onChange({
        ...value,
        platforms: {
          ...value.platforms,
          facebook: Object.keys(current).length > 0 ? (current as FacebookDraftFields) : undefined,
        },
      });
    },
    [onChange, value]
  );

  const updateLetsChurchFields = useCallback(
    (patch: Partial<LetsChurchDraftFields>) => {
      if (!value) return;
      const current: Record<string, unknown> = { ...(value.platforms.lets_church ?? {}) };
      for (const [key, fieldValue] of Object.entries(patch)) {
        if (fieldValue === undefined) {
          delete current[key];
        } else {
          current[key] = fieldValue;
        }
      }
      onChange({
        ...value,
        platforms: {
          ...value.platforms,
          lets_church:
            Object.keys(current).length > 0 ? (current as LetsChurchDraftFields) : undefined,
        },
      });
    },
    [onChange, value]
  );

  const initFacebookScheduleFromStored = useCallback(() => {
    const tz = getLocalTimeZone();
    const existing = value?.platforms.facebook?.scheduledPublishTime;
    if (existing !== undefined) {
      const iso = new Date(existing * 1000).toISOString();
      const parts = utcIsoToZonedScheduleParts(iso, tz);
      if (parts) {
        setFbScheduleDate(parts.dateStr);
        setFbScheduleTime(parts.timeStr);
        setFbScheduleTimeZone(tz);
        return;
      }
    }
    setFbScheduleDate(getDefaultScheduleDate(tz));
    setFbScheduleTime(getDefaultScheduleTime(tz));
    setFbScheduleTimeZone(tz);
  }, [value?.platforms.facebook?.scheduledPublishTime]);

  const initSermonAudioScheduleFromStored = useCallback(() => {
    const tz = getLocalTimeZone();
    const existing = value?.platforms.sermon_audio?.publishTimestamp;
    if (existing !== undefined) {
      const parts = sermonAudioPublishTimestampToScheduleParts(existing, tz);
      if (parts) {
        setSaScheduleDate(parts.dateStr);
        setSaScheduleTime(parts.timeStr);
        setSaScheduleTimeZone(tz);
        return;
      }
    }
    setSaScheduleDate(getDefaultScheduleDate(tz));
    setSaScheduleTime(getDefaultScheduleTime(tz));
    setSaScheduleTimeZone(tz);
  }, [value?.platforms.sermon_audio?.publishTimestamp]);

  useEffect(() => {
    if (!value?.targets.includes('youtube')) {
      youtubeDefaultsSeededRef.current = null;
    }
  }, [value?.targets]);

  useEffect(() => {
    if (!value?.targets.includes('vimeo')) {
      vimeoDefaultsSeededRef.current = null;
    }
  }, [value?.targets]);

  useEffect(() => {
    if (!value?.targets.includes('youtube') || !youtubeAccountDefaults) {
      return;
    }

    const seedKey = `${draftId}:${JSON.stringify(youtubeAccountDefaults)}`;
    if (youtubeDefaultsSeededRef.current === seedKey) {
      return;
    }

    youtubeDefaultsSeededRef.current = seedKey;
    const patch = buildYouTubeAccountDefaultsSeedPatch(
      value.platforms.youtube,
      youtubeAccountDefaults
    );
    if (Object.keys(patch).length > 0) {
      updateYouTubeFields(patch);
    }
  }, [draftId, value, youtubeAccountDefaults, updateYouTubeFields]);

  useEffect(() => {
    if (!value?.targets.includes('vimeo') || !vimeoAccountDefaults) {
      return;
    }

    const seedKey = `${draftId}:${JSON.stringify(vimeoAccountDefaults)}`;
    if (vimeoDefaultsSeededRef.current === seedKey) {
      return;
    }

    vimeoDefaultsSeededRef.current = seedKey;
    const patch = buildVimeoAccountDefaultsSeedPatch(value.platforms.vimeo, vimeoAccountDefaults);
    if (Object.keys(patch).length > 0) {
      updateVimeoFields(patch);
    }
  }, [draftId, value, vimeoAccountDefaults, updateVimeoFields]);

  const youtubeMadeForKidsValue = youtubeFields?.madeForKids ?? youtubeAccountDefaults?.madeForKids;
  const youtubeDefaultAudioLanguageValue = resolveYouTubeOptionalFieldValue(
    youtubeFields,
    'defaultAudioLanguage',
    youtubeAccountDefaults?.defaultAudioLanguage
  );
  const youtubeLicenseValue = youtubeFields?.license ?? youtubeAccountDefaults?.license;
  const youtubeEmbeddableValue = youtubeFields?.embeddable ?? youtubeAccountDefaults?.embeddable;
  const youtubeNotifySubscribersValue = youtubeFields?.notifySubscribers !== false;
  const youtubeCategoryIdValue = youtubeFields?.categoryId ?? youtubeAccountDefaults?.categoryId;
  const youtubeLanguageOptions = useMemo(
    () => youtubeLanguages.map((language) => ({ value: language.id, label: language.name })),
    [youtubeLanguages]
  );
  const youtubeCategoryOptions = useMemo(
    () => youtubeCategories.map((category) => ({ value: category.id, label: category.title })),
    [youtubeCategories]
  );
  const sermonLanguageOptions = useMemo(
    () =>
      (sermonLanguages ?? []).map((language) => ({
        value: language.code,
        label: language.name,
      })),
    [sermonLanguages]
  );
  const vimeoContentRatingCodes =
    vimeoFields?.contentRating === null
      ? undefined
      : vimeoFields?.contentRating !== undefined
        ? vimeoFields.contentRating
        : vimeoAccountDefaults?.contentRating;
  const vimeoContentRatingParsed = useMemo(
    () => parseVimeoContentRatingTier(vimeoContentRatingCodes),
    [vimeoContentRatingCodes]
  );
  const vimeoContentRatingTier = vimeoContentRatingParsed.tier;
  const vimeoContentRatingSelectValue =
    vimeoContentRatingTier === 'all_audiences'
      ? VIMEO_CONTENT_RATING_SAFE
      : vimeoContentRatingTier === 'mature'
        ? VIMEO_CONTENT_RATING_TIER_MATURE
        : VIMEO_CONTENT_RATING_NONE;
  const vimeoPrimaryTierOptions = useMemo(
    () => buildVimeoPrimaryTierOptions(vimeoContentRatings ?? []),
    [vimeoContentRatings]
  );
  const vimeoMatureDetailOptions = useMemo(
    () => filterVimeoMatureDetailOptions(vimeoContentRatings ?? []),
    [vimeoContentRatings]
  );
  const vimeoMatureDetailSelection = vimeoContentRatingParsed.matureDetails;
  const vimeoCategoryUrisValue = vimeoFields?.categoryUris ?? [];
  const loadVimeoCategorySubcategories = useCallback(async (categoryUri: string) => {
    const slug = vimeoCategorySlugFromUri(categoryUri);
    if (!slug) {
      return;
    }

    const response = await fetch(
      `/api/platforms/vimeo/categories/${encodeURIComponent(slug)}/subcategories`
    );
    if (!response.ok) {
      return;
    }

    const payload = (await response.json()) as ApiResponse<Array<{ uri: string; name: string }>>;
    if (!Array.isArray(payload.data)) {
      return;
    }

    setVimeoCategories((current) =>
      current.map((category) =>
        category.uri === categoryUri
          ? {
              ...category,
              subcategories: payload.data ?? [],
              mayHaveSubcategories: (payload.data?.length ?? 0) > 0,
            }
          : category
      )
    );
  }, []);
  const vimeoLicenseValue =
    vimeoFields?.license !== undefined ? vimeoFields.license : vimeoAccountDefaults?.license;
  const vimeoLicenseSelectValue =
    vimeoLicenseValue === undefined || vimeoLicenseValue === null
      ? VIMEO_LICENSE_NONE
      : vimeoLicenseValue;
  const vimeoLicenseOptions = useMemo(() => {
    const options = vimeoLicenses.map((license) => ({
      value: license.code,
      label: license.name,
    }));
    if (
      typeof vimeoLicenseValue === 'string' &&
      !options.some((option) => option.value === vimeoLicenseValue)
    ) {
      options.push({ value: vimeoLicenseValue, label: vimeoLicenseValue });
    }
    return options;
  }, [vimeoLicenses, vimeoLicenseValue]);
  const youtubePublishAtValue = youtubeFields?.publishAt;
  const youtubeSchedulePastWarning =
    youtubePublishAtValue !== undefined && isPublishAtInPast(youtubePublishAtValue);
  const youtubeScheduleValidationMessage =
    youtubePublishAtValue !== undefined
      ? validateSchedulePublishAtIso(youtubePublishAtValue)
      : undefined;
  const youtubePlaylistId = youtubeFields?.playlistIds?.[0];
  const youtubePlaylistTitle = youtubeFields?.playlistTitles?.[0];

  const facebookVideoState = facebookFields?.videoState ?? 'PUBLISHED';
  const facebookScheduleValidationMessage =
    facebookVideoState === 'SCHEDULED' && facebookFields?.scheduledPublishTime !== undefined
      ? validateFacebookScheduledPublishTime(facebookFields.scheduledPublishTime)
      : undefined;

  const sermonAudioPublishTimestampValue = sermonAudioFields?.publishTimestamp;
  const sermonAudioSchedulePastWarning =
    sermonAudioPublishTimestampValue !== undefined &&
    sermonAudioPublishTimestampValue * 1000 < Date.now();
  const sermonAudioScheduleValidationMessage =
    sermonAudioPublishTimestampValue !== undefined
      ? validateSermonAudioScheduledPublishTime(sermonAudioPublishTimestampValue)
      : undefined;
  const sermonAudioShowsCrossPublish =
    sermonAudioFields?.autoPublishOnProcessed !== false ||
    sermonAudioPublishTimestampValue !== undefined;

  useEffect(() => {
    if (!value || facebookVideoState !== 'SCHEDULED') return;

    const hasCompleteScheduleInputs =
      Boolean(fbScheduleDate) && Boolean(fbScheduleTime) && Boolean(fbScheduleTimeZone);

    if (!hasCompleteScheduleInputs) {
      if (
        fbScheduleInitializedRef.current &&
        value.platforms.facebook?.scheduledPublishTime !== undefined
      ) {
        updateFacebookFields({ scheduledPublishTime: undefined });
      }
      return;
    }

    let iso: string;
    try {
      iso = zonedDateTimeToUtcIso(fbScheduleDate, fbScheduleTime, fbScheduleTimeZone);
    } catch {
      if (value.platforms.facebook?.scheduledPublishTime !== undefined) {
        updateFacebookFields({ scheduledPublishTime: undefined });
      }
      return;
    }

    const unixSec = Math.floor(new Date(iso).getTime() / 1000);
    if (value.platforms.facebook?.scheduledPublishTime === unixSec) return;
    updateFacebookFields({ scheduledPublishTime: unixSec });
  }, [
    fbScheduleDate,
    fbScheduleTime,
    fbScheduleTimeZone,
    facebookVideoState,
    updateFacebookFields,
    value,
  ]);

  useEffect(() => {
    scheduleInitializedRef.current = false;
    fbScheduleInitializedRef.current = false;
    saScheduleInitializedRef.current = false;
    setShowMoreExpanded(false);
    setAgeRestrictionsExpanded(false);
    setScheduleExpanded(false);
    setScheduleDate('');
    setScheduleTime('');
    setScheduleTimeZone('');
    setFbScheduleDate('');
    setFbScheduleTime('');
    setFbScheduleTimeZone('');
    setSaScheduleExpanded(false);
    setSaScheduleDate('');
    setSaScheduleTime('');
    setSaScheduleTimeZone('');
  }, [draftId]);

  useEffect(() => {
    if (!value?.targets.includes('facebook')) return;
    if (facebookVideoState !== 'SCHEDULED') return;
    if (fbScheduleInitializedRef.current) return;

    initFacebookScheduleFromStored();
    fbScheduleInitializedRef.current = true;
  }, [draftId, facebookVideoState, initFacebookScheduleFromStored, value?.targets]);

  useEffect(() => {
    if (!value?.targets.includes('sermon_audio')) return;
    if (sermonAudioPublishTimestampValue === undefined) return;
    if (saScheduleInitializedRef.current) return;

    initSermonAudioScheduleFromStored();
    saScheduleInitializedRef.current = true;
    setSaScheduleExpanded(true);
  }, [
    draftId,
    initSermonAudioScheduleFromStored,
    sermonAudioPublishTimestampValue,
    value?.targets,
  ]);

  useEffect(() => {
    if (!value || !saScheduleExpanded) return;

    const hasCompleteScheduleInputs =
      Boolean(saScheduleDate) && Boolean(saScheduleTime) && Boolean(saScheduleTimeZone);

    if (!hasCompleteScheduleInputs) {
      if (
        saScheduleInitializedRef.current &&
        value.platforms.sermon_audio?.publishTimestamp !== undefined
      ) {
        updateSermonAudioFields({ publishTimestamp: undefined });
      }
      return;
    }

    let iso: string;
    try {
      iso = zonedDateTimeToUtcIso(saScheduleDate, saScheduleTime, saScheduleTimeZone);
    } catch {
      if (value.platforms.sermon_audio?.publishTimestamp !== undefined) {
        updateSermonAudioFields({ publishTimestamp: undefined });
      }
      return;
    }

    const unixSec = Math.floor(new Date(iso).getTime() / 1000);
    if (value.platforms.sermon_audio?.publishTimestamp === unixSec) return;
    updateSermonAudioFields({
      publishTimestamp: unixSec,
      autoPublishOnProcessed: false,
    });
  }, [
    saScheduleDate,
    saScheduleExpanded,
    saScheduleTime,
    saScheduleTimeZone,
    updateSermonAudioFields,
    value,
  ]);

  useEffect(() => {
    if (!value || !showMoreExpanded || !scheduleExpanded) return;
    if (!scheduleDate || !scheduleTime || !scheduleTimeZone) return;

    let iso: string;
    try {
      iso = zonedDateTimeToUtcIso(scheduleDate, scheduleTime, scheduleTimeZone);
    } catch {
      return;
    }

    if (value.platforms.youtube?.publishAt === iso) return;
    updateYouTubeFields({ publishAt: iso });
  }, [
    scheduleDate,
    scheduleExpanded,
    scheduleTime,
    scheduleTimeZone,
    showMoreExpanded,
    updateYouTubeFields,
    value,
  ]);

  const handleScheduleExpandedChange = (nextExpanded: boolean) => {
    if (nextExpanded) {
      if (!scheduleInitializedRef.current) {
        const tz = getLocalTimeZone();
        const existingPublishAt = value?.platforms.youtube?.publishAt;
        if (existingPublishAt) {
          const parts = utcIsoToZonedScheduleParts(existingPublishAt, tz);
          if (parts) {
            setScheduleDate(parts.dateStr);
            setScheduleTime(parts.timeStr);
            setScheduleTimeZone(tz);
          } else {
            setScheduleDate(getDefaultScheduleDate(tz));
            setScheduleTime(getDefaultScheduleTime(tz));
            setScheduleTimeZone(tz);
          }
        } else {
          setScheduleDate(getDefaultScheduleDate(tz));
          setScheduleTime(getDefaultScheduleTime(tz));
          setScheduleTimeZone(tz);
        }
        scheduleInitializedRef.current = true;
      }
      setScheduleExpanded(true);
      return;
    }

    setScheduleExpanded(false);
    updateYouTubeFields({ publishAt: undefined });
  };

  const clearSermonAudioSchedule = () => {
    setSaScheduleExpanded(false);
    saScheduleInitializedRef.current = false;
    setSaScheduleDate('');
    setSaScheduleTime('');
    setSaScheduleTimeZone('');
    updateSermonAudioFields({
      publishTimestamp: undefined,
      autoPublishOnProcessed: undefined,
    });
  };

  const handleSermonAudioScheduleExpandedChange = (nextExpanded: boolean) => {
    if (nextExpanded) {
      if (!saScheduleInitializedRef.current) {
        initSermonAudioScheduleFromStored();
        saScheduleInitializedRef.current = true;
      }
      updateSermonAudioFields({ autoPublishOnProcessed: false });
      setSaScheduleExpanded(true);
      return;
    }

    clearSermonAudioSchedule();
  };

  const clearSchedule = () => {
    setScheduleExpanded(false);
    scheduleInitializedRef.current = false;
    setScheduleDate('');
    setScheduleTime('');
    setScheduleTimeZone('');
    updateYouTubeFields({ publishAt: undefined });
  };

  const commitTagsFromInput = useCallback(() => {
    if (!value) return;
    if (sermonAudioOnlySharedTagInput) {
      const parsed = parseSermonAudioHashtagInput(tagInput);
      if (parsed.length === 0) return;
      onChange({ ...value, tags: mergeUniqueTags(value.tags, parsed) });
      setTagInput('');
      return;
    }

    const parsed = parseSharedTagInput(tagInput);
    if (parsed.length === 0) return;
    const { accepted, tooShort } = partitionYouTubeCompatibleTags(parsed);
    if (tooShort.length > 0) {
      toast.error(formatTooShortYouTubeTagMessage(tooShort));
    }
    if (accepted.length > 0) {
      onChange({ ...value, tags: mergeUniqueTags(value.tags, accepted) });
    }
    setTagInput('');
  }, [onChange, sermonAudioOnlySharedTagInput, tagInput, value]);

  const handleSharedTagInputChange = (next: string) => {
    if (!sermonAudioOnlySharedTagInput || !/\s/.test(next)) {
      setTagInput(next);
      return;
    }

    const segments = next.split(/\s+/);
    const remainder = segments.pop() ?? '';
    const complete = segments.filter(Boolean);
    if (complete.length > 0 && value) {
      const parsed = complete.flatMap((part) => parseSermonAudioHashtagInput(part));
      onChange({ ...value, tags: mergeUniqueTags(value.tags, parsed) });
    }
    setTagInput(remainder);
  };

  const commitTagsBeforeSave = useCallback(() => {
    // Ensure tag commit is flushed before any save call reads value.tags.
    flushSync(() => {
      commitTagsFromInput();
    });
  }, [commitTagsFromInput]);

  const commitLabelsBeforeSave = useCallback(() => {
    labelInputRef.current?.commitPending();
  }, []);

  const commitMetadataInputsBeforeSave = useCallback(() => {
    commitLabelsBeforeSave();
    commitTagsBeforeSave();
  }, [commitLabelsBeforeSave, commitTagsBeforeSave]);

  const validateBeforeUpload = useCallback((): boolean => {
    if (!value) return false;
    commitMetadataInputsBeforeSave();
    const issues = validateDraftForUpload({
      title: value.title,
      description: value.description,
      tags: value.tags,
      recordedDate: value.recordedDate,
      speakerName: value.speakerName,
      visibility: value.visibility,
      targets: value.targets,
      platforms: value.platforms,
      vimeoSupportsUnlistedPrivacy: vimeoSupportsUnlisted,
    });
    if (issues.length > 0) {
      setUploadFieldErrors(new Set(issues.map((issue) => issue.field)));
      toast.error(issues[0]?.message ?? 'Fill in required fields before uploading.');
      const firstField = issues[0]?.field;
      if (firstField) {
        const focusId = uploadFieldFocusId(firstField);
        if (focusId) {
          requestAnimationFrame(() => {
            document
              .getElementById(focusId)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            document.getElementById(focusId)?.focus();
          });
        }
      }
      return false;
    }
    setUploadFieldErrors(new Set());
    return true;
  }, [commitMetadataInputsBeforeSave, value, vimeoSupportsUnlisted]);

  const displayPlatforms = useMemo(() => {
    if (!value) return [] as ConnectedAccountPlatform[];

    // Keep a stable visual order so toggling platforms does not reshuffle rows.
    // Priority:
    // 1) Connected platforms (connection list order)
    // 2) Selected-but-disconnected platforms (alphabetical)
    // 3) Used-but-not-yet-listed platforms (alphabetical)
    const connectedSet = new Set(connectedPlatforms);
    const connectedOrdered = [...connectedPlatforms].sort(comparePlatformsByPreference);

    const selectedDisconnected = value.targets
      .filter((platform) => !connectedSet.has(platform))
      .sort((a, b) => a.localeCompare(b));

    const listedSet = new Set<ConnectedAccountPlatform>([
      ...connectedOrdered,
      ...selectedDisconnected,
    ]);
    const usedRemainder = usedPlatforms
      .filter((platform) => !listedSet.has(platform))
      .sort((a, b) => a.localeCompare(b));

    return [...connectedOrdered, ...selectedDisconnected, ...usedRemainder];
  }, [connectedPlatforms, usedPlatforms, value]);

  const disconnectedSelectedPlatforms = useMemo(() => {
    if (!value) return [] as ConnectedAccountPlatform[];
    const connectedSet = new Set(connectedPlatforms);
    return value.targets.filter((platform) => !connectedSet.has(platform));
  }, [connectedPlatforms, value]);

  const isYouTubeConnected = connectedPlatforms.includes('youtube');
  const youtubeImportActive =
    draftYoutubeImport != null && isActiveYoutubeImportStatus(draftYoutubeImport.status);
  const youtubeImportStaged = draftYoutubeImport?.status === 'completed';
  const youtubeImportFailed = draftYoutubeImport?.status === 'failed';
  const youtubeImportDistributionQueued =
    draftYoutubeImport?.distributeQueued === true &&
    draftYoutubeImport.status !== 'failed' &&
    draftYoutubeImport.status !== 'cancelled';
  const youtubeImportLocksFilePicker = youtubeImportActive || youtubeImportStaged;
  const hasUploadableVideoSource = videoFile != null || youtubeImportStaged || youtubeImportActive;

  const connectionsResolvedSuccessfully = hasLoadedConnections && connectionsError === null;

  const canSave =
    !isSaving &&
    !uploading &&
    !cancelServerFailed &&
    !isCancellingUpload &&
    value !== null &&
    value.targets.length > 0 &&
    (!connectionsResolvedSuccessfully || disconnectedSelectedPlatforms.length === 0);
  /** Blocks video upload while thumbnail PUT/complete is in-flight so distribute reads thumbnailR2Key. */
  const canUploadVideo =
    canSave &&
    !thumbnailUploading &&
    !uploading &&
    !cancelServerFailed &&
    !isSaving &&
    !youtubeImportDistributionQueued &&
    hasUploadableVideoSource;
  const handleTogglePlatform = (platform: ConnectedAccountPlatform) => {
    if (!value) return;
    const isSelected = value.targets.includes(platform);
    if (isSelected && value.targets.length === 1) {
      setPlatformWarning('At least one platform must remain selected.');
      return;
    }
    setPlatformWarning(null);

    let nextPlatforms = value.platforms;
    if (!isSelected && platform === 'sermon_audio') {
      const defaults = mergeSermonAudioDefaultFields(value.platforms.sermon_audio);
      if (Object.keys(defaults).length > 0) {
        nextPlatforms = {
          ...value.platforms,
          sermon_audio: {
            ...value.platforms.sermon_audio,
            ...defaults,
          },
        };
      }
    }

    onChange({
      ...value,
      targets: isSelected
        ? value.targets.filter((p) => p !== platform)
        : [...value.targets, platform],
      platforms: nextPlatforms,
    });
  };

  const handleConnectClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const hasPendingTagInput = tagInput.trim() !== '';
    const isCreateDraftEmptyForConnect =
      mode === 'create' &&
      value !== null &&
      value.title.trim() === '' &&
      value.description.trim() === '' &&
      value.tags.length === 0 &&
      !hasPendingTagInput &&
      videoFile === null &&
      !uploading &&
      currentUploadJobId === null &&
      !cancelServerFailed &&
      !(value.thumbnailR2Key || value.thumbnailPreviewUrl);
    commitMetadataInputsBeforeSave();
    if (isCreateDraftEmptyForConnect) {
      onClose();
      router.push('/profile/connections');
      return;
    }
    const result = await onSave({ closeAfterSave: false });
    if (result.saved) {
      router.push('/profile/connections');
    }
  };

  const handleConnectAction = async () => {
    const hasPendingTagInput = tagInput.trim() !== '';
    const isCreateDraftEmptyForConnect =
      mode === 'create' &&
      value !== null &&
      value.title.trim() === '' &&
      value.description.trim() === '' &&
      value.tags.length === 0 &&
      !hasPendingTagInput &&
      videoFile === null &&
      !uploading &&
      currentUploadJobId === null &&
      !cancelServerFailed &&
      !(value.thumbnailR2Key || value.thumbnailPreviewUrl);
    commitMetadataInputsBeforeSave();
    if (isCreateDraftEmptyForConnect) {
      onClose();
      router.push('/profile/connections');
      return;
    }
    const result = await onSave({ closeAfterSave: false });
    if (result.saved) {
      router.push('/profile/connections');
    }
  };

  const handleUploadVideo = async () => {
    if (!value) {
      closeUploadModal();
      return;
    }
    if (!videoFile && !draftYoutubeImport) {
      closeUploadModal();
      return;
    }
    if (thumbnailUploading) {
      toast.error('Wait for the thumbnail upload to finish before uploading video.');
      setUploadModalPhase('confirm');
      return;
    }
    if (!validateBeforeUpload()) {
      setUploadModalPhase('confirm');
      return;
    }

    commitMetadataInputsBeforeSave();
    const saveResult = await onSave({ closeAfterSave: false });
    if (!saveResult.saved) {
      setUploadModalPhase('confirm');
      return;
    }
    const draftIdForUpload = saveResult.draftId ?? value.id;
    if (!draftIdForUpload) {
      toast.error('Please save the draft before uploading.');
      setUploadModalPhase('confirm');
      return;
    }

    if (!videoFile && draftYoutubeImport) {
      setUploading(true);
      try {
        const response = await fetch(
          `/api/youtube-import/${draftYoutubeImport.id}/queue-distribute`,
          { method: 'POST' }
        );
        const payload = (await response.json().catch(() => null)) as
          | ApiResponse<YoutubeImportJob>
          | { message?: string }
          | null;

        if (!response.ok) {
          throw new Error(
            payload && 'message' in payload && payload.message
              ? payload.message
              : 'Failed to queue YouTube import upload'
          );
        }

        const updatedJob = payload && 'data' in payload ? payload.data : null;
        if (updatedJob) {
          setDraftYoutubeImport(updatedJob);
        }

        if (updatedJob && isActiveYoutubeImportStatus(updatedJob.status)) {
          toast.success(
            'Upload queued — distribution will start when the YouTube import finishes.'
          );
          setUploadModalPhase('queued');
          return;
        }

        await loadUploadHistory(draftIdForUpload);
        setUploadComplete(true);
        setUploadModalPhase('complete');
        setShowUploadHistory(true);
        await onUploadComplete?.();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Failed to queue YouTube import upload'
        );
        setUploadModalPhase('confirm');
      } finally {
        setUploading(false);
      }
      return;
    }

    let activeUploadJobId: string | null = null;
    let uploadAbortedByUser = false;

    try {
      setCancelServerFailed(false);
      setUploading(true);
      setUploadProgress(0);

      const presignRes = await fetch('/api/uploads/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: videoFile.name,
          contentType: videoFile.type,
          fileSize: videoFile.size,
          draftId: draftIdForUpload,
        }),
      });

      if (!presignRes.ok) {
        const err = (await presignRes.json().catch(() => null)) as {
          message?: string;
          error?: string;
          details?: string;
        } | null;
        const combinedMessage = [
          err?.message ?? err?.error ?? 'Failed to get upload URL',
          err?.details,
        ]
          .filter(Boolean)
          .join(' — ');
        throw new Error(combinedMessage);
      }

      const presignData = (await presignRes.json()) as MultipartPresignResponse;
      const { uploadJobId, uploadId, partSize, parts } = presignData;

      if (
        !uploadJobId ||
        !uploadId ||
        !partSize ||
        !Array.isArray(parts) ||
        parts.length === 0 ||
        parts.some((part) => typeof part.url !== 'string' || part.url.trim() === '')
      ) {
        throw new Error('Invalid presign response: missing multipart upload data');
      }

      activeUploadJobId = uploadJobId;
      setCurrentUploadJobId(uploadJobId);
      uploadSessionRef.current = { uploadJobId, uploadId };
      uploadCancelledRef.current = false;

      const sortedParts = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const completedParts: CompletedMultipartPart[] = [];
      let completedBytes = 0;

      for (const part of sortedParts) {
        if (uploadCancelledRef.current) {
          throw new Error('UPLOAD_ABORTED');
        }

        const { start, end } = getPartByteRange(part.partNumber, partSize, videoFile.size);
        const partBlob = videoFile.slice(start, end);
        const partByteLength = end - start;

        const eTag = await uploadPartWithRetry({
          url: part.url,
          blob: partBlob,
          contentType: videoFile.type,
          onProgress: (loaded) => {
            setUploadProgress(Math.round(((completedBytes + loaded) / videoFile.size) * 100));
          },
          isCancelled: () => uploadCancelledRef.current,
          setXhr: (xhr) => {
            xhrRef.current = xhr;
          },
        });

        if (uploadCancelledRef.current) {
          throw new Error('UPLOAD_ABORTED');
        }

        if (!eTag) {
          await cancelMultipartUploadJob(uploadJobId, uploadId);
          throw new Error(
            'Upload failed after multiple retries on one part. Please try again from the beginning.'
          );
        }

        completedParts.push({ partNumber: part.partNumber, eTag });
        completedBytes += partByteLength;
        setUploadProgress(Math.round((completedBytes / videoFile.size) * 100));
      }

      const completeRes = await fetch(`/api/uploads/${uploadJobId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId, parts: completedParts }),
      });
      if (!completeRes.ok) {
        const err = (await completeRes.json().catch(() => null)) as {
          message?: string;
          error?: string;
        } | null;
        throw new Error(err?.message ?? err?.error ?? 'Failed to confirm upload');
      }

      uploadSessionRef.current = null;
      activeUploadJobId = null;
      setCurrentUploadJobId(null);
      setVideoFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setUploadProgress(0);
      setUploadComplete(true);
      setUploadModalPhase('complete');
      await loadUploadHistory(draftIdForUpload);
      await onUploadComplete?.();
      setShowUploadHistory(true);
      announceInModal('Video uploaded successfully');
    } catch (error) {
      setUploadProgress(0);
      if (error instanceof Error && error.message === 'UPLOAD_ABORTED') {
        uploadAbortedByUser = true;
        // Keep currentUploadJobId and uploading=true until handleCancelUpload completes
        // server-side cancel (or cancelServerFailed); do not clear in finally.
        return;
      }
      if (activeUploadJobId) {
        const session = uploadSessionRef.current;
        if (session) {
          void cancelMultipartUploadJob(session.uploadJobId, session.uploadId);
        } else {
          void fetch(`/api/uploads/${activeUploadJobId}/cancel`, { method: 'POST' }).catch(() => {
            // Best-effort: mark cancelled when no multipart upload id is available.
          });
        }
      }
      uploadSessionRef.current = null;
      setCurrentUploadJobId(null);
      setUploadModalPhase(null);
      toast.error(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      xhrRef.current = null;
      if (!uploadAbortedByUser) {
        setUploading(false);
      }
    }
  };

  const handleYouTubeImportComplete = async () => {
    const draftIdForImport = youtubeImportDraftId ?? draftId;
    if (!draftIdForImport) return;
    await loadDraftYoutubeImport(draftIdForImport);
  };

  const handleDiscardDraftYoutubeImport = useCallback(async () => {
    const draftIdForDiscard = draftId ?? value?.id;
    if (!draftIdForDiscard) return;

    try {
      const response = await fetch(`/api/drafts/${draftIdForDiscard}/youtube-import/discard`, {
        method: 'POST',
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(payload?.message ?? 'Failed to clear YouTube import');
      }
      setDraftYoutubeImport(null);
      toast.success('YouTube import cleared');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to clear YouTube import');
      throw error;
    }
  }, [draftId, value?.id]);

  const handleOpenYouTubeImport = async () => {
    if (!value) return;
    if (uploadComplete || uploading || youtubeImportActive || youtubeImportStaged) return;

    commitMetadataInputsBeforeSave();
    const saveResult = await onSave({ closeAfterSave: false });
    if (!saveResult.saved) {
      toast.error(saveResult.message ?? 'Please save the draft before importing.');
      return;
    }
    const draftIdForImport = saveResult.draftId ?? value.id;
    if (!draftIdForImport) {
      toast.error('Please save the draft before importing.');
      return;
    }
    setYoutubeImportDraftId(draftIdForImport);
    setShowYouTubeImportModal(true);
  };

  const handleRetryDraftYoutubeImport = useCallback(async () => {
    const failedJob = draftYoutubeImport;
    const draftIdForReload = draftId ?? value?.id;
    if (!failedJob || failedJob.status !== 'failed' || !draftIdForReload) return;

    setIsYoutubeImportConfirmBusy(true);
    try {
      const newJobId = await retryYoutubeImportJob(failedJob);
      // Show the restarted job right away so polling starts even if the reload below fails.
      setDraftYoutubeImport({
        ...failedJob,
        id: newJobId,
        status: 'pending',
        progressPercent: 0,
        errorMessage: null,
        // A restarted job begins unqueued and unstaged, whatever the failed one had reached.
        distributeQueued: false,
        r2Key: null,
        uploadJobId: null,
      });
      await loadDraftYoutubeImport(draftIdForReload);
      toast.success('YouTube import restarted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to retry YouTube import');
    } finally {
      setIsYoutubeImportConfirmBusy(false);
    }
  }, [draftId, draftYoutubeImport, loadDraftYoutubeImport, value?.id]);

  const handleClearYoutubeImportConfirm = useCallback(async () => {
    setIsYoutubeImportConfirmBusy(true);
    try {
      await handleDiscardDraftYoutubeImport();
      setShowClearYoutubeImportConfirm(false);
    } finally {
      setIsYoutubeImportConfirmBusy(false);
    }
  }, [handleDiscardDraftYoutubeImport]);

  const handleCancelActiveYoutubeImportConfirm = useCallback(async () => {
    const importJobId = draftYoutubeImport?.id;
    const draftIdForReload = draftId ?? value?.id;
    if (!importJobId || !draftIdForReload) return;

    setIsYoutubeImportConfirmBusy(true);
    try {
      const response = await fetch(`/api/youtube-import/${importJobId}/cancel`, {
        method: 'POST',
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(payload?.message ?? 'Failed to cancel YouTube import');
      }
      setShowCancelYoutubeImportConfirm(false);
      setDraftYoutubeImport(null);
      await loadDraftYoutubeImport(draftIdForReload);
      toast.success('YouTube import cancelled');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to cancel YouTube import');
      throw error;
    } finally {
      setIsYoutubeImportConfirmBusy(false);
    }
  }, [draftId, draftYoutubeImport?.id, loadDraftYoutubeImport, value?.id]);

  const handleCancelUpload = async () => {
    if (!currentUploadJobId) return;
    if (!uploading && !cancelServerFailed) return; // retry path only when stuck or in-flight

    setIsCancellingUpload(true);
    uploadCancelledRef.current = true;
    try {
      if (xhrRef.current) {
        xhrRef.current.abort();
      }
      const session = uploadSessionRef.current;
      const cancelRes = await fetch(`/api/uploads/${currentUploadJobId}/cancel`, {
        method: 'POST',
        headers: session ? { 'Content-Type': 'application/json' } : undefined,
        body: session ? JSON.stringify({ uploadId: session.uploadId }) : undefined,
      });
      if (!cancelRes.ok) {
        const errBody = (await cancelRes.json().catch(() => null)) as {
          message?: string;
          error?: string;
        } | null;
        const details = errBody?.message ?? errBody?.error ?? `(${cancelRes.status})`;
        toast.error(`Failed to cancel upload. ${details}`);
        setUploading(false);
        setCancelServerFailed(true);
        return;
      }

      setCancelServerFailed(false);
      uploadSessionRef.current = null;
      clearPendingVideoSelection({ skipServerCancel: true });
      setUploadModalPhase(null);
      const draftId = value?.id;
      if (draftId) {
        await loadUploadHistory(draftId);
        setShowUploadHistory(true);
      }
      announceInModal('Upload cancelled');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Failed to cancel upload. ${error.message}`
          : 'Failed to cancel upload'
      );
      setUploading(false);
      setCancelServerFailed(true);
    } finally {
      setIsCancellingUpload(false);
    }
  };

  const handleThumbnailFile = async (file: File, scope: ThumbnailUploadScope) => {
    if (!value || !draftId) return;
    const requestDraftId = draftId;
    const platform = scope === 'shared' ? undefined : scope;
    const ac = new AbortController();
    // Starting a new thumbnail upload must cancel both prior fetches and any in-flight PUT XHR.
    abortThumbnailUploadFlow();
    thumbnailRequestAbortRef.current = ac;
    const isCancelled = () => ac.signal.aborted || latestDraftIdRef.current !== requestDraftId;
    const canUpdateThumbnailUi = () => isMountedRef.current && !isCancelled();
    const scopeInput = thumbnailInputRefs.current[scope];

    const rejectThumbnailSelection = (message: string) => {
      toast.error(message);
      thumbnailRequestAbortRef.current = null;
      if (scopeInput) scopeInput.value = '';
      setThumbnailFileNames((prev) => {
        if (!(scope in prev)) return prev;
        const next = { ...prev };
        delete next[scope];
        return next;
      });
    };

    if (file.size > MAX_DRAFT_THUMBNAIL_BYTES) {
      rejectThumbnailSelection(draftThumbnailMaxSizeExceededMessage());
      return;
    }
    if (!isAllowedDraftThumbnailContentType(file.type)) {
      rejectThumbnailSelection(DRAFT_THUMBNAIL_DISALLOWED_TYPE_MESSAGE);
      return;
    }
    setThumbnailFileNames((prev) => ({ ...prev, [scope]: file.name }));
    setThumbnailUploadScope(scope);
    setThumbnailUploadProgress(0);
    try {
      const presignRes = await fetch(`/api/drafts/${draftId}/thumbnail/presign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contentType: file.type, fileSize: file.size }),
        signal: ac.signal,
      });
      if (isCancelled()) return;
      if (!presignRes.ok) {
        const err = (await presignRes.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message ?? 'Failed to start thumbnail upload');
      }
      const { uploadUrl, pendingKey } = (await presignRes.json()) as {
        uploadUrl: string;
        pendingKey: string;
      };
      if (typeof uploadUrl !== 'string' || uploadUrl.trim() === '') {
        throw new Error('Invalid presign response: missing upload URL');
      }
      if (typeof pendingKey !== 'string' || pendingKey.trim() === '') {
        throw new Error('Invalid presign response: missing pending key');
      }

      const putThumbnailToStorage = async () => {
        try {
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            thumbnailXhrRef.current = xhr;
            let settled = false;
            const finish = (callback: () => void) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timeoutId);
              callback();
            };
            const timeoutId = window.setTimeout(() => {
              // Settle with the timeout error before abort() so a synchronous abort
              // event cannot win and surface THUMBNAIL_UPLOAD_ABORTED instead.
              finish(() => reject(new Error('Thumbnail upload timed out')));
              xhr.abort();
            }, 60_000);
            xhr.open('PUT', uploadUrl);
            xhr.setRequestHeader('Content-Type', file.type);
            xhr.upload.addEventListener('loadstart', () => {
              if (canUpdateThumbnailUi()) {
                setThumbnailUploadProgress((prev) => (prev === 0 ? 1 : prev));
              }
            });
            xhr.upload.addEventListener('progress', (event) => {
              if (event.lengthComputable && event.total > 0) {
                const pct = Math.round((event.loaded / event.total) * 100);
                if (canUpdateThumbnailUi()) {
                  setThumbnailUploadProgress(pct);
                }
              } else if (event.loaded > 0 && canUpdateThumbnailUi()) {
                setThumbnailUploadProgress((prev) => (prev === 0 ? 1 : prev));
              }
            });
            xhr.addEventListener('load', () => {
              thumbnailXhrRef.current = null;
              if (xhr.status >= 200 && xhr.status < 300) {
                finish(() => {
                  if (canUpdateThumbnailUi()) setThumbnailUploadProgress(100);
                  resolve();
                });
              } else {
                finish(() =>
                  reject(new Error(`Failed to upload thumbnail to storage (${xhr.status})`))
                );
              }
            });
            xhr.addEventListener('error', () => {
              thumbnailXhrRef.current = null;
              finish(() => reject(new Error('Failed to upload thumbnail to storage')));
            });
            xhr.addEventListener('abort', () => {
              thumbnailXhrRef.current = null;
              finish(() => reject(new Error('THUMBNAIL_UPLOAD_ABORTED')));
            });
            xhr.send(file);
          });
        } catch (putError) {
          if (isCancelled()) throw putError;
          if (
            putError instanceof Error &&
            (putError.message === 'THUMBNAIL_UPLOAD_ABORTED' || putError.name === 'AbortError')
          ) {
            throw putError;
          }
          // XHR can hang without progress in some browser/CORS edge cases; retry once with fetch.
          if (putError instanceof Error && putError.message === 'Thumbnail upload timed out') {
            const fallbackRes = await fetch(uploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': file.type },
              body: file,
              signal: ac.signal,
            });
            if (!fallbackRes.ok) {
              throw new Error(`Failed to upload thumbnail to storage (${fallbackRes.status})`);
            }
            if (canUpdateThumbnailUi()) {
              setThumbnailUploadProgress(100);
            }
            return;
          }
          throw putError;
        }
      };

      await putThumbnailToStorage();

      const completeRes = await fetch(`/api/drafts/${draftId}/thumbnail/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pendingKey,
          ...(platform ? { platform } : {}),
        }),
        signal: ac.signal,
      });
      if (isCancelled()) return;
      if (!completeRes.ok) {
        const err = (await completeRes.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message ?? 'Failed to finalize thumbnail');
      }
      const payload = (await completeRes.json()) as ApiResponse<
        Draft & {
          thumbnailPreviewUrl?: string;
          thumbnailPlatform?: DraftThumbnailPlatform;
          thumbnailPreviewUrlOverride?: string;
          platforms: DraftPlatforms;
        }
      >;
      const d = payload.data;
      if (!d) {
        throw new Error('Invalid response');
      }
      if (isCancelled()) return;
      const latest = latestValueRef.current ?? value;
      if (!latest) return;
      if (platform) {
        const platformFields = d.platforms[platform];
        onChange({
          ...latest,
          platforms: {
            ...latest.platforms,
            [platform]: {
              ...latest.platforms[platform],
              thumbnailR2KeyOverride: platformFields?.thumbnailR2KeyOverride,
              thumbnailContentTypeOverride: platformFields?.thumbnailContentTypeOverride,
              thumbnailPreviewUrlOverride:
                d.thumbnailPreviewUrlOverride ?? platformFields?.thumbnailPreviewUrlOverride,
            },
          },
        });
      } else {
        onChange({
          ...latest,
          thumbnailR2Key: d.thumbnailR2Key,
          thumbnailContentType: d.thumbnailContentType,
          thumbnailPreviewUrl: d.thumbnailPreviewUrl,
        });
      }
      if (isCancelled()) return;
      announceThumbnail('Thumbnail uploaded');
    } catch (e) {
      const isAbort =
        ac.signal.aborted ||
        ((e instanceof DOMException || e instanceof Error) && e.name === 'AbortError');
      if (isAbort || isCancelled()) {
        return;
      }
      if (e instanceof Error && e.message === 'THUMBNAIL_UPLOAD_ABORTED') {
        return;
      }
      toast.error(e instanceof Error ? e.message : 'Thumbnail upload failed');
    } finally {
      // Capture whether a newer upload has taken over before modifying refs.
      const supersededByNewUpload =
        thumbnailRequestAbortRef.current !== ac && thumbnailRequestAbortRef.current !== null;
      if (thumbnailRequestAbortRef.current === ac) {
        thumbnailRequestAbortRef.current = null;
      }
      thumbnailXhrRef.current = null;
      // Reset UI unless a newer upload is already in progress (which owns the uploading state).
      // Intentionally does NOT check ac.signal.aborted: an externally-aborted request that is
      // still the latest for this mounted draft (e.g. onOpenChange abort that was blocked by
      // tryCloseModal) must still clear the uploading indicator to avoid a stuck "Uploading…" state.
      if (!supersededByNewUpload) {
        resetThumbnailUploadUi();
      }
    }
  };

  const handleRemoveThumbnail = async (scope: ThumbnailUploadScope) => {
    if (!value || !draftId) return;
    const platform = scope === 'shared' ? undefined : scope;
    setThumbnailUploadScope(scope);
    try {
      const url =
        platform === undefined
          ? `/api/drafts/${draftId}/thumbnail`
          : `/api/drafts/${draftId}/thumbnail?platform=${platform}`;
      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message ?? 'Failed to remove thumbnail');
      }
      const latest = latestValueRef.current ?? value;
      if (!latest) return;
      if (platform) {
        onChange({
          ...latest,
          platforms: {
            ...latest.platforms,
            [platform]: {
              ...latest.platforms[platform],
              thumbnailR2KeyOverride: '',
              thumbnailContentTypeOverride: '',
              thumbnailPreviewUrlOverride: undefined,
            },
          },
        });
        setThumbnailFileNames((prev) => {
          const next = { ...prev };
          delete next[platform];
          return next;
        });
      } else {
        onChange({
          ...latest,
          thumbnailR2Key: undefined,
          thumbnailContentType: undefined,
          thumbnailPreviewUrl: undefined,
        });
        setThumbnailFileNames((prev) => {
          const next = { ...prev };
          delete next.shared;
          return next;
        });
      }
      announceThumbnail('Thumbnail removed');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to remove thumbnail');
    } finally {
      resetThumbnailUploadUi();
    }
  };

  const clearPendingVideoSelection = async (options?: { skipServerCancel?: boolean }) => {
    const jobId = currentUploadJobId;
    const session = uploadSessionRef.current;

    uploadCancelledRef.current = true;
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }

    if (jobId && !options?.skipServerCancel) {
      try {
        const cancelRes = await fetch(`/api/uploads/${jobId}/cancel`, {
          method: 'POST',
          headers: session ? { 'Content-Type': 'application/json' } : undefined,
          body: session ? JSON.stringify({ uploadId: session.uploadId }) : undefined,
        });
        if (!cancelRes.ok) {
          const errBody = (await cancelRes.json().catch(() => null)) as {
            message?: string;
            error?: string;
          } | null;
          const details = errBody?.message ?? errBody?.error ?? `(${cancelRes.status})`;
          toast.error(`Failed to cancel upload. ${details}`);
          setUploading(false);
          setCancelServerFailed(true);
          return false;
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Failed to cancel upload. ${error.message}`
            : 'Failed to cancel upload'
        );
        setUploading(false);
        setCancelServerFailed(true);
        return false;
      }
    }

    uploadSessionRef.current = null;
    setVideoFile(null);
    setUploadProgress(0);
    setUploadComplete(false);
    setCurrentUploadJobId(null);
    setUploading(false);
    setCancelServerFailed(false);
    setIsCancellingUpload(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    return true;
  };

  const resolveClearPendingConfirm = (confirmed: boolean) => {
    if (!clearPendingConfirmResolverRef.current) {
      return;
    }
    clearPendingConfirmResolverRef.current(confirmed);
    clearPendingConfirmResolverRef.current = null;
    if (!confirmed) {
      setUploadModalPhase('uploading');
    }
  };

  const requestClearPendingConfirm = (intent: ClearPendingConfirmIntent): Promise<boolean> =>
    new Promise((resolve) => {
      clearPendingConfirmResolverRef.current = resolve;
      clearPendingConfirmIntentRef.current = intent;
      setUploadModalPhase('clearPendingConfirm');
    });

  const tryCloseModal = async (): Promise<boolean> => {
    const cleared = await clearPendingVideoSelection();
    if (cleared) {
      onClose();
      return true;
    }
    if (currentUploadJobId && cancelServerFailed) {
      const confirmed = await requestClearPendingConfirm('closeDraft');
      if (confirmed) {
        await clearPendingVideoSelection({ skipServerCancel: true });
        closeUploadModal();
        onClose();
        return true;
      }
      return false;
    }
    return false;
  };

  const openFullUploadHistory = () => {
    if (thumbnailUploading || uploading) {
      return;
    }
    abortThumbnailUploadFlow();
    void (async () => {
      if (await tryCloseModal()) {
        router.push('/dashboard/uploads/history');
      }
    })();
  };

  const closeUploadModal = () => {
    setUploadModalPhase(null);
    setShowUploadProgressModalHistory(false);
  };

  const handleCloseUploadProgressModal = async () => {
    closeUploadModal();
    if (uploadComplete) {
      await tryCloseModal();
    }
  };

  const handleCloseUploadQueuedModal = async () => {
    closeUploadModal();
    await tryCloseModal();
  };

  const openUploadConfirmModal = () => {
    setShowUploadProgressModalHistory(false);
    setUploadModalPhase('confirm');
  };

  const confirmUploadVideo = () => {
    setUploadModalPhase('uploading');
    void handleUploadVideo();
  };

  const handleDeleteDraft = async () => {
    if (!value || !onDelete) return;
    setIsDeleting(true);
    try {
      const deleted = await onDelete(value.id);
      if (deleted) {
        setShowDeleteConfirm(false);
        await clearPendingVideoSelection({ skipServerCancel: true });
        onClose();
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleUploadHistoryItem = (uploadJobId: string) => {
    setExpandedUploadHistoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(uploadJobId)) {
        next.delete(uploadJobId);
      } else {
        next.add(uploadJobId);
      }
      return next;
    });
  };

  const mergePlatformFieldsIntoMetadataCard = !showPlatformSectionHeaders;

  const youtubePlatformFieldsSection = (
    <>
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setAgeRestrictionsExpanded((prev) => !prev)}
          className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
          aria-expanded={ageRestrictionsExpanded}
        >
          {ageRestrictionsExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
          Age restrictions
        </button>
        {ageRestrictionsExpanded ? (
          <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-3">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">Made for kids</legend>
              <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="draft-youtube-made-for-kids"
                  className="mt-1"
                  checked={youtubeMadeForKidsValue === true}
                  onChange={() => updateYouTubeFields({ madeForKids: true })}
                />
                <span>Yes, it&apos;s made for kids.</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                <input
                  type="radio"
                  name="draft-youtube-made-for-kids"
                  className="mt-1"
                  checked={youtubeMadeForKidsValue === false}
                  onChange={() => updateYouTubeFields({ madeForKids: false })}
                />
                <span>No, it&apos;s not made for kids.</span>
              </label>
            </fieldset>
          </div>
        ) : null}
      </div>
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowMoreExpanded((prev) => !prev)}
          className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
          aria-expanded={showMoreExpanded}
        >
          {showMoreExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
          Show more
        </button>
        {showMoreExpanded ? (
          <div className="space-y-6 rounded-lg border border-border bg-muted/20 p-3">
            <div className="space-y-3">
              <p className="text-sm font-medium text-foreground">Video language</p>
              <SearchableSelect
                id="draft-youtube-video-language"
                value={youtubeDefaultAudioLanguageValue}
                placeholder="Select video language"
                options={youtubeLanguageOptions}
                onValueChange={(next) =>
                  updateYouTubeFields({
                    defaultAudioLanguage: next ?? null,
                  })
                }
                className={fieldBorderClass('youtube.defaultAudioLanguage')}
              />
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium text-foreground">License</p>
              <Select
                value={youtubeLicenseValue}
                onValueChange={(next) =>
                  updateYouTubeFields({
                    license: next as YouTubeDraftFields['license'],
                  })
                }
              >
                <SelectTrigger
                  id="draft-youtube-license"
                  className={cn(
                    fieldBorderClass('youtube.license'),
                    'flex h-10 items-center justify-between text-left'
                  )}
                >
                  <SelectValue placeholder="Select license" />
                </SelectTrigger>
                <SelectContent>
                  {YOUTUBE_LICENSE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={youtubeEmbeddableValue ?? false}
                  onChange={(event) => updateYouTubeFields({ embeddable: event.target.checked })}
                />
                <span>Allow embedding</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={youtubeNotifySubscribersValue}
                  onChange={(event) =>
                    updateYouTubeFields({ notifySubscribers: event.target.checked })
                  }
                />
                <span>Publish to subscriptions feed and notify subscribers</span>
              </label>
            </div>

            <div>
              <label
                htmlFor="draft-youtube-category"
                className="text-sm font-medium text-foreground"
              >
                Category
              </label>
              <SearchableSelect
                id="draft-youtube-category"
                value={youtubeCategoryIdValue}
                placeholder="Select category"
                options={youtubeCategoryOptions}
                onValueChange={(next) => updateYouTubeFields({ categoryId: next ?? undefined })}
                className={fieldBorderClass('youtube.categoryId')}
              />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => handleScheduleExpandedChange(!scheduleExpanded)}
                className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
                aria-expanded={scheduleExpanded}
              >
                {scheduleExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
                Schedule
              </button>
              {scheduleExpanded ? (
                <div className="space-y-3 rounded-lg border border-border bg-background p-3">
                  <div>
                    <p className="text-sm font-medium text-foreground">Schedule</p>
                    <p className="text-xs text-muted-foreground">Schedule as public</p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                    <ScheduleDateTimeFields
                      platform="youtube"
                      dateId="draft-youtube-schedule-date"
                      timeId="draft-youtube-schedule-time"
                      dateStr={scheduleDate}
                      timeStr={scheduleTime}
                      dateClassName={fieldBorderClass('youtube.publishAt')}
                      timeClassName={fieldBorderClass('youtube.publishAt')}
                      onDateChange={(nextDate) => {
                        setScheduleDate(nextDate);
                        if (!nextDate) {
                          updateYouTubeFields({ publishAt: undefined });
                        }
                      }}
                      onTimeChange={setScheduleTime}
                    />
                    <div className="min-w-0">
                      <label
                        htmlFor="draft-youtube-schedule-timezone"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Timezone
                      </label>
                      <YouTubeTimezoneSelect
                        id="draft-youtube-schedule-timezone"
                        value={scheduleTimeZone}
                        options={supportedTimeZones}
                        onValueChange={(next) => setScheduleTimeZone(next)}
                        className={cn(
                          fieldBorderClass('youtube.publishAt'),
                          'mt-1 w-full rounded-md border bg-background px-3'
                        )}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={clearSchedule}
                      className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      Clear schedule
                    </button>
                    {youtubeScheduleValidationMessage ? (
                      <p className="text-sm text-red-600 dark:text-red-400">
                        {youtubeScheduleValidationMessage}
                      </p>
                    ) : youtubeSchedulePastWarning ? (
                      <p className="text-sm text-amber-600 dark:text-amber-400">
                        Scheduled time is in the past. The video may publish immediately.
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Must be at least 10 minutes and at most {getScheduleMaxLeadLabel('youtube')}{' '}
                        from now.
                      </p>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </>
  );

  const vimeoPlatformFieldsSection = (
    <>
      <div>
        <label htmlFor="draft-vimeo-content-rating" className="text-sm font-medium text-foreground">
          Content rating
        </label>
        <Select
          value={vimeoContentRatingSelectValue}
          onValueChange={(next) => {
            if (next === VIMEO_CONTENT_RATING_NONE) {
              updateVimeoFields({ contentRating: null });
              return;
            }
            if (next === VIMEO_CONTENT_RATING_SAFE) {
              updateVimeoFields({
                contentRating: buildVimeoContentRatingPayload('all_audiences', []),
              });
              return;
            }
            if (next === VIMEO_CONTENT_RATING_TIER_MATURE) {
              updateVimeoFields({
                contentRating:
                  vimeoMatureDetailSelection.length > 0 ? vimeoMatureDetailSelection : [],
              });
            }
          }}
        >
          <SelectTrigger
            id="draft-vimeo-content-rating"
            className={cn(
              fieldBorderClass('vimeo.contentRating'),
              'mt-1 flex h-10 items-center justify-between text-left'
            )}
          >
            <SelectValue placeholder="Not selected" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={VIMEO_CONTENT_RATING_NONE}>Not selected</SelectItem>
            {vimeoPrimaryTierOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {vimeoMetadataLoadError && vimeoPrimaryTierOptions.length === 0 ? (
          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
            {vimeoMetadataLoadError}
          </p>
        ) : null}
      </div>

      {vimeoContentRatingTier === 'mature' ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">Mature content types</legend>
          {vimeoMatureDetailOptions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Connect Vimeo to load mature content rating options.
            </p>
          ) : (
            vimeoMatureDetailOptions.map((option) => {
              const checked = vimeoMatureDetailSelection.includes(option.code);
              return (
                <label
                  key={option.code}
                  className="flex cursor-pointer items-start gap-2 text-sm text-foreground"
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={checked}
                    onChange={(event) => {
                      const next = event.target.checked
                        ? [...vimeoMatureDetailSelection, option.code]
                        : vimeoMatureDetailSelection.filter((code) => code !== option.code);
                      updateVimeoFields({
                        contentRating: next.length > 0 ? next : [],
                      });
                    }}
                  />
                  <span>{option.name}</span>
                </label>
              );
            })
          )}
        </fieldset>
      ) : null}

      <div>
        <label htmlFor="draft-vimeo-category" className="text-sm font-medium text-foreground">
          Category
        </label>
        <VimeoCategoryPicker
          id="draft-vimeo-category"
          value={vimeoCategoryUrisValue}
          categories={vimeoCategories}
          onChange={(next) => updateVimeoFields({ categoryUris: next })}
          onLoadSubcategories={loadVimeoCategorySubcategories}
          className={fieldBorderClass('vimeo.categoryUris')}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Vimeo accepts up to six categories and subcategories combined. Choosing a subcategory also
          counts its parent category toward that limit.
        </p>
        {vimeoMetadataLoadError && vimeoCategories.length === 0 ? (
          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
            {vimeoMetadataLoadError}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="draft-vimeo-license" className="text-sm font-medium text-foreground">
          License
        </label>
        <Select
          value={vimeoLicenseSelectValue}
          onValueChange={(next) => {
            updateVimeoFields({
              license: next === VIMEO_LICENSE_NONE ? null : (next as VimeoVideoLicense),
            });
          }}
        >
          <SelectTrigger
            id="draft-vimeo-license"
            className={cn(
              fieldBorderClass('vimeo.license'),
              'mt-1 flex h-10 items-center justify-between text-left'
            )}
          >
            <SelectValue placeholder={VIMEO_LICENSE_NONE_LABEL} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={VIMEO_LICENSE_NONE}>{VIMEO_LICENSE_NONE_LABEL}</SelectItem>
            {vimeoLicenseOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {vimeoMetadataLoadError && vimeoLicenseOptions.length === 0 ? (
          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
            {vimeoMetadataLoadError}
          </p>
        ) : null}
      </div>
    </>
  );

  const facebookPlatformFieldsSection = (
    <>
      <div>
        <label htmlFor="draft-facebook-video-state" className="text-sm font-medium text-foreground">
          Publish state
        </label>
        <Select
          value={facebookVideoState}
          onValueChange={(next) => {
            const state = next as FacebookDraftFields['videoState'];
            if (state === 'SCHEDULED') {
              if (!fbScheduleInitializedRef.current) {
                initFacebookScheduleFromStored();
                fbScheduleInitializedRef.current = true;
              }
              updateFacebookFields({ videoState: 'SCHEDULED' });
            } else {
              fbScheduleInitializedRef.current = false;
              updateFacebookFields({
                videoState: 'PUBLISHED',
                scheduledPublishTime: undefined,
              });
              setFbScheduleDate('');
              setFbScheduleTime('');
              setFbScheduleTimeZone('');
            }
          }}
        >
          <SelectTrigger
            id="draft-facebook-video-state"
            className={cn(fieldBorderClass('facebook.videoState'), 'mt-1 flex h-10 items-center')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="PUBLISHED">Publish immediately</SelectItem>
            <SelectItem value="SCHEDULED">Schedule</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {facebookVideoState === 'SCHEDULED' ? (
        <div className="space-y-3 rounded-lg border border-border bg-background p-3">
          <p className="text-sm font-medium text-foreground">Scheduled publish time</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
            <ScheduleDateTimeFields
              platform="facebook"
              dateId="draft-facebook-schedule-date"
              timeId="draft-facebook-schedule-time"
              dateStr={fbScheduleDate}
              timeStr={fbScheduleTime}
              dateClassName={fieldBorderClass('facebook.scheduledPublishTime')}
              timeClassName={fieldBorderClass('facebook.scheduledPublishTime')}
              onDateChange={setFbScheduleDate}
              onTimeChange={setFbScheduleTime}
            />
            <div className="min-w-0">
              <label
                htmlFor="draft-facebook-schedule-timezone"
                className="text-xs font-medium text-muted-foreground"
              >
                Timezone
              </label>
              <YouTubeTimezoneSelect
                id="draft-facebook-schedule-timezone"
                value={fbScheduleTimeZone}
                options={supportedTimeZones}
                onValueChange={(next) => setFbScheduleTimeZone(next)}
                className={cn(
                  fieldBorderClass('facebook.scheduledPublishTime'),
                  'mt-1 w-full rounded-md border bg-background px-3'
                )}
              />
            </div>
          </div>
          {facebookScheduleValidationMessage ? (
            <p className="text-sm text-red-600 dark:text-red-400">
              {facebookScheduleValidationMessage}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Must be at least 10 minutes and at most {getScheduleMaxLeadLabel('facebook')} from
              now.
            </p>
          )}
        </div>
      ) : null}
    </>
  );

  const sermonAudioPlatformFieldsSection = (
    <>
      <div>
        <label
          htmlFor="draft-sermon-audio-event-type"
          className="text-sm font-medium text-foreground"
        >
          Event Category
          <RequiredFieldMarker />
        </label>
        {sermonEventTypesLoadFailed || sermonEventTypes === null ? (
          <input
            id="draft-sermon-audio-event-type"
            value={sermonAudioFields?.eventType ?? ''}
            required
            onChange={(event) => {
              clearUploadFieldError('sermon_audio.eventType');
              updateSermonAudioFields({ eventType: event.target.value });
            }}
            aria-invalid={uploadFieldErrors.has('sermon_audio.eventType')}
            className={fieldBorderClass('sermon_audio.eventType')}
          />
        ) : (
          <Select
            value={
              sermonAudioFields?.eventType && sermonAudioFields.eventType !== ''
                ? sermonAudioFields.eventType
                : undefined
            }
            onValueChange={(next) => {
              clearUploadFieldError('sermon_audio.eventType');
              updateSermonAudioFields({ eventType: next });
            }}
          >
            <SelectTrigger
              id="draft-sermon-audio-event-type"
              aria-required
              aria-invalid={uploadFieldErrors.has('sermon_audio.eventType')}
              className={cn(
                fieldBorderClass('sermon_audio.eventType'),
                'flex h-10 items-center justify-between text-left'
              )}
            >
              <SelectValue placeholder="Select an event category" />
            </SelectTrigger>
            <SelectContent>
              {sermonEventTypes.map((eventType) => (
                <SelectItem key={eventType} value={eventType}>
                  {eventType}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <div>
        <label
          htmlFor="draft-sermon-audio-language"
          className="text-sm font-medium text-foreground"
        >
          Language
          <RequiredFieldMarker />
        </label>
        <p className="mt-1 text-xs text-muted-foreground">
          Specify the correct language in which the sermon was preached to help people find it in
          their native language.
        </p>
        {sermonLanguages === null && !sermonLanguagesLoadFailed ? (
          <div
            id="draft-sermon-audio-language"
            className={cn(
              fieldBorderClass('sermon_audio.languageCode'),
              'mt-2 flex h-10 items-center gap-2 px-3 text-sm text-muted-foreground'
            )}
            aria-busy="true"
            aria-live="polite"
          >
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading languages…
          </div>
        ) : sermonLanguagesLoadFailed ? (
          <input
            id="draft-sermon-audio-language"
            value={sermonAudioFields?.languageCode ?? ''}
            required
            onChange={(event) => {
              clearUploadFieldError('sermon_audio.languageCode');
              updateSermonAudioFields({ languageCode: event.target.value });
            }}
            aria-invalid={uploadFieldErrors.has('sermon_audio.languageCode')}
            className={cn(fieldBorderClass('sermon_audio.languageCode'), 'mt-2')}
          />
        ) : (
          <SearchableSelect
            id="draft-sermon-audio-language"
            value={sermonAudioFields?.languageCode}
            placeholder="Select sermon language"
            options={sermonLanguageOptions}
            allowClear={false}
            invalid={uploadFieldErrors.has('sermon_audio.languageCode')}
            onValueChange={(next) => {
              clearUploadFieldError('sermon_audio.languageCode');
              if (!next) return;
              updateSermonAudioFields({ languageCode: next });
            }}
            className={cn(fieldBorderClass('sermon_audio.languageCode'), 'mt-2')}
          />
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          Sermon language cannot be changed once media is uploaded.
        </p>
      </div>
      <div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label
            htmlFor="draft-sermon-audio-bible-text"
            className="text-sm font-medium text-foreground"
          >
            Bible References
          </label>
          <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {parseBibleReferences(sermonAudioFields?.bibleText ?? '').length}/
            {SERMON_AUDIO_MAX_BIBLE_REFERENCES}
          </span>
        </div>
        <SermonAudioBibleReferencesField
          id="draft-sermon-audio-bible-text"
          bibleText={sermonAudioFields?.bibleText ?? ''}
          onBibleTextChange={(next) => updateSermonAudioFields({ bibleText: next })}
          invalid={uploadFieldErrors.has('sermon_audio.bibleText')}
          className={fieldBorderClass('sermon_audio.bibleText')}
        />
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm text-foreground">Auto-publish when processed</span>
        <label
          htmlFor="draft-sermon-audio-auto-publish"
          className="relative inline-flex cursor-pointer items-center"
        >
          <input
            id="draft-sermon-audio-auto-publish"
            type="checkbox"
            role="switch"
            aria-label="Auto-publish when processed"
            checked={
              sermonAudioFields?.autoPublishOnProcessed !== false &&
              sermonAudioPublishTimestampValue === undefined
            }
            disabled={sermonAudioPublishTimestampValue !== undefined}
            onChange={(event) => {
              if (event.target.checked) {
                clearSermonAudioSchedule();
              }
              updateSermonAudioFields({
                autoPublishOnProcessed: event.target.checked,
              });
            }}
            className="peer sr-only"
          />
          <span className="h-6 w-11 rounded-full bg-muted transition-colors peer-checked:bg-primary peer-disabled:opacity-50" />
          <span className="pointer-events-none absolute left-0.5 h-5 w-5 rounded-full bg-background shadow-sm transition-transform peer-checked:translate-x-5" />
        </label>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => handleSermonAudioScheduleExpandedChange(!saScheduleExpanded)}
          className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
          aria-expanded={saScheduleExpanded}
        >
          {saScheduleExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
          Schedule for publication
        </button>
        {saScheduleExpanded ? (
          <div className="space-y-3 rounded-lg border border-border bg-background p-3">
            <p className="text-sm font-medium text-foreground">Scheduled publish time</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
              <ScheduleDateTimeFields
                platform="sermon_audio"
                dateId="draft-sermon-audio-schedule-date"
                timeId="draft-sermon-audio-schedule-time"
                dateStr={saScheduleDate}
                timeStr={saScheduleTime}
                dateClassName={fieldBorderClass('sermon_audio.publishTimestamp')}
                timeClassName={fieldBorderClass('sermon_audio.publishTimestamp')}
                onDateChange={setSaScheduleDate}
                onTimeChange={setSaScheduleTime}
              />
              <div className="min-w-0">
                <label
                  htmlFor="draft-sermon-audio-schedule-timezone"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Timezone
                </label>
                <YouTubeTimezoneSelect
                  id="draft-sermon-audio-schedule-timezone"
                  value={saScheduleTimeZone}
                  options={supportedTimeZones}
                  onValueChange={(next) => setSaScheduleTimeZone(next)}
                  className={cn(
                    fieldBorderClass('sermon_audio.publishTimestamp'),
                    'mt-1 w-full rounded-md border bg-background px-3'
                  )}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={clearSermonAudioSchedule}
                className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Clear schedule
              </button>
              {sermonAudioScheduleValidationMessage ? (
                <p className="text-sm text-red-600 dark:text-red-400">
                  {sermonAudioScheduleValidationMessage}
                </p>
              ) : sermonAudioSchedulePastWarning ? (
                <p className="text-sm text-amber-600 dark:text-amber-400">
                  Scheduled time is in the past. The sermon will publish immediately after
                  processing.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  You can schedule up to {getScheduleMaxLeadLabel('sermon_audio')} ahead. Times in
                  the past publish immediately.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>
      {sermonAudioShowsCrossPublish ? (
        <SermonAudioCrossPublishFields
          crossPublish={sermonAudioFields?.crossPublish}
          defaultVideoTitle={sermonAudioFields?.displayTitle?.trim() || value?.title?.trim() || ''}
          defaultVideoDescription={value?.description?.trim() || ''}
          onChange={(next) => updateSermonAudioFields({ crossPublish: next })}
        />
      ) : null}
    </>
  );

  const letsChurchPlatformFieldsSection = (
    <>
      <div>
        <label htmlFor="draft-lets-church-license" className="text-sm font-medium text-foreground">
          License
        </label>
        <Select
          value={letsChurchFields?.license ?? 'STANDARD'}
          onValueChange={(next) =>
            updateLetsChurchFields({ license: next as LetsChurchDraftFields['license'] })
          }
        >
          <SelectTrigger
            id="draft-lets-church-license"
            className={cn(
              fieldBorderClass('lets_church.license'),
              'mt-1 flex h-10 items-center justify-between text-left'
            )}
          >
            <SelectValue placeholder="Select license" />
          </SelectTrigger>
          <SelectContent>
            {LETS_CHURCH_LICENSES.map((license) => (
              <SelectItem key={license} value={license}>
                {LETS_CHURCH_LICENSE_LABELS[license]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground" id="draft-lets-church-publish-label">
          Publish
        </p>
        <div
          role="group"
          aria-labelledby="draft-lets-church-publish-label"
          className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5"
        >
          <button
            type="button"
            aria-pressed={letsChurchPublishMode === 'now'}
            onClick={() => {
              setLetsChurchPublishMode('now');
              updateLetsChurchFields({
                scheduledPublishAt: undefined,
                publishedAt: undefined,
              });
            }}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              letsChurchPublishMode === 'now'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Now
          </button>
          <button
            type="button"
            aria-pressed={letsChurchPublishMode === 'schedule'}
            onClick={() => {
              setLetsChurchPublishMode('schedule');
              const nextSchedule =
                letsChurchFields?.scheduledPublishAt ??
                datetimeLocalValueToIso(defaultLetsChurchScheduleLocalValue());
              updateLetsChurchFields({
                publishedAt: undefined,
                dateOverride: null,
                scheduledPublishAt: nextSchedule,
              });
            }}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              letsChurchPublishMode === 'schedule'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Schedule
          </button>
        </div>
        {letsChurchPublishMode === 'now' ? (
          <p className="text-xs text-muted-foreground">
            Published date uses the shared date above the title
            {showPerPlatformDate ? " (or the Let's Church date when set per platform)" : ''}.
          </p>
        ) : (
          <div>
            <label
              htmlFor="draft-lets-church-scheduled-publish-at"
              className="text-sm font-medium text-foreground"
            >
              Goes live at
              <RequiredFieldMarker />
            </label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Stays private until then, and its published date is set to this time. Times are in
              your local time ({localTimeZoneDisplayName()}).
            </p>
            <input
              id="draft-lets-church-scheduled-publish-at"
              type="datetime-local"
              required
              value={isoToDatetimeLocalValue(letsChurchFields?.scheduledPublishAt)}
              onChange={(event) =>
                updateLetsChurchFields({
                  scheduledPublishAt: datetimeLocalValueToIso(event.target.value),
                })
              }
              className={cn(fieldBorderClass('lets_church.scheduledPublishAt'), 'mt-1')}
            />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          id="draft-lets-church-comments-enabled"
          type="checkbox"
          checked={letsChurchFields?.commentsEnabled ?? true}
          onChange={(event) => updateLetsChurchFields({ commentsEnabled: event.target.checked })}
          className="h-4 w-4 rounded border-border"
        />
        <label
          htmlFor="draft-lets-church-comments-enabled"
          className="text-sm font-medium text-foreground"
        >
          Comments enabled
        </label>
      </div>
      <div className="flex items-center gap-2">
        <input
          id="draft-lets-church-downloads-enabled"
          type="checkbox"
          checked={letsChurchFields?.downloadsEnabled ?? true}
          onChange={(event) => updateLetsChurchFields({ downloadsEnabled: event.target.checked })}
          className="h-4 w-4 rounded border-border"
        />
        <label
          htmlFor="draft-lets-church-downloads-enabled"
          className="text-sm font-medium text-foreground"
        >
          Downloads enabled
        </label>
      </div>
    </>
  );

  const renderUploadHistorySection = (
    panelIdPrefix: string,
    historyExpanded: boolean,
    onToggleHistoryExpanded: () => void,
    elevatedJobActionConfirm = false
  ) => {
    const uploadHistoryListPanelId = `${panelIdPrefix}-section`;
    const uploadHistorySectionExpanded = !isLoadingUploadHistory && historyExpanded;

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (!isLoadingUploadHistory) {
                onToggleHistoryExpanded();
              }
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-foreground"
            aria-expanded={uploadHistorySectionExpanded}
            aria-controls={uploadHistoryListPanelId}
          >
            {isLoadingUploadHistory ? (
              <ChevronRight className="h-4 w-4 opacity-50" />
            ) : historyExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
            Upload history
            {isLoadingUploadHistory ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : (
              <span>({uploadHistory.length})</span>
            )}
          </button>
          <button
            type="button"
            onClick={openFullUploadHistory}
            disabled={thumbnailUploading || uploading}
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            Open full history
          </button>
        </div>
        {uploadHistorySectionExpanded ? (
          <div id={uploadHistoryListPanelId} className="space-y-2">
            {uploadHistory.length > 0
              ? uploadHistory.map((item) => {
                  const uploadHistoryExpanded = expandedUploadHistoryIds.has(item.uploadJobId);
                  const uploadHistoryPanelId = `${panelIdPrefix}-${item.uploadJobId}`;
                  const uploadHistoryAriaExpanded: 'true' | 'false' = uploadHistoryExpanded
                    ? 'true'
                    : 'false';
                  return (
                    <div
                      key={item.uploadJobId}
                      className="rounded-md border border-border bg-background p-3"
                    >
                      <button
                        type="button"
                        onClick={() => toggleUploadHistoryItem(item.uploadJobId)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                        aria-expanded={uploadHistoryAriaExpanded}
                        aria-controls={uploadHistoryPanelId}
                      >
                        <div>
                          <p className="text-xs text-muted-foreground">
                            Upload: {new Date(item.createdAt).toLocaleString()}
                          </p>
                          <p className="mt-1 text-xs text-foreground">Job status: {item.status}</p>
                        </div>
                        {uploadHistoryExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                      </button>
                      <div
                        id={uploadHistoryPanelId}
                        hidden={!uploadHistoryExpanded}
                        className="mt-2 space-y-2"
                      >
                        <UploadHistoryJobDiscard
                          job={item}
                          onChanged={() => (draftId ? loadUploadHistory(draftId) : undefined)}
                          disabled={retryingUploadKey !== null}
                          elevatedConfirmDialog={elevatedJobActionConfirm}
                        />
                        {item.platforms.map((platform) => {
                          const retryKey = `${item.uploadJobId}:${platform.platform}`;
                          const needsReupload = platformUploadNeedsSourceReupload({
                            platform: platform.platform,
                            status: platform.status,
                            r2FileAvailable: item.r2FileAvailable,
                            platformVideoId: platform.platformVideoId,
                            errorMessage: platform.errorMessage,
                          });
                          return (
                            <div
                              key={retryKey}
                              className="rounded-md border border-border bg-muted/30 p-2"
                            >
                              <p className="text-xs text-foreground">
                                <span className="font-medium">
                                  {platformLabel(platform.platform)}
                                </span>
                                : {platform.status} ({new Date(platform.updatedAt).toLocaleString()}
                                )
                              </p>
                              {platform.errorMessage ? (
                                <UploadErrorMessage
                                  message={platform.errorMessage}
                                  className="mt-1"
                                />
                              ) : null}
                              {needsReupload ? (
                                <p className="mt-1 text-xs font-medium text-amber-600">
                                  Video file expired — please re-upload
                                </p>
                              ) : null}
                              <UploadHistoryPlatformActions
                                job={item}
                                platform={platform}
                                onRetry={() =>
                                  retryPlatformUpload(item.uploadJobId, platform.platform)
                                }
                                retryBusy={retryingUploadKey === retryKey}
                                disabled={retryingUploadKey !== null}
                              />
                              <UploadHistoryLetsChurchAttributionRetry
                                platform={platform.platform}
                                status={platform.status}
                                errorMessage={platform.errorMessage}
                                onRetry={() => retrySpeakerAttribution(item.uploadJobId)}
                                retryBusy={
                                  retryingUploadKey ===
                                  `${item.uploadJobId}:lets_church:speaker-attribution`
                                }
                                disabled={retryingUploadKey !== null}
                              />
                              <UploadHistorySermonAudioPublishRetry
                                platform={platform.platform}
                                status={platform.status}
                                platformVideoId={platform.platformVideoId}
                                errorMessage={platform.errorMessage}
                                onRetry={() => retrySermonAudioPublish(item.uploadJobId)}
                                retryBusy={
                                  retryingUploadKey === `${item.uploadJobId}:sermon_audio:publish`
                                }
                                disabled={retryingUploadKey !== null}
                              />
                              {platform.status === 'failed' &&
                              !(item.status === 'failed') &&
                              !needsReupload ? (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {platform.retryReason}
                                </p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <Dialog
      open={value !== null}
      modal={!disableInteractionLock}
      onOpenChange={(open) => {
        if (!open) {
          if (thumbnailUploading || uploading) {
            return;
          }
          abortThumbnailUploadFlow();
          void tryCloseModal();
        }
      }}
    >
      <DialogContent
        showOverlay={!disableInteractionLock}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col p-0 sm:max-w-2xl"
        onInteractOutside={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
      >
        <div
          ref={modalAnnouncerRef}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-relevant="additions"
          className="sr-only"
        />
        {modalStatusMsg && (
          <div
            aria-hidden="true"
            className="mx-6 mt-4 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200"
          >
            <CircleCheck className="h-4 w-4 shrink-0" />
            {modalStatusMsg}
          </div>
        )}
        <DialogHeader className="px-6 pt-6">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle>{mode === 'edit' ? 'Edit draft' : 'Draft details'}</DialogTitle>
          </div>
          <DialogDescription>
            {mode === 'edit'
              ? 'Update metadata, platform targets, and upload settings for this draft.'
              : 'Configure your draft metadata.'}
          </DialogDescription>
        </DialogHeader>

        {value ? (
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-2">
            {isLoadingPlatforms && displayPlatforms.length === 0 ? (
              <p className="text-xs text-muted-foreground">Loading connected platforms...</p>
            ) : null}
            <DraftModalCard>
              <DraftLabelInput
                ref={labelInputRef}
                labels={value.labels ?? []}
                labelLibrary={labelLibrary}
                onLabelLibraryChange={onLabelLibraryChange}
                onChange={(labels) => onChange({ ...value, labels })}
              />
            </DraftModalCard>
            <DraftModalCard data-tour="draft-platforms">
              <DraftPlatformToggles
                availablePlatforms={displayPlatforms}
                selectedPlatforms={value.targets}
                connectedPlatforms={connectedPlatforms}
                connectionsResolved={connectionsResolvedSuccessfully}
                onToggle={handleTogglePlatform}
                onConnectClick={() => {
                  void handleConnectAction();
                }}
                youtubeIsShort={youtubeIsShort}
                onYouTubeShortsToggle={(checked) =>
                  updateYouTubeFields({ isShort: checked || undefined })
                }
              />
              {connectedPlatforms.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Don&apos;t see a specific platform?{' '}
                  <Link
                    href="/profile/connections"
                    className="underline underline-offset-2"
                    onClick={handleConnectClick}
                  >
                    Find it here and connect it.
                  </Link>
                </p>
              ) : null}
              {platformWarning ? <p className="text-xs text-red-600">{platformWarning}</p> : null}
              {connectionsError ? (
                <p className="text-xs text-foreground">
                  Could not verify platform connections. Reopen the modal or check your session.
                </p>
              ) : null}
              {connectionsResolvedSuccessfully && connectedPlatforms.length === 0 ? (
                <p className="text-xs text-red-600">
                  No connected platforms found.{' '}
                  <Link href="/profile/connections" className="underline underline-offset-2">
                    Go to Connections
                  </Link>
                  .
                </p>
              ) : null}
              {connectedPlatforms.length > 0 && disconnectedSelectedPlatforms.length > 0 ? (
                <p className="text-xs text-foreground">
                  One or more selected targets are no longer connected. Reconnect them to include
                  them again.{' '}
                  <Link href="/profile/connections" className="underline underline-offset-2">
                    Open Connections
                  </Link>
                  .
                </p>
              ) : null}
            </DraftModalCard>
            {showBackupFileNameFields ? (
              <DraftModalCard>
                <div className="space-y-4">
                  <div>
                    <p className="text-sm font-medium text-foreground">Backup</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Applies to Google Drive, SFTP, and SMB backups. Configure filename segments,
                      optional file metadata, and the remote folder layout under your configured
                      backup root. Invalid filename characters are removed automatically.
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={backupNaming.yearFolderEnabled ?? true}
                          onChange={(event) => {
                            const enabled = event.target.checked;
                            if (!value) return;
                            const nextNaming = normalizeBackupFileNameSettings({
                              ...backupNaming,
                              yearFolderEnabled: enabled,
                            });
                            onChange({
                              ...value,
                              ...(enabled && !(value.recordedDate ?? '').trim()
                                ? { recordedDate: todayCalendarDateString() }
                                : {}),
                              backupNaming: nextNaming,
                            });
                          }}
                        />
                        Store in year folder
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={backupNaming.datePrefixEnabled ?? true}
                          onChange={(event) => {
                            const enabled = event.target.checked;
                            if (!value) return;
                            const nextNaming = normalizeBackupFileNameSettings({
                              ...backupNaming,
                              datePrefixEnabled: enabled,
                            });
                            onChange({
                              ...value,
                              ...(enabled && !(value.recordedDate ?? '').trim()
                                ? { recordedDate: todayCalendarDateString() }
                                : {}),
                              backupNaming: nextNaming,
                            });
                          }}
                        />
                        Include date prefix
                      </label>
                    </div>
                    {showBackupDateFormatControls && backupNaming.datePrefixEnabled !== false ? (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <p className="w-full text-xs text-muted-foreground">
                          Date comes from the shared date above the title
                          {showPerPlatformDate
                            ? ' (or the per-destination date when set separately)'
                            : ''}
                          .
                        </p>
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="backup-date-format"
                            className="text-xs text-muted-foreground"
                          >
                            Date format
                          </label>
                          <Select
                            value={backupNaming.dateFormat ?? 'YYYYMMDD'}
                            onValueChange={(next) =>
                              updateBackupNaming({ dateFormat: next as BackupDateFormat })
                            }
                          >
                            <SelectTrigger id="backup-date-format" className="h-8 w-[9.5rem]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {BACKUP_DATE_FORMAT_OPTIONS.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <label className="inline-flex items-center gap-2 text-sm text-foreground">
                          <input
                            type="checkbox"
                            checked={backupNaming.dateSuffixEnabled === true}
                            onChange={(event) => {
                              const enabled = event.target.checked;
                              updateBackupNaming({
                                dateSuffixEnabled: enabled,
                                ...(enabled && !backupNaming.dateSuffix
                                  ? { dateSuffix: 'AM' }
                                  : {}),
                              });
                            }}
                          />
                          Include date suffix
                        </label>
                        {backupNaming.dateSuffixEnabled ? (
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor="backup-date-suffix"
                              className="text-xs text-muted-foreground"
                            >
                              Date suffix
                            </label>
                            <Select
                              value={backupNaming.dateSuffix ?? 'AM'}
                              onValueChange={(next) =>
                                updateBackupNaming({ dateSuffix: next as BackupDateSuffix })
                              }
                            >
                              <SelectTrigger id="backup-date-suffix" className="h-8 w-[6.5rem]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {BACKUP_DATE_SUFFIX_OPTIONS.map((option) => (
                                  <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={backupNaming.seriesEnabled === true}
                          onChange={(event) =>
                            updateBackupNaming({ seriesEnabled: event.target.checked })
                          }
                        />
                        Include series
                      </label>
                      {backupNaming.seriesEnabled ? (
                        <input
                          id="backup-series"
                          value={backupNaming.series ?? ''}
                          maxLength={MAX_BACKUP_SERIES_LENGTH}
                          placeholder="Series name"
                          onChange={(event) => updateBackupNaming({ series: event.target.value })}
                          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                        />
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={backupNaming.suffixEnabled === true}
                          onChange={(event) =>
                            updateBackupNaming({ suffixEnabled: event.target.checked })
                          }
                        />
                        Include suffix
                      </label>
                      {backupNaming.suffixEnabled ? (
                        <input
                          id="backup-suffix"
                          value={backupNaming.suffix ?? ''}
                          maxLength={MAX_BACKUP_SUFFIX_LENGTH}
                          placeholder="Suffix label"
                          onChange={(event) => updateBackupNaming({ suffix: event.target.value })}
                          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                        />
                      ) : null}
                    </div>
                    <div className="space-y-3 border-t border-border pt-3">
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={backupNaming.metadataEnabled === true}
                          onChange={(event) =>
                            updateBackupNaming({ metadataEnabled: event.target.checked })
                          }
                        />
                        Add file metadata
                      </label>
                      {backupNaming.metadataEnabled ? (
                        <div className="space-y-3">
                          <p className="text-xs text-muted-foreground">
                            Injects MP4/MOV metadata atoms during upload (no re-encode). Title comes
                            from the backup title (
                            <span className="font-mono text-foreground">{backupPreviewTitle}</span>
                            ). Year comes from the selected date (
                            <span className="font-mono text-foreground">{backupMetadataYear}</span>
                            ).
                          </p>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                              <label
                                htmlFor="backup-metadata-album-artist"
                                className="text-xs text-muted-foreground"
                              >
                                Album Artist
                              </label>
                              <input
                                id="backup-metadata-album-artist"
                                value={backupNaming.albumArtist ?? ''}
                                maxLength={MAX_BACKUP_METADATA_FIELD_LENGTH}
                                placeholder="Album artist"
                                onChange={(event) =>
                                  updateBackupNaming({ albumArtist: event.target.value })
                                }
                                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                              />
                            </div>
                            <div className="space-y-1">
                              <label
                                htmlFor="backup-metadata-album"
                                className="text-xs text-muted-foreground"
                              >
                                Album
                              </label>
                              <input
                                id="backup-metadata-album"
                                value={backupNaming.album ?? ''}
                                maxLength={MAX_BACKUP_METADATA_FIELD_LENGTH}
                                placeholder="Album"
                                onChange={(event) =>
                                  updateBackupNaming({ album: event.target.value })
                                }
                                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-2">
                              <label
                                htmlFor="backup-metadata-genre"
                                className="text-xs text-muted-foreground"
                              >
                                Genre
                              </label>
                              <input
                                id="backup-metadata-genre"
                                value={backupNaming.genre ?? ''}
                                maxLength={MAX_BACKUP_METADATA_FIELD_LENGTH}
                                placeholder="Genre"
                                onChange={(event) =>
                                  updateBackupNaming({ genre: event.target.value })
                                }
                                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                              />
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Preview:{' '}
                      <span className="font-mono text-foreground">{backupFileNamePreview}</span>
                    </p>
                  </div>
                </div>
              </DraftModalCard>
            ) : null}
            <DraftModalCard>
              {showDateField ? (
                <div className="mb-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label
                      htmlFor="edit-recorded-date"
                      className="text-sm font-medium text-foreground"
                    >
                      Date
                      {dateFieldRequired ? <RequiredFieldMarker /> : null}
                    </label>
                    {showDateSharedCheckbox ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedDateGlobally}
                        onChange={setUseSharedDate}
                        hint="When checked, all selected targets share one date. Uncheck to set a date per platform."
                      />
                    ) : null}
                  </div>
                  {showPerPlatformDate ? (
                    <div className="mt-2 space-y-3">
                      {selectedDateTargetPlatforms.map((platform) => {
                        const platformFields = value.platforms[platform];
                        const fieldKey = `recordedDate:${platform}` as DraftUploadFieldKey;
                        const platformDate =
                          platformFields?.dateOverride ?? value.recordedDate ?? '';
                        return (
                          <div key={platform}>
                            <label
                              htmlFor={`edit-recorded-date-${platform}`}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                            >
                              <span className="sr-only">Date — </span>
                              <TitleTargetPlatformLabel
                                platform={platform}
                                isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                              />
                            </label>
                            <div className="mt-1 flex gap-2">
                              <input
                                id={`edit-recorded-date-${platform}`}
                                type="date"
                                value={platformDate}
                                required={platform === 'sermon_audio'}
                                onChange={(event) => {
                                  clearUploadFieldError(fieldKey);
                                  clearUploadFieldError('recordedDate');
                                  updateDateOverridePlatformFields(platform, {
                                    dateOverride: event.target.value,
                                  });
                                }}
                                aria-invalid={
                                  uploadFieldErrors.has(fieldKey) ||
                                  uploadFieldErrors.has('recordedDate')
                                }
                                className={cn(fieldBorderClass(fieldKey), 'flex-1')}
                              />
                              {platformDate !== '' && platform !== 'sermon_audio' ? (
                                <button
                                  type="button"
                                  className="rounded-md border border-border px-3 py-2 text-xs text-foreground hover:bg-muted"
                                  onClick={() =>
                                    updateDateOverridePlatformFields(platform, {
                                      dateOverride: '',
                                    })
                                  }
                                >
                                  Clear
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-1 flex gap-2">
                      <input
                        id="edit-recorded-date"
                        type="date"
                        value={value.recordedDate ?? ''}
                        required={dateFieldRequired}
                        onChange={(event) => {
                          clearUploadFieldError('recordedDate');
                          const next = event.target.value;
                          onChange({
                            ...value,
                            recordedDate: next === '' ? undefined : next,
                          });
                        }}
                        aria-invalid={uploadFieldErrors.has('recordedDate')}
                        className={cn(fieldBorderClass('recordedDate'), 'flex-1')}
                      />
                      {(value.recordedDate ?? '') !== '' && !dateFieldRequired ? (
                        <button
                          type="button"
                          className="rounded-md border border-border px-3 py-2 text-xs text-foreground hover:bg-muted"
                          onClick={() =>
                            onChange({
                              ...value,
                              recordedDate: undefined,
                            })
                          }
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label htmlFor="edit-title" className="text-sm font-medium text-foreground">
                  Title
                  <RequiredFieldMarker />
                </label>
                {showTitleSharedCheckbox ? (
                  <SharedMetadataCheckbox
                    checked={usesSharedTitleGlobally}
                    onChange={(useShared) => setUseSharedCopyField('title', useShared)}
                    hint="When checked, all selected targets share one title. Uncheck to set a title per platform."
                  />
                ) : null}
              </div>
              {showPerPlatformTitle ? (
                <div className="mt-2 space-y-3">
                  {selectedTitleTargetPlatforms.map((platform) => {
                    const platformFields = value.platforms[platform];
                    const fieldKey = `title:${platform}` as DraftUploadFieldKey;
                    const platformTitle = platformFields?.titleOverride ?? value.title;
                    const showShortTitleUnderPlatform =
                      platform === 'sermon_audio' && needsSermonAudioShortTitle(platformTitle);
                    return (
                      <div key={platform}>
                        <label
                          htmlFor={`edit-title-${platform}`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                        >
                          <span className="sr-only">Title — </span>
                          <TitleTargetPlatformLabel
                            platform={platform}
                            isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                          />
                        </label>
                        <input
                          id={`edit-title-${platform}`}
                          value={platformTitle}
                          required
                          onChange={(event) => {
                            clearUploadFieldError(fieldKey);
                            updateTitleOverridePlatformFields(platform, {
                              titleOverride: event.target.value,
                            });
                          }}
                          aria-invalid={uploadFieldErrors.has(fieldKey)}
                          className={fieldBorderClass(fieldKey)}
                        />
                        {showShortTitleUnderPlatform ? (
                          <SermonAudioShortTitleField
                            className="mt-3"
                            value={sermonAudioFields?.displayTitle ?? ''}
                            onChange={(next) => updateSermonAudioFields({ displayTitle: next })}
                            fieldBorderClassName={fieldBorderClass('sermon_audio.displayTitle')}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
                  <input
                    id="edit-title"
                    data-tour="draft-title-input"
                    value={value.title}
                    required
                    onChange={(event) => {
                      clearUploadFieldError('title');
                      onChange({ ...value, title: event.target.value });
                    }}
                    aria-invalid={uploadFieldErrors.has('title')}
                    className={fieldBorderClass('title')}
                  />
                  {showSermonAudioShortTitleUnderSharedTitle ? (
                    <SermonAudioShortTitleField
                      className="mt-3"
                      value={sermonAudioFields?.displayTitle ?? ''}
                      onChange={(next) => updateSermonAudioFields({ displayTitle: next })}
                      fieldBorderClassName={fieldBorderClass('sermon_audio.displayTitle')}
                    />
                  ) : null}
                </>
              )}
              {showDescriptionField ? (
                <div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label
                      htmlFor="edit-description"
                      className="text-sm font-medium text-foreground"
                    >
                      Description
                    </label>
                    {selectedOverridePlatforms.length >= 2 ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedDescriptionGlobally}
                        onChange={(useShared) => setUseSharedCopyField('description', useShared)}
                        hint="When checked, all selected platforms share one description. Uncheck to set a description per platform."
                      />
                    ) : null}
                  </div>
                  {showPerPlatformDescription ? (
                    <div className="mt-2 space-y-3">
                      {selectedOverridePlatforms.map((platform) => {
                        const platformFields = value.platforms[platform];
                        return (
                          <div key={platform}>
                            <label
                              htmlFor={`edit-description-${platform}`}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                            >
                              <span className="sr-only">Description — </span>
                              {isPlatformBrandIcon(platform) ? (
                                <PlatformOverrideLabel
                                  platform={platform}
                                  isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                                />
                              ) : (
                                platformLabel(platform)
                              )}
                            </label>
                            <textarea
                              id={`edit-description-${platform}`}
                              value={platformFields?.descriptionOverride ?? value.description}
                              onChange={(event) =>
                                updateCopyOverridePlatformFields(platform, {
                                  descriptionOverride: event.target.value,
                                })
                              }
                              rows={4}
                              className={fieldBorderClass(`description:${platform}`)}
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      id="edit-description"
                      value={value.description}
                      onChange={(event) => onChange({ ...value, description: event.target.value })}
                      rows={4}
                      className={fieldBorderClass('description')}
                    />
                  )}
                </div>
              ) : null}
              {showPrivacyField ? (
                <div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label
                      htmlFor="edit-visibility"
                      className="text-sm font-medium text-foreground"
                    >
                      Privacy
                      <RequiredFieldMarker />
                    </label>
                    {selectedPrivacyPlatforms.length >= 2 ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedVisibilityGlobally}
                        onChange={setUseSharedVisibility}
                        hint="When checked, selected platforms share one privacy setting. Uncheck to set privacy per platform."
                      />
                    ) : null}
                  </div>
                  {vimeoPlanTierUnresolved ? (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      Could not read your Vimeo plan from the API, so Unlisted may appear even when
                      your account does not support it. Disconnect and reconnect Vimeo in Settings,
                      then close and reopen this draft.
                    </p>
                  ) : null}
                  {showPerPlatformPrivacy ? (
                    <div className="mt-2 space-y-3">
                      {selectedPrivacyPlatforms.map((platform) => {
                        const platformFields = value.platforms[platform];
                        const platformVisibility =
                          platformFields?.visibilityOverride ?? value.visibility;
                        return (
                          <div key={platform}>
                            <label
                              htmlFor={`edit-visibility-${platform}`}
                              className="text-xs font-medium text-muted-foreground"
                            >
                              {isPlatformBrandIcon(platform) ? (
                                <PlatformOverrideLabel
                                  platform={platform}
                                  isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                                />
                              ) : (
                                platformLabel(platform)
                              )}
                            </label>
                            <Select
                              value={platformVisibility}
                              onValueChange={(next) => {
                                clearUploadFieldError(`visibility:${platform}`);
                                updatePrivacyOverridePlatformFields(platform, {
                                  visibilityOverride: next as Draft['visibility'],
                                });
                              }}
                            >
                              <SelectTrigger
                                id={`edit-visibility-${platform}`}
                                aria-required
                                className={cn(
                                  fieldBorderClass(`visibility:${platform}`),
                                  'flex h-10 items-center justify-between text-left'
                                )}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {(platform === 'youtube'
                                  ? youtubeVisibilityOptions
                                  : platform === 'lets_church'
                                    ? letsChurchVisibilityOptions
                                    : vimeoVisibilityOptions
                                ).map((option) => (
                                  <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <Select
                      value={value.visibility}
                      onValueChange={(next) => {
                        clearUploadFieldError('visibility');
                        onChange({
                          ...value,
                          visibility: next as Draft['visibility'],
                        });
                      }}
                    >
                      <SelectTrigger
                        id="edit-visibility"
                        aria-required
                        className={cn(
                          fieldBorderClass('visibility'),
                          'flex h-10 items-center justify-between text-left'
                        )}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {sharedVisibilityOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              ) : null}
              {selectedTagPlatforms.length > 0 ? (
                <div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label htmlFor="edit-tags" className="text-sm font-medium text-foreground">
                      {showSermonAudioFields ? 'Tags / Hashtags' : 'Tags'}
                    </label>
                    {selectedTagPlatforms.length >= 2 ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedTagsGlobally}
                        onChange={(useShared) => setUseSharedCopyField('tags', useShared)}
                        hint={
                          showSermonAudioFields
                            ? 'When checked, all selected platforms share one tag list (SermonAudio hashtags included). Uncheck to set tags per platform.'
                            : 'When checked, all selected platforms share one tag list. Uncheck to set tags per platform.'
                        }
                      />
                    ) : null}
                  </div>
                  {showPerPlatformTags ? (
                    <div className="mt-2 space-y-3">
                      {selectedTagPlatforms.map((platform) => {
                        const platformFields = value.platforms[platform];
                        const overrideTags = platformFields?.tagsOverride ?? value.tags;
                        return (
                          <div key={platform}>
                            <label
                              htmlFor={`edit-tags-${platform}`}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                            >
                              <span className="sr-only">Tags — </span>
                              {isPlatformBrandIcon(platform) ? (
                                <PlatformOverrideLabel
                                  platform={platform}
                                  isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                                  suffix={platform === 'sermon_audio' ? ' (hashtags)' : undefined}
                                />
                              ) : (
                                <>
                                  {platformLabel(platform)}
                                  {platform === 'sermon_audio' ? ' (hashtags)' : ''}
                                </>
                              )}
                            </label>
                            <div
                              className={cn(
                                'mt-1 rounded-md border bg-background px-2 py-2',
                                uploadFieldErrors.has(`tags:${platform}`)
                                  ? 'border-red-600 dark:border-red-500'
                                  : 'border-border'
                              )}
                            >
                              <div className="mb-2 flex flex-wrap gap-2">
                                {overrideTags.map((tag) => (
                                  <span
                                    key={`${platform}-${tag}`}
                                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
                                  >
                                    {tag}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateTagOverridePlatformFields(platform, {
                                          tagsOverride: overrideTags.filter(
                                            (existing) => existing !== tag
                                          ),
                                        })
                                      }
                                      className="text-muted-foreground hover:text-foreground"
                                      aria-label={`Remove ${tag} tag`}
                                    >
                                      x
                                    </button>
                                  </span>
                                ))}
                              </div>
                              <input
                                id={`edit-tags-${platform}`}
                                value={platformOverrideTagInput[platform] ?? ''}
                                onChange={(event) =>
                                  handlePlatformOverrideTagInputChange(platform, event.target.value)
                                }
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' || event.key === ',') {
                                    event.preventDefault();
                                    commitPlatformOverrideTags(platform);
                                  } else if (
                                    event.key === ' ' &&
                                    platform === 'sermon_audio' &&
                                    (platformOverrideTagInput[platform] ?? '').trim() !== ''
                                  ) {
                                    event.preventDefault();
                                    commitPlatformOverrideTags(platform);
                                  } else if (
                                    event.key === 'Backspace' &&
                                    (platformOverrideTagInput[platform] ?? '') === '' &&
                                    overrideTags.length > 0
                                  ) {
                                    event.preventDefault();
                                    const lastTag = overrideTags[overrideTags.length - 1];
                                    updateTagOverridePlatformFields(platform, {
                                      tagsOverride: overrideTags.slice(0, -1),
                                    });
                                    setPlatformOverrideTagInput((prev) => ({
                                      ...prev,
                                      [platform]: lastTag,
                                    }));
                                  }
                                }}
                                onBlur={() => commitPlatformOverrideTags(platform)}
                                placeholder={
                                  platform === 'sermon_audio'
                                    ? 'Type one hashtag; press Enter, comma, or space'
                                    : 'Type a tag and press Enter or comma'
                                }
                                className="block w-full border-0 bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      className={cn(
                        'mt-1 rounded-md border bg-background px-2 py-2',
                        uploadFieldErrors.has('tags')
                          ? 'border-red-600 dark:border-red-500'
                          : 'border-border'
                      )}
                    >
                      <div className="mb-2 flex flex-wrap gap-2">
                        {value.tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
                          >
                            {tag}
                            <button
                              type="button"
                              onClick={() =>
                                onChange({
                                  ...value,
                                  tags: value.tags.filter((existing) => existing !== tag),
                                })
                              }
                              className="text-muted-foreground hover:text-foreground"
                              aria-label={`Remove ${tag} tag`}
                            >
                              x
                            </button>
                          </span>
                        ))}
                      </div>
                      <input
                        id="edit-tags"
                        value={tagInput}
                        onChange={(event) => handleSharedTagInputChange(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ',') {
                            event.preventDefault();
                            commitTagsFromInput();
                          } else if (
                            event.key === ' ' &&
                            sermonAudioOnlySharedTagInput &&
                            tagInput.trim() !== ''
                          ) {
                            event.preventDefault();
                            commitTagsFromInput();
                          } else if (
                            event.key === 'Backspace' &&
                            tagInput === '' &&
                            value.tags.length > 0
                          ) {
                            event.preventDefault();
                            const lastTag = value.tags[value.tags.length - 1];
                            onChange({ ...value, tags: value.tags.slice(0, -1) });
                            setTagInput(lastTag);
                          }
                        }}
                        onBlur={commitTagsFromInput}
                        placeholder={
                          sermonAudioOnlySharedTagInput
                            ? 'Type one hashtag; press Enter, comma, or space'
                            : 'Type a tag and press Enter or comma'
                        }
                        className="block w-full border-0 bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                      />
                    </div>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {showPerPlatformTags
                      ? 'YouTube and Vimeo tags may include spaces; each tag must be at least 2 characters for YouTube. SermonAudio hashtags are one word each; leading `#` is removed.'
                      : sermonAudioOnlySharedTagInput
                        ? 'SermonAudio hashtags are one word each; press Enter, comma, or space to add. Leading `#` is removed.'
                        : `Press Enter or comma to add tags${
                            showSermonAudioFields
                              ? '. SermonAudio hashtags omit spaces and `#` when uploaded'
                              : '. Each tag must be at least 2 characters for YouTube'
                          }.`}
                  </p>
                </div>
              ) : null}
              {showSeriesField ? (
                <div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label htmlFor="edit-series" className="text-sm font-medium text-foreground">
                      {seriesFieldLabel}
                    </label>
                    {showSeriesSharedCheckbox ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedSeriesGlobally}
                        onChange={setUseSharedSeries}
                        hint="When checked, YouTube, SermonAudio, and Let's Church share one series/playlist name (YouTube drives when selected, otherwise SermonAudio). Uncheck to pick each platform separately."
                      />
                    ) : null}
                  </div>
                  {showPerPlatformSeries ? (
                    <div className="mt-2 space-y-3">
                      {selectedSeriesPlatforms.includes('youtube') ? (
                        <div>
                          <label
                            htmlFor="edit-series-youtube"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                          >
                            <span className="sr-only">Series — </span>
                            <PlatformOverrideLabel platform="youtube" />
                          </label>
                          <YouTubePlaylistCombobox
                            id="edit-series-youtube"
                            playlistId={youtubePlaylistId}
                            playlistTitle={youtubePlaylistTitle || value.seriesName || undefined}
                            hint=""
                            onPlaylistChange={(next) => {
                              updateYouTubeFields({
                                playlistIds: next.playlistId ? [next.playlistId] : [],
                                playlistTitles: next.playlistTitle ? [next.playlistTitle] : [],
                              });
                            }}
                            className={fieldBorderClass('youtube.playlistIds')}
                          />
                        </div>
                      ) : null}
                      {selectedSeriesPlatforms.includes('sermon_audio') ? (
                        <div>
                          <label
                            htmlFor="edit-series-sermon_audio"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                          >
                            <span className="sr-only">Series — </span>
                            <PlatformOverrideLabel platform="sermon_audio" />
                          </label>
                          <SermonAudioSeriesCombobox
                            id="edit-series-sermon_audio"
                            seriesTitle={sermonAudioFields?.subtitle ?? value.seriesName ?? ''}
                            seriesID={sermonAudioFields?.seriesID ?? undefined}
                            hint=""
                            onSeriesChange={(next) => {
                              updateSermonAudioFields({
                                subtitle: next.subtitle,
                                seriesID: next.seriesID ?? null,
                              });
                            }}
                            className={fieldBorderClass('sermon_audio.subtitle')}
                          />
                        </div>
                      ) : null}
                      {selectedSeriesPlatforms.includes('lets_church') ? (
                        <div>
                          <label
                            htmlFor="edit-series-lets_church"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                          >
                            <span className="sr-only">Series — </span>
                            <PlatformOverrideLabel platform="lets_church" />
                          </label>
                          <LetsChurchSeriesCombobox
                            id="edit-series-lets_church"
                            seriesTitle={letsChurchFields?.seriesTitle ?? value.seriesName ?? ''}
                            seriesId={letsChurchFields?.seriesId ?? undefined}
                            hint=""
                            onSeriesChange={(next) =>
                              updateLetsChurchFields({
                                seriesId: next?.seriesId ?? null,
                                seriesTitle: next?.seriesTitle ?? '',
                              })
                            }
                            className={fieldBorderClass('lets_church.seriesId')}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : sharedSeriesDriver === 'lets_church' ? (
                    <div className="mt-1">
                      <LetsChurchSeriesCombobox
                        id="edit-series"
                        seriesTitle={letsChurchFields?.seriesTitle ?? value.seriesName ?? ''}
                        seriesId={letsChurchFields?.seriesId ?? undefined}
                        hint=""
                        onSeriesChange={(next) => {
                          setSharedLetsChurchSeriesError(null);
                          onChange({
                            ...value,
                            seriesName: next?.seriesTitle?.trim() || undefined,
                            platforms: {
                              ...value.platforms,
                              lets_church: {
                                ...value.platforms.lets_church,
                                seriesId: next?.seriesId ?? null,
                                seriesTitle: null,
                              },
                            },
                          });
                        }}
                        className={fieldBorderClass('lets_church.seriesId')}
                      />
                    </div>
                  ) : sharedSeriesDriver === 'sermon_audio' ? (
                    <div className="mt-1">
                      <SermonAudioSeriesCombobox
                        id="edit-series"
                        seriesTitle={value.seriesName ?? ''}
                        seriesID={sermonAudioFields?.seriesID ?? undefined}
                        hint=""
                        onSeriesChange={(next) => {
                          if (showSeriesSharedCheckbox) {
                            void applySharedSeriesFromSermonAudio(next);
                            return;
                          }
                          setSharedLetsChurchSeriesError(null);
                          onChange({
                            ...value,
                            seriesName: next.subtitle.trim() || undefined,
                            platforms: {
                              ...value.platforms,
                              sermon_audio: {
                                ...value.platforms.sermon_audio,
                                subtitle: null,
                                seriesID: next.seriesID ?? null,
                              },
                            },
                          });
                        }}
                        className={fieldBorderClass('sermon_audio.subtitle')}
                      />
                      {sharedLetsChurchSeriesError ? (
                        <p className="mt-1 text-xs text-destructive" role="alert">
                          {sharedLetsChurchSeriesError}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-1">
                      <YouTubePlaylistCombobox
                        id="edit-series"
                        playlistId={youtubePlaylistId}
                        playlistTitle={value.seriesName || youtubePlaylistTitle || undefined}
                        hint=""
                        onPlaylistChange={(next) => {
                          if (showSeriesSharedCheckbox) {
                            void applySharedSeriesFromYouTube(next);
                            return;
                          }
                          setSharedLetsChurchSeriesError(null);
                          onChange({
                            ...value,
                            seriesName: next.playlistTitle?.trim() || undefined,
                            platforms: {
                              ...value.platforms,
                              youtube: {
                                ...value.platforms.youtube,
                                playlistTitles: null,
                                playlistIds: next.playlistId ? [next.playlistId] : null,
                              },
                            },
                          });
                        }}
                        className={fieldBorderClass('youtube.playlistIds')}
                      />
                      {sharedLetsChurchSeriesError ? (
                        <p className="mt-1 text-xs text-destructive" role="alert">
                          {sharedLetsChurchSeriesError}
                        </p>
                      ) : null}
                    </div>
                  )}
                  {seriesFieldHelperText ? (
                    <p className="mt-1 text-xs text-muted-foreground">{seriesFieldHelperText}</p>
                  ) : null}
                </div>
              ) : null}
              {showSpeakerField ? (
                <div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label htmlFor="edit-speaker" className="text-sm font-medium text-foreground">
                      Speaker
                      <RequiredFieldMarker />
                    </label>
                    {showSpeakerSharedCheckbox ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedSpeakerGlobally}
                        onChange={setUseSharedSpeaker}
                        hint="When checked, SermonAudio and Let's Church share one speaker (searched in SermonAudio; created on both when needed). Uncheck to pick each platform's speaker separately."
                      />
                    ) : null}
                  </div>
                  {showPerPlatformSpeaker ? (
                    <div className="mt-2 space-y-3">
                      {selectedSpeakerPlatforms.includes('sermon_audio') ? (
                        <div>
                          <label
                            htmlFor="edit-speaker-sermon_audio"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                          >
                            <span className="sr-only">Speaker — </span>
                            <PlatformOverrideLabel platform="sermon_audio" />
                          </label>
                          <SermonAudioSpeakerCombobox
                            id="edit-speaker-sermon_audio"
                            speakerName={sermonAudioFields?.speakerName ?? value.speakerName ?? ''}
                            speakerID={sermonAudioFields?.speakerID}
                            required
                            onSpeakerChange={(next) => {
                              clearUploadFieldError('sermon_audio.speakerName');
                              clearUploadFieldError('speakerName');
                              updateSermonAudioFields({
                                speakerName: next.speakerName,
                                // `null` clears a prior catalog id on save (JSON omits `undefined`).
                                speakerID: next.speakerID ?? null,
                              });
                            }}
                            invalid={uploadFieldErrors.has('sermon_audio.speakerName')}
                            className={fieldBorderClass('sermon_audio.speakerName')}
                          />
                        </div>
                      ) : null}
                      {selectedSpeakerPlatforms.includes('lets_church') ? (
                        <div>
                          <label
                            htmlFor="edit-speaker-lets_church"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                          >
                            <span className="sr-only">Speaker — </span>
                            <PlatformOverrideLabel platform="lets_church" />
                          </label>
                          <LetsChurchSpeakerCombobox
                            id="edit-speaker-lets_church"
                            speakerName={letsChurchFields?.speakerName ?? value.speakerName ?? ''}
                            speakerId={letsChurchFields?.speakerId}
                            required
                            onSpeakerChange={(next) => {
                              clearUploadFieldError('lets_church.speakerId');
                              clearUploadFieldError('speakerName');
                              updateLetsChurchFields({
                                speakerId: next.speakerId,
                                speakerName: next.speakerName,
                              });
                            }}
                            invalid={uploadFieldErrors.has('lets_church.speakerId')}
                            className={fieldBorderClass('lets_church.speakerId')}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : selectedSpeakerPlatforms.length === 1 &&
                    selectedSpeakerPlatforms[0] === 'lets_church' ? (
                    <div className="mt-1">
                      <LetsChurchSpeakerCombobox
                        id="edit-speaker"
                        speakerName={letsChurchFields?.speakerName ?? value.speakerName ?? ''}
                        speakerId={letsChurchFields?.speakerId}
                        required
                        onSpeakerChange={(next) => {
                          clearUploadFieldError('speakerName');
                          clearUploadFieldError('lets_church.speakerId');
                          onChange({
                            ...value,
                            speakerName: next.speakerName.trim() || undefined,
                            platforms: {
                              ...value.platforms,
                              lets_church: {
                                ...value.platforms.lets_church,
                                speakerId: next.speakerId,
                                speakerName: null,
                              },
                            },
                          });
                        }}
                        invalid={
                          uploadFieldErrors.has('speakerName') ||
                          uploadFieldErrors.has('lets_church.speakerId')
                        }
                        className={fieldBorderClass(
                          uploadFieldErrors.has('lets_church.speakerId')
                            ? 'lets_church.speakerId'
                            : 'speakerName'
                        )}
                      />
                    </div>
                  ) : (
                    <div className="mt-1">
                      <SermonAudioSpeakerCombobox
                        id="edit-speaker"
                        speakerName={value.speakerName ?? ''}
                        speakerID={sermonAudioFields?.speakerID}
                        required
                        hint={
                          showSpeakerSharedCheckbox
                            ? "Search or create a speaker. New names are created on SermonAudio when the sermon uploads, and on Let's Church right away."
                            : undefined
                        }
                        onSpeakerChange={(next) => {
                          if (showSpeakerSharedCheckbox) {
                            void applySharedSpeakerFromSermonAudio(next);
                            return;
                          }
                          clearUploadFieldError('speakerName');
                          clearUploadFieldError('sermon_audio.speakerName');
                          setSharedLetsChurchSpeakerError(null);
                          onChange({
                            ...value,
                            speakerName: next.speakerName.trim() || undefined,
                            platforms: {
                              ...value.platforms,
                              sermon_audio: {
                                ...value.platforms.sermon_audio,
                                speakerName: null,
                                // `null` clears a prior catalog id on save (JSON omits `undefined`).
                                speakerID: next.speakerID ?? null,
                              },
                            },
                          });
                        }}
                        invalid={
                          uploadFieldErrors.has('speakerName') ||
                          uploadFieldErrors.has('sermon_audio.speakerName') ||
                          uploadFieldErrors.has('lets_church.speakerId') ||
                          Boolean(sharedLetsChurchSpeakerError)
                        }
                        className={fieldBorderClass('speakerName')}
                      />
                      {sharedLetsChurchSpeakerError ? (
                        <p className="mt-1 text-xs text-destructive" role="alert">
                          {sharedLetsChurchSpeakerError}
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
              {mergePlatformFieldsIntoMetadataCard && showYouTubeFields
                ? youtubePlatformFieldsSection
                : null}
              {mergePlatformFieldsIntoMetadataCard && showVimeoFields
                ? vimeoPlatformFieldsSection
                : null}
              {mergePlatformFieldsIntoMetadataCard && showSermonAudioFields
                ? sermonAudioPlatformFieldsSection
                : null}
              {mergePlatformFieldsIntoMetadataCard && showFacebookFields
                ? facebookPlatformFieldsSection
                : null}
              {mergePlatformFieldsIntoMetadataCard && showLetsChurchFields
                ? letsChurchPlatformFieldsSection
                : null}
            </DraftModalCard>
            {!mergePlatformFieldsIntoMetadataCard && showYouTubeFields ? (
              <DraftModalCard
                header={
                  showPlatformSectionHeaders ? (
                    <PlatformSectionHeader platform="youtube" isShort={youtubeIsShort} />
                  ) : undefined
                }
              >
                {youtubePlatformFieldsSection}
              </DraftModalCard>
            ) : null}
            {!mergePlatformFieldsIntoMetadataCard && showVimeoFields ? (
              <DraftModalCard
                header={
                  showPlatformSectionHeaders ? (
                    <PlatformSectionHeader platform="vimeo" />
                  ) : undefined
                }
              >
                {vimeoPlatformFieldsSection}
              </DraftModalCard>
            ) : null}
            {!mergePlatformFieldsIntoMetadataCard && showSermonAudioFields ? (
              <DraftModalCard
                header={
                  showPlatformSectionHeaders ? (
                    <PlatformSectionHeader platform="sermon_audio" />
                  ) : undefined
                }
              >
                {sermonAudioPlatformFieldsSection}
              </DraftModalCard>
            ) : null}
            {!mergePlatformFieldsIntoMetadataCard && showFacebookFields ? (
              <DraftModalCard
                header={
                  showPlatformSectionHeaders ? (
                    <PlatformSectionHeader platform="facebook" />
                  ) : undefined
                }
              >
                {facebookPlatformFieldsSection}
              </DraftModalCard>
            ) : null}
            {!mergePlatformFieldsIntoMetadataCard && showLetsChurchFields ? (
              <DraftModalCard
                header={
                  showPlatformSectionHeaders ? (
                    <PlatformSectionHeader platform="lets_church" />
                  ) : undefined
                }
              >
                {letsChurchPlatformFieldsSection}
              </DraftModalCard>
            ) : null}
            {showDraftThumbnailUpload ? (
              <DraftModalCard
                ref={thumbnailSectionRef}
                tabIndex={-1}
                header={
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-sm font-medium text-foreground">Thumbnail</p>
                    {selectedThumbnailPlatforms.length > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="sr-only">
                          Applies to {selectedThumbnailPlatforms.map(platformLabel).join(', ')}
                        </span>
                        {selectedThumbnailPlatforms.map((platform) => (
                          <PlatformIcon
                            key={platform}
                            platform={platform}
                            size={24}
                            isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                          />
                        ))}
                      </span>
                    ) : null}
                    {selectedThumbnailPlatforms.length >= 2 ? (
                      <SharedMetadataCheckbox
                        checked={usesSharedThumbnailGlobally}
                        onChange={setUseSharedThumbnail}
                        label="Use shared thumbnail"
                        hint="When checked, all selected platforms share one thumbnail. Uncheck to set a thumbnail per platform."
                      />
                    ) : null}
                  </div>
                }
              >
                {/* Thumbnail-scoped live region — announced while focus is within this section */}
                <div
                  ref={thumbnailAnnouncerRef}
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className="sr-only"
                />
                <p className="text-xs text-muted-foreground">
                  JPG or PNG, max {DRAFT_THUMBNAIL_MAX_SIZE_LABEL}.
                </p>
                {!draftId ? (
                  <p className="text-xs text-muted-foreground">
                    Create draft first to add a thumbnail.
                  </p>
                ) : (
                  <>
                    {showPerPlatformThumbnail ? (
                      <div className="space-y-4">
                        {selectedThumbnailPlatforms.map((platform) => {
                          const platformFields = value.platforms[platform];
                          const scope: ThumbnailUploadScope = platform;
                          const inputId = thumbnailInputIdForScope(scope);
                          const previewUrl = platformFields?.thumbnailPreviewUrlOverride;
                          const hasThumbnail = Boolean(
                            platformFields?.thumbnailR2KeyOverride ||
                            platformFields?.thumbnailPreviewUrlOverride
                          );
                          const isScopeUploading = thumbnailUploadScope === scope;
                          const selectionLabel = platformThumbnailSelectionLabel(
                            platformFields,
                            thumbnailFileNames[scope]
                          );
                          return (
                            <div key={platform}>
                              <PlatformOverrideLabel
                                platform={platform}
                                isShort={platform === 'youtube' ? youtubeIsShort : undefined}
                              />
                              {previewUrl ? (
                                <div className="relative mt-2 inline-block max-w-full">
                                  <Image
                                    src={previewUrl}
                                    alt={`${platformLabel(platform)} thumbnail preview`}
                                    width={800}
                                    height={450}
                                    unoptimized
                                    className="max-h-40 max-w-full rounded-md border border-border object-contain"
                                  />
                                </div>
                              ) : null}
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <label htmlFor={inputId} className="sr-only">
                                  Choose thumbnail image for {platformLabel(platform)}
                                </label>
                                <input
                                  id={inputId}
                                  ref={(element) => {
                                    if (element) {
                                      thumbnailInputRefs.current[scope] = element;
                                    } else {
                                      delete thumbnailInputRefs.current[scope];
                                    }
                                  }}
                                  type="file"
                                  accept={DRAFT_THUMBNAIL_INPUT_ACCEPT}
                                  className="hidden"
                                  onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (file) {
                                      requestAnimationFrame(() => {
                                        thumbnailSectionRef.current?.focus();
                                      });
                                      void handleThumbnailFile(file, scope);
                                    }
                                  }}
                                />
                                <button
                                  type="button"
                                  disabled={thumbnailUploading}
                                  onClick={() => thumbnailInputRefs.current[scope]?.click()}
                                  className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                                >
                                  Choose file
                                </button>
                                <span className="max-w-full truncate text-xs text-muted-foreground">
                                  {selectionLabel}
                                </span>
                                {hasThumbnail ? (
                                  <button
                                    type="button"
                                    disabled={thumbnailUploading}
                                    onClick={() => {
                                      void handleRemoveThumbnail(scope);
                                    }}
                                    className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                                  >
                                    Remove
                                  </button>
                                ) : null}
                              </div>
                              {isScopeUploading ? (
                                <div className="mt-2 space-y-2">
                                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                                    <span>Uploading thumbnail…</span>
                                    <span>{thumbnailUploadProgress}%</span>
                                  </div>
                                  <Progress value={thumbnailUploadProgress} className="h-2" />
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <>
                        {value.thumbnailPreviewUrl ? (
                          <div className="relative inline-block max-w-full">
                            <Image
                              src={value.thumbnailPreviewUrl}
                              alt="Draft thumbnail preview"
                              width={800}
                              height={450}
                              unoptimized
                              className="max-h-40 max-w-full rounded-md border border-border object-contain"
                            />
                          </div>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor="draft-thumbnail-file-shared" className="sr-only">
                            Choose thumbnail image
                          </label>
                          <input
                            id="draft-thumbnail-file-shared"
                            ref={(element) => {
                              if (element) {
                                thumbnailInputRefs.current.shared = element;
                              } else {
                                delete thumbnailInputRefs.current.shared;
                              }
                            }}
                            type="file"
                            accept={DRAFT_THUMBNAIL_INPUT_ACCEPT}
                            className="hidden"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) {
                                requestAnimationFrame(() => {
                                  thumbnailSectionRef.current?.focus();
                                });
                                void handleThumbnailFile(file, 'shared');
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={thumbnailUploading}
                            onClick={() => thumbnailInputRefs.current.shared?.click()}
                            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                          >
                            Choose file
                          </button>
                          <span className="max-w-full truncate text-xs text-muted-foreground">
                            {sharedThumbnailSelectionLabel}
                          </span>
                          {value.thumbnailR2Key || value.thumbnailPreviewUrl ? (
                            <button
                              type="button"
                              disabled={thumbnailUploading}
                              onClick={() => {
                                void handleRemoveThumbnail('shared');
                              }}
                              className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                        {thumbnailUploadScope === 'shared' ? (
                          <div className="mt-2 space-y-2">
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span>Uploading thumbnail…</span>
                              <span>{thumbnailUploadProgress}%</span>
                            </div>
                            <Progress value={thumbnailUploadProgress} className="h-2" />
                          </div>
                        ) : null}
                      </>
                    )}
                  </>
                )}
              </DraftModalCard>
            ) : null}
            <DraftModalCard title="Upload video" data-tour="draft-upload-section">
              <p className="text-xs text-muted-foreground">
                Choose a video file or import from YouTube, then upload when your draft is ready.
              </p>
              {draftYoutubeImport ? (
                <div className="space-y-2 rounded-md border border-border bg-muted/30 px-3 py-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      YouTube import: {formatYoutubeImportStatusLabel(draftYoutubeImport.status)}
                    </span>
                    <span>{draftYoutubeImport.progressPercent}%</span>
                  </div>
                  {isActiveYoutubeImportStatus(draftYoutubeImport.status) ? (
                    <Progress value={draftYoutubeImport.progressPercent} className="h-2" />
                  ) : null}
                  {draftYoutubeImport.status === 'completed' ? (
                    <p className="text-xs text-muted-foreground">
                      Video is staged for this draft. Use Upload &amp; Save when your metadata is
                      ready.
                    </p>
                  ) : null}
                  {draftYoutubeImport.status === 'failed' ? (
                    <p className="text-xs text-destructive">
                      {draftYoutubeImport.errorMessage?.trim() || 'The import failed.'}
                    </p>
                  ) : null}
                  {youtubeImportDistributionQueued ? (
                    <div className="flex items-center gap-2 rounded-md border border-green-200 bg-green-50 px-2.5 py-2 text-xs text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200">
                      <CircleCheck className="h-3.5 w-3.5 shrink-0" />
                      Upload queued — distribution will start when the import finishes.
                    </div>
                  ) : null}
                  {youtubeImportActive ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowCancelYoutubeImportConfirm(true);
                        }}
                        disabled={uploadComplete || uploading || isYoutubeImportConfirmBusy}
                        className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                      >
                        Cancel import
                      </button>
                    </div>
                  ) : null}
                  {!youtubeImportActive && (youtubeImportFailed || youtubeImportStaged) ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {youtubeImportFailed ? (
                        <button
                          type="button"
                          onClick={() => {
                            void handleRetryDraftYoutubeImport();
                          }}
                          disabled={uploadComplete || uploading || isYoutubeImportConfirmBusy}
                          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
                        >
                          {isYoutubeImportConfirmBusy ? 'Retrying…' : 'Retry import'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setShowClearYoutubeImportConfirm(true);
                        }}
                        disabled={uploadComplete || uploading}
                        className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                      >
                        Clear import
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="draft-video-file" className="sr-only">
                  Choose video file
                </label>
                <input
                  id="draft-video-file"
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/x-msvideo,video/x-matroska,video/webm,.mp4,.mov,.avi,.mkv,.webm"
                  onChange={(event) => {
                    if (uploadComplete || uploading || youtubeImportLocksFilePicker) return;
                    setVideoFile(event.target.files?.[0] ?? null);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  aria-label="Choose video file"
                  disabled={uploadComplete || uploading || youtubeImportLocksFilePicker}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                >
                  Choose file
                </button>
                {isYouTubeConnected ? (
                  <button
                    type="button"
                    aria-label="Import from YouTube"
                    disabled={
                      uploadComplete || uploading || youtubeImportActive || youtubeImportStaged
                    }
                    onClick={() => {
                      void handleOpenYouTubeImport();
                    }}
                    className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                  >
                    Import from YouTube
                  </button>
                ) : null}
                <span className="max-w-full truncate text-xs text-muted-foreground">
                  {videoFile
                    ? videoFile.name
                    : draftYoutubeImport
                      ? 'Staged from YouTube'
                      : 'No file selected'}
                </span>
              </div>
            </DraftModalCard>
            {renderUploadHistorySection('draft-upload-history-panel', showUploadHistory, () =>
              setShowUploadHistory((prev) => !prev)
            )}

            {!isMinSmViewport ? (
              <DialogFooter className="mt-3 -mx-6 flex-col gap-2 border-t border-border bg-background px-6 pb-4 pt-3">
                <div className="flex w-full items-center gap-2">
                  {mode === 'edit' && onDelete && value ? (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-background p-2 text-foreground transition-colors hover:bg-muted"
                      aria-label="Delete draft"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      void tryCloseModal();
                    }}
                    className="min-w-0 flex-1 rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted"
                  >
                    Cancel
                  </button>
                </div>
                <button
                  type="button"
                  data-tour="draft-save-button"
                  onClick={() => {
                    commitMetadataInputsBeforeSave();
                    void (async () => {
                      try {
                        const r = await onSave({ closeAfterSave: true });
                        if (r.message) toast.success(r.message);
                      } catch (error) {
                        console.error('Failed to save draft.', error);
                      }
                    })();
                  }}
                  disabled={!canSave}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
                >
                  {isSaving ? 'Saving...' : 'Save draft'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!validateBeforeUpload()) return;
                    openUploadConfirmModal();
                  }}
                  disabled={uploading || !canUploadVideo}
                  className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                >
                  {youtubeImportDistributionQueued
                    ? 'Upload queued'
                    : uploading
                      ? 'Uploading...'
                      : cancelServerFailed
                        ? 'Pending upload'
                        : 'Upload & Save'}
                </button>
              </DialogFooter>
            ) : null}
          </div>
        ) : null}

        {isMinSmViewport ? (
          <DialogFooter className="mt-3 shrink-0 flex flex-col gap-2 border-t border-border bg-background px-6 pb-6 pt-3 sm:flex-row sm:justify-end">
            {mode === 'edit' && onDelete && value ? (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex w-auto items-center justify-center rounded-md border border-border bg-background p-2 text-foreground transition-colors hover:bg-muted sm:mr-auto"
                aria-label="Delete draft"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                void tryCloseModal();
              }}
              className="rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              data-tour="draft-save-button"
              onClick={() => {
                commitMetadataInputsBeforeSave();
                void (async () => {
                  try {
                    const r = await onSave({ closeAfterSave: true });
                    if (r.message) toast.success(r.message);
                  } catch (error) {
                    console.error('Failed to save draft.', error);
                  }
                })();
              }}
              disabled={!canSave}
              className="rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : 'Save draft'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!validateBeforeUpload()) return;
                openUploadConfirmModal();
              }}
              disabled={uploading || !canUploadVideo}
              className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {youtubeImportDistributionQueued
                ? 'Upload queued'
                : uploading
                  ? 'Uploading...'
                  : cancelServerFailed
                    ? 'Pending upload'
                    : 'Upload & Save'}
            </button>
          </DialogFooter>
        ) : null}
      </DialogContent>

      <Dialog
        open={showUploadModal}
        onOpenChange={(open) => {
          if (!open) {
            if (uploadModalPhase === 'confirm') {
              closeUploadModal();
              return;
            }
            if (uploadModalPhase === 'clearPendingConfirm') {
              resolveClearPendingConfirm(false);
              return;
            }
            if (uploading || cancelServerFailed) {
              return;
            }
            if (uploadModalPhase === 'complete') {
              void handleCloseUploadProgressModal();
              return;
            }
            if (uploadModalPhase === 'queued') {
              void handleCloseUploadQueuedModal();
            }
          }
        }}
      >
        <DialogContent
          className="flex max-h-[85vh] w-full max-w-md flex-col overflow-y-auto sm:max-w-md"
          onInteractOutside={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onFocusOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>
              {uploadModalPhase === 'confirm'
                ? 'Upload and save draft?'
                : uploadModalPhase === 'clearPendingConfirm'
                  ? 'Clear pending upload?'
                  : uploadModalPhase === 'queued'
                    ? 'Upload queued'
                    : uploadModalPhase === 'complete'
                      ? 'Upload complete'
                      : 'Uploading video'}
            </DialogTitle>
            <DialogDescription>
              {uploadModalPhase === 'confirm'
                ? draftYoutubeImport && !videoFile
                  ? isActiveYoutubeImportStatus(draftYoutubeImport.status)
                    ? 'This will save your latest draft changes and queue an upload. The video will be distributed to your selected platforms as soon as the YouTube import finishes. Continue?'
                    : 'This will save your latest draft changes and upload the imported YouTube video to your selected platforms. Continue?'
                  : 'This will save your latest draft changes and upload the selected video using this draft. Are you sure you want to continue?'
                : uploadModalPhase === 'clearPendingConfirm'
                  ? 'Server cancellation is unavailable right now. Clear this pending upload locally and close anyway?'
                  : uploadModalPhase === 'queued'
                    ? 'Your draft is saved. Distribution will start automatically when the YouTube import finishes. You can close this window and continue working.'
                    : uploadModalPhase === 'complete'
                      ? 'Your video was uploaded successfully. Distribution will continue in the background.'
                      : 'Your video is uploading. Keep this window open until the upload finishes.'}
            </DialogDescription>
          </DialogHeader>

          {uploadModalPhase === 'confirm' ||
          uploadModalPhase === 'clearPendingConfirm' ? null : uploadModalPhase === 'queued' ? (
            <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200">
              <CircleCheck className="h-4 w-4 shrink-0" />
              Upload queued — distribution will begin when the import completes.
            </div>
          ) : uploadModalPhase === 'complete' ? (
            <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200">
              <CircleCheck className="h-4 w-4 shrink-0" />
              Video uploaded successfully
            </div>
          ) : (
            <div className="space-y-2">
              {cancelServerFailed && !uploading ? (
                <p className="text-xs text-amber-600 dark:text-amber-500">
                  Could not cancel on the server. Retry or clear this pending upload.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span>Uploading...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <Progress value={uploadProgress} className="h-2" />
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void handleCancelUpload();
                  }}
                  disabled={isCancellingUpload}
                  className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                >
                  {isCancellingUpload
                    ? 'Cancelling...'
                    : cancelServerFailed && !uploading
                      ? 'Retry cancel'
                      : 'Cancel upload'}
                </button>
                {cancelServerFailed && !uploading ? (
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        const confirmed = await requestClearPendingConfirm('clearOnly');
                        if (!confirmed) return;
                        await clearPendingVideoSelection({ skipServerCancel: true });
                        closeUploadModal();
                      })();
                    }}
                    disabled={isCancellingUpload}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                  >
                    Clear pending upload
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {uploadModalPhase !== 'confirm' && uploadModalPhase !== 'clearPendingConfirm'
            ? renderUploadHistorySection(
                'upload-modal-history-panel',
                showUploadProgressModalHistory,
                () => setShowUploadProgressModalHistory((prev) => !prev),
                true
              )
            : null}

          <DialogFooter>
            {uploadModalPhase === 'confirm' ? (
              <>
                <button
                  type="button"
                  onClick={closeUploadModal}
                  className="rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmUploadVideo}
                  disabled={!canUploadVideo}
                  className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                >
                  {draftYoutubeImport &&
                  !videoFile &&
                  isActiveYoutubeImportStatus(draftYoutubeImport.status)
                    ? 'Yes, queue upload'
                    : 'Yes, upload'}
                </button>
              </>
            ) : uploadModalPhase === 'clearPendingConfirm' ? (
              <>
                <button
                  type="button"
                  onClick={() => resolveClearPendingConfirm(false)}
                  className="rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted"
                >
                  Keep pending upload
                </button>
                <button
                  type="button"
                  onClick={() => resolveClearPendingConfirm(true)}
                  className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Clear locally
                </button>
              </>
            ) : uploadModalPhase === 'queued' ? (
              <button
                type="button"
                aria-label="Close upload queue confirmation"
                onClick={() => {
                  void handleCloseUploadQueuedModal();
                }}
                className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Close
              </button>
            ) : uploadModalPhase === 'complete' ? (
              <button
                type="button"
                aria-label="Close upload"
                onClick={() => {
                  void handleCloseUploadProgressModal();
                }}
                className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Close
              </button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {youtubeImportDraftId ? (
        <YouTubeImportModal
          draftId={youtubeImportDraftId}
          open={showYouTubeImportModal}
          onOpenChange={(nextOpen) => {
            setShowYouTubeImportModal(nextOpen);
            if (!nextOpen && youtubeImportDraftId) {
              void loadDraftYoutubeImport(youtubeImportDraftId);
            }
          }}
          onImportComplete={handleYouTubeImportComplete}
        />
      ) : null}

      <AlertDialog
        open={showClearYoutubeImportConfirm}
        onOpenChange={(open) => {
          if (!open && !isYoutubeImportConfirmBusy) {
            setShowClearYoutubeImportConfirm(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear YouTube import?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the current YouTube import from this draft. You can use Import from
              YouTube or choose a file afterward.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isYoutubeImportConfirmBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleClearYoutubeImportConfirm();
              }}
              disabled={isYoutubeImportConfirmBusy}
            >
              {isYoutubeImportConfirmBusy ? 'Working…' : 'Clear import'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={showCancelYoutubeImportConfirm}
        onOpenChange={(open) => {
          if (!open && !isYoutubeImportConfirmBusy) {
            setShowCancelYoutubeImportConfirm(false);
          }
        }}
      >
        <AlertDialogContent stackLayerClassName="!z-[70]">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel YouTube import?</AlertDialogTitle>
            <AlertDialogDescription>
              This stops the current import. Any partial download will be discarded and you can
              start a new import or choose a file afterward.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isYoutubeImportConfirmBusy}>
              Keep importing
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleCancelActiveYoutubeImportConfirm();
              }}
              disabled={isYoutubeImportConfirmBusy}
            >
              {isYoutubeImportConfirmBusy ? 'Cancelling…' : 'Cancel import'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete draft?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this draft and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteDraft();
              }}
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={isDeleting}
            >
              {isDeleting ? 'Deleting...' : 'Delete draft'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
