'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { YouTubePlaylistCombobox } from '@/components/drafts/YouTubePlaylistCombobox';
import { SearchableSelect } from '@/components/drafts/SearchableSelect';
import { LivestreamPlatformToggles } from '@/components/livestreams/LivestreamPlatformToggles';
import { FacebookStreamKeyButton } from '@/components/livestreams/FacebookStreamKeyButton';
import { YouTubeTimezoneSelect } from '@/components/drafts/YouTubeTimezoneSelect';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RequiredFieldMarker } from '@/components/ui/required-field-marker';
import { Textarea } from '@/components/ui/textarea';
import {
  DRAFT_THUMBNAIL_DISALLOWED_TYPE_MESSAGE,
  draftThumbnailFileInputAccept,
  draftThumbnailMaxSizeExceededMessage,
  isAllowedDraftThumbnailContentType,
  MAX_DRAFT_THUMBNAIL_BYTES,
} from '@/lib/draft-thumbnail';
import { MAX_DRAFT_TITLE_LENGTH } from '@/lib/youtube-metadata-limits';
import {
  findLivestreamKeySlotConflict,
  livestreamKeySlotConflictWarning,
} from '@/lib/livestreams/key-slot-conflict';
import {
  canEditLivestreamMetadata,
  canEditLivestreamSchedule,
} from '@/lib/livestreams/livestream-edit-policy';
import {
  AUTO_PROMOTE_TO_MAIN_KEY_MINUTE_OPTIONS,
  DEFAULT_AUTO_PROMOTE_TO_MAIN_KEY_MINUTES,
  formatAutoPromoteToMainKeyMinutesLabel,
} from '@/lib/livestreams/auto-promote-main-key';
import {
  facebookDeferredArmDisabledMessage,
  isFacebookDeferredArmPending,
} from '@/lib/livestreams/facebook-arm-assignment';
import {
  isFacebookLivestreamSchedulingEnabled,
  preserveDisabledLivestreamTargets,
} from '@/lib/livestreams/facebook-livestream-feature';
import {
  getFacebookLivestreamConnection,
  getSchedulableLivestreamPlatforms,
  getYouTubeLivestreamConnection,
  isFacebookLivestreamSchedulable,
  isYouTubeLivestreamSchedulable,
  type LivestreamConnectionSnapshot,
  toLivestreamConnectionSnapshots,
} from '@/lib/livestreams/schedulable-platforms';
import { DRAFT_VISIBILITY_OPTIONS } from '@/lib/platforms/vimeo-membership';
import {
  formatTooShortYouTubeTagMessage,
  mergeUniqueTags,
  parseSharedTagInput,
  partitionYouTubeCompatibleTags,
} from '@/lib/platforms/sermon-audio-tags';
import {
  buildYouTubeAccountDefaultsSeedPatch,
  resolveYouTubeOptionalFieldValue,
  type YouTubeAccountDefaults,
} from '@/lib/platforms/youtube-account-defaults';
import { cn } from '@/lib/utils';
import { useMinSmViewport } from '@/lib/use-min-sm-viewport';
import {
  getDefaultScheduleDate,
  getLocalTimeZone,
  getSupportedTimeZones,
  isPublishAtInPast,
  utcIsoToZonedScheduleParts,
  zonedDateTimeToUtcIso,
} from '@/lib/youtube-schedule';
import { validateSchedulePublishAtIso, getScheduleMaxLeadLabel } from '@/lib/schedule-bounds';
import { ScheduleDateTimeFields } from '@/components/scheduling/ScheduleDateTimeFields';
import type {
  ApiResponse,
  ConnectedAccountPlatform,
  ConnectedAccountPublic,
  Livestream,
  LivestreamKeySlot,
  LivestreamPlatforms,
  LivestreamStatus,
  PlatformUploadVisibility,
  YouTubeLivestreamFields,
} from '@/types';

const DRAFT_THUMBNAIL_INPUT_ACCEPT = draftThumbnailFileInputAccept();

const YOUTUBE_LICENSE_OPTIONS = [
  { value: 'youtube', label: 'Standard YouTube License' },
  { value: 'creativeCommon', label: 'Creative Commons — Attribution' },
] as const;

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

const STREAM_KEY_ERROR_PATTERN = /stream key|connections page/i;

function isStreamKeyScheduleError(message: string): boolean {
  return STREAM_KEY_ERROR_PATTERN.test(message);
}

/**
 * Renders an inline schedule failure message, optionally linking to Connections for key errors.
 * @param props - Error message from the schedule API.
 * @returns Inline alert copy for the modal footer.
 */
function LivestreamScheduleInlineError({ message }: { message: string }) {
  return (
    <p className="text-sm text-destructive" role="alert">
      {message}
      {isStreamKeyScheduleError(message) ? (
        <>
          {' '}
          <Link href="/profile/connections" className="font-medium underline underline-offset-2">
            Go to Connections
          </Link>
        </>
      ) : null}
    </p>
  );
}

function isYouTubeMetadataFullyLoaded(state: YouTubeMetadataLoadedState): boolean {
  return state.languages && state.categories && state.accountDefaults;
}

const LIVESTREAM_SCHEDULE_FIELD_ORDER = [
  'title',
  'scheduleTime',
  'scheduleDate',
  'scheduledStartTime',
  'targets',
] as const;

/**
 * Maps livestream validation field keys to focusable element ids in the modal.
 * @param field - Validation field key from {@link LivestreamMetadataModal} schedule checks.
 * @returns DOM id for scroll/focus, or null when unknown.
 */
function livestreamFieldFocusId(field: string): string | null {
  if (field === 'title') return 'livestream-title';
  if (field === 'scheduleTime') return 'livestream-schedule-time';
  if (field === 'scheduleDate') return 'livestream-schedule-date';
  if (field === 'scheduledStartTime') return 'livestream-schedule-date';
  if (field === 'targets') return 'livestream-platforms';
  return null;
}

/**
 * Editor state for the livestream metadata modal.
 */
export interface LivestreamEditorValues {
  /** Livestream row id (empty only before the first POST save). */
  id: string;
  /** Current lifecycle status from the server. */
  status: LivestreamStatus;
  /** Shared broadcast title. */
  title: string;
  /** Shared broadcast description. */
  description: string;
  /** Shared tag list. */
  tags: string[];
  /** Shared visibility for the YouTube broadcast. */
  visibility: PlatformUploadVisibility;
  /** Selected distribution platforms. */
  targets: ConnectedAccountPlatform[];
  /** Per-platform-only metadata (YouTube fields added in later prompts). */
  platforms: LivestreamPlatforms;
  /** Intended UTC start time pre-filled before scheduling on YouTube. */
  scheduledStartTime?: string;
  /** IANA timezone for the scheduled start picker wall clock. */
  scheduledStartTimeZone?: string;
  /** R2 key for the shared thumbnail image. */
  thumbnailR2Key?: string;
  /** MIME type of the shared thumbnail. */
  thumbnailContentType?: string;
  /** Ephemeral presigned preview URL for the shared thumbnail. */
  thumbnailPreviewUrl?: string;
  /** Assigned YouTube stream key slot after scheduling. */
  keySlot?: LivestreamKeySlot;
  /** ISO timestamp when temp was auto-promoted to main. */
  keySwapPromotedAt?: string;
  /** Auto-promote temp → main before start (defaults to true for queued temp streams). */
  autoPromoteToMainKey?: boolean;
  /** Minutes before start to auto-promote temp → main (5–60, step 5). */
  autoPromoteToMainKeyMinutes?: number;
  /** Facebook `LiveVideo` id after arming for RTMPS ingest. */
  facebookLiveVideoId?: string;
  /** Stored RTMPS ingest URL from the arm response. */
  facebookStreamUrl?: string;
}

/**
 * Props for {@link LivestreamMetadataModal}.
 */
export interface LivestreamMetadataModalProps {
  /** Create vs edit label copy; save uses POST when `id` is empty. */
  mode: 'create' | 'edit';
  /** Current editor values, or `null` when closed. */
  value: LivestreamEditorValues | null;
  /** Connection snapshots from the list page (seed until refreshed). */
  initialConnectionSnapshots: LivestreamConnectionSnapshot[];
  /** True once the connections request on the list page has settled. */
  initialConnectionsResolved: boolean;
  /** True while a save request is in flight. */
  isSaving: boolean;
  /** Called after a livestream is successfully scheduled on YouTube. */
  onScheduled?: () => void | Promise<void>;
  /** Called when the user dismisses the modal. */
  onClose: () => void;
  /**
   * Persists editor values via POST or PATCH.
   * @param options - Optional save behavior.
   * @returns Whether save succeeded and an optional toast message.
   */
  onSave: (options?: {
    closeAfterSave?: boolean;
    suppressErrorToast?: boolean;
    /** Snapshot to persist; defaults to the current editor state when omitted. */
    values?: LivestreamEditorValues;
  }) => Promise<{ saved: boolean; livestreamId?: string; message?: string }>;
  /** Called whenever a field changes in the modal. */
  onChange: (value: LivestreamEditorValues) => void;
  /** Armed livestreams for stream-key conflict warnings when changing key slots. */
  armedLivestreamsForKeySlot?: Pick<Livestream, 'id' | 'title' | 'keySlot' | 'status'>[];
  /** Scheduled or live Facebook livestreams used to detect queued Facebook preparation. */
  scheduledFacebookLivestreams?: Pick<Livestream, 'id' | 'title' | 'status'>[];
  /** Called after the stream key slot changes successfully. */
  onKeySlotChanged?: () => void | Promise<void>;
  /** Called after Facebook arm/end succeeds so the list can refresh. */
  onFacebookChanged?: () => void | Promise<void>;
  /**
   * Called after a thumbnail upload or removal succeeds on the server. Thumbnail changes are saved
   * immediately (not on Save), so the list should refresh even if the user cancels the modal.
   */
  onThumbnailChanged?: () => void | Promise<void>;
  /**
   * Deletes the open livestream when the user confirms from the modal footer.
   * @param livestreamId - Persisted livestream identifier.
   * @returns Whether deletion succeeded.
   */
  onDelete?: (livestreamId: string) => Promise<boolean>;
}

/**
 * Renders the livestream metadata editor modal (base fields slice).
 * @param props - Component props.
 * @returns The livestream editor dialog, or nothing when closed.
 */
export function LivestreamMetadataModal({
  mode,
  value,
  initialConnectionSnapshots,
  initialConnectionsResolved,
  isSaving,
  onScheduled,
  onClose,
  onSave,
  onChange,
  armedLivestreamsForKeySlot = [],
  scheduledFacebookLivestreams = [],
  onKeySlotChanged,
  onFacebookChanged,
  onThumbnailChanged,
  onDelete,
}: LivestreamMetadataModalProps) {
  const router = useRouter();
  const isMinSmViewport = useMinSmViewport();
  const livestreamId = value?.id ?? null;
  const isDraft = value?.status === 'draft';
  const isScheduled = value?.status === 'scheduled';
  const isLive = value?.status === 'live';
  const isMetadataEditable = canEditLivestreamMetadata(value?.status ?? 'ended');
  const isScheduleEditable = canEditLivestreamSchedule(value?.status ?? 'ended');
  const youtubeTargetActive = value?.targets.includes('youtube') ?? false;
  const facebookTargetActive = value?.targets.includes('facebook') ?? false;
  const youtubeFields = value?.platforms.youtube;

  const [connectionSnapshots, setConnectionSnapshots] = useState<LivestreamConnectionSnapshot[]>(
    initialConnectionSnapshots ?? []
  );
  const [hasLoadedConnections, setHasLoadedConnections] = useState(
    Boolean(initialConnectionsResolved)
  );
  const [tagInput, setTagInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Set<string>>(new Set());
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(() =>
    getDefaultScheduleDate(getLocalTimeZone())
  );
  const [scheduleTime, setScheduleTime] = useState('');
  const [scheduleTimeZone, setScheduleTimeZone] = useState('');
  const [showMoreExpanded, setShowMoreExpanded] = useState(false);
  const [youtubeLanguages, setYoutubeLanguages] = useState<Array<{ id: string; name: string }>>([]);
  const [youtubeCategories, setYoutubeCategories] = useState<Array<{ id: string; title: string }>>(
    []
  );
  const [youtubeAccountDefaults, setYoutubeAccountDefaults] = useState<
    YouTubeAccountDefaults | undefined
  >(undefined);
  const youtubeMetadataLoadedRef = useRef<YouTubeMetadataLoadedState>({
    ...EMPTY_YOUTUBE_METADATA_LOADED,
  });
  const youtubeMetadataRequestIdRef = useRef(0);
  const youtubeDefaultsSeededRef = useRef<string | null>(null);
  const [thumbnailUploading, setThumbnailUploading] = useState(false);
  const [thumbnailUploadProgress, setThumbnailUploadProgress] = useState(0);
  const [thumbnailFileName, setThumbnailFileName] = useState<string | null>(null);
  const [keySlotChanging, setKeySlotChanging] = useState(false);
  const [keySlotConflictWarning, setKeySlotConflictWarning] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const thumbnailInputRef = useRef<HTMLInputElement | null>(null);
  const thumbnailRequestAbortRef = useRef<AbortController | null>(null);
  const thumbnailXhrRef = useRef<XMLHttpRequest | null>(null);
  const latestValueRef = useRef(value);
  const latestLivestreamIdRef = useRef(livestreamId);
  const isMountedRef = useRef(true);

  const supportedTimeZones = useMemo(() => getSupportedTimeZones(), []);

  const schedulablePlatforms = useMemo(
    () => getSchedulableLivestreamPlatforms(connectionSnapshots),
    [connectionSnapshots]
  );
  const youtubeConnection = useMemo(
    () => getYouTubeLivestreamConnection(connectionSnapshots),
    [connectionSnapshots]
  );
  const facebookConnection = useMemo(
    () => getFacebookLivestreamConnection(connectionSnapshots),
    [connectionSnapshots]
  );

  const willUseTempStreamKey = useMemo(() => {
    if (!value) return false;
    if (isScheduled && value.keySlot === 'temp' && !value.keySwapPromotedAt) {
      return true;
    }
    return isDraft && armedLivestreamsForKeySlot.length > 0;
  }, [armedLivestreamsForKeySlot.length, isDraft, isScheduled, value]);

  const otherScheduledFacebookLivestreams = useMemo(
    () =>
      scheduledFacebookLivestreams.filter(
        (row) => row.id !== livestreamId && row.status !== 'ended'
      ),
    [livestreamId, scheduledFacebookLivestreams]
  );

  const willUseDeferredFacebookArm = useMemo(() => {
    if (!value || !facebookTargetActive) return false;
    if (isScheduled && isFacebookDeferredArmPending(value)) {
      return true;
    }
    return isDraft && otherScheduledFacebookLivestreams.length > 0;
  }, [facebookTargetActive, isDraft, isScheduled, otherScheduledFacebookLivestreams.length, value]);

  const showAutoStreamPreparationSection = willUseTempStreamKey || willUseDeferredFacebookArm;

  const autoPromoteEnabled = value?.autoPromoteToMainKey !== false;
  const autoPromoteMinutes =
    value?.autoPromoteToMainKeyMinutes ?? DEFAULT_AUTO_PROMOTE_TO_MAIN_KEY_MINUTES;

  const updateAutoPromoteSettings = useCallback(
    (
      patch: Pick<LivestreamEditorValues, 'autoPromoteToMainKey' | 'autoPromoteToMainKeyMinutes'>
    ) => {
      if (!value) return;
      onChange({ ...value, ...patch });
    },
    [onChange, value]
  );

  const handleKeySlotChange = useCallback(
    async (nextSlot: LivestreamKeySlot) => {
      if (!value || !livestreamId || !isScheduled || !value.keySlot) {
        return;
      }
      if (value.keySlot === nextSlot) {
        return;
      }

      const localConflict = findLivestreamKeySlotConflict(
        armedLivestreamsForKeySlot,
        nextSlot,
        livestreamId
      );
      if (localConflict) {
        setKeySlotConflictWarning(livestreamKeySlotConflictWarning(localConflict));
      }

      setKeySlotChanging(true);
      try {
        const response = await fetch(`/api/livestreams/${livestreamId}/key-slot`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keySlot: nextSlot }),
        });
        if (!response.ok) {
          const err = (await response.json().catch(() => null)) as { message?: string } | null;
          toast.error(err?.message ?? 'Failed to change stream key');
          const currentConflict = findLivestreamKeySlotConflict(
            armedLivestreamsForKeySlot,
            value.keySlot,
            livestreamId
          );
          setKeySlotConflictWarning(
            currentConflict ? livestreamKeySlotConflictWarning(currentConflict) : null
          );
          return;
        }

        const payload = (await response.json()) as ApiResponse<Livestream> & {
          meta?: { keySlotConflictWarning?: string };
        };
        const updated = payload.data;
        if (!updated) {
          toast.error('Failed to change stream key');
          return;
        }

        const warning =
          payload.meta?.keySlotConflictWarning ??
          (localConflict ? livestreamKeySlotConflictWarning(localConflict) : null);
        setKeySlotConflictWarning(warning);
        if (warning) {
          toast.warning(warning);
        } else {
          toast.success('Stream key updated');
        }

        onChange({
          ...value,
          keySlot: updated.keySlot,
        });
        await onKeySlotChanged?.();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to change stream key');
      } finally {
        setKeySlotChanging(false);
      }
    },
    [armedLivestreamsForKeySlot, isScheduled, livestreamId, onChange, onKeySlotChanged, value]
  );

  useEffect(() => {
    if (!isScheduled || !value?.keySlot || !livestreamId) {
      setKeySlotConflictWarning(null);
      return;
    }

    const conflict = findLivestreamKeySlotConflict(
      armedLivestreamsForKeySlot,
      value.keySlot,
      livestreamId
    );
    setKeySlotConflictWarning(conflict ? livestreamKeySlotConflictWarning(conflict) : null);
  }, [armedLivestreamsForKeySlot, isScheduled, livestreamId, value?.keySlot]);

  const handleFacebookLivestreamUpdated = useCallback(
    (livestream: Livestream) => {
      if (!value) return;
      onChange({
        ...value,
        status: livestream.status,
        facebookLiveVideoId: livestream.facebookLiveVideoId,
        facebookStreamUrl: livestream.facebookStreamUrl,
      });
      void onFacebookChanged?.();
    },
    [onChange, onFacebookChanged, value]
  );

  const showYouTubeStreamKeyControls =
    isScheduled && Boolean(value?.keySlot) && youtubeTargetActive;
  const showFacebookStreamKeyControls =
    facebookTargetActive &&
    (isScheduled ||
      isLive ||
      (Boolean(value?.facebookLiveVideoId?.trim()) && value?.status === 'ended'));

  const connectionsResolvedSuccessfully = hasLoadedConnections;
  const displayPlatforms = useMemo(() => schedulablePlatforms, [schedulablePlatforms]);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    latestLivestreamIdRef.current = livestreamId;
  }, [livestreamId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setConnectionSnapshots(initialConnectionSnapshots ?? []);
    setHasLoadedConnections(Boolean(initialConnectionsResolved));
  }, [initialConnectionSnapshots, initialConnectionsResolved]);

  useEffect(() => {
    if (!value || hasLoadedConnections) return;

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/platforms/connections', { cache: 'no-store' });
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as ApiResponse<ConnectedAccountPublic[]>;
        if (cancelled) return;
        setConnectionSnapshots(
          toLivestreamConnectionSnapshots(Array.isArray(payload.data) ? payload.data : [])
        );
      } catch {
        if (!cancelled) {
          setConnectionSnapshots([]);
        }
      } finally {
        if (!cancelled) {
          setHasLoadedConnections(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hasLoadedConnections, value]);

  useEffect(() => {
    if (!value || !connectionsResolvedSuccessfully) return;
    if (value.targets.length > 0 || schedulablePlatforms.length === 0) return;

    onChange({
      ...value,
      targets: [...schedulablePlatforms],
    });
  }, [connectionsResolvedSuccessfully, onChange, schedulablePlatforms, value]);

  useEffect(() => {
    if (!value || !connectionsResolvedSuccessfully) return;

    const schedulableSet = new Set(schedulablePlatforms);
    const preservedTargets = new Set(preserveDisabledLivestreamTargets(value.targets));
    const nextTargets = value.targets.filter(
      (platform) => schedulableSet.has(platform) || preservedTargets.has(platform)
    );
    if (nextTargets.length === value.targets.length) return;

    onChange({
      ...value,
      targets: nextTargets,
    });
  }, [connectionsResolvedSuccessfully, onChange, schedulablePlatforms, value]);

  useEffect(() => {
    setTagInput('');
    setFieldErrors(new Set());
    setThumbnailFileName(null);
    setShowMoreExpanded(false);
    setScheduleError(null);
    setIsScheduling(false);
  }, [livestreamId]);

  useEffect(() => {
    const scheduledStartTime = value?.scheduledStartTime;
    const scheduledStartTimeZone = value?.scheduledStartTimeZone;

    if (scheduledStartTime) {
      const tz = scheduledStartTimeZone || getLocalTimeZone();
      const parts = utcIsoToZonedScheduleParts(scheduledStartTime, tz);
      if (parts) {
        setScheduleDate(parts.dateStr);
        setScheduleTime(parts.timeStr);
        setScheduleTimeZone(tz);
      }
    } else {
      const tz = getLocalTimeZone();
      setScheduleDate(getDefaultScheduleDate(tz));
      setScheduleTime('');
      setScheduleTimeZone(tz);
    }
  }, [livestreamId, value?.scheduledStartTime, value?.scheduledStartTimeZone]);

  useEffect(() => {
    if (!livestreamId) {
      setYoutubeLanguages([]);
      setYoutubeCategories([]);
      setYoutubeAccountDefaults(undefined);
      youtubeMetadataLoadedRef.current = { ...EMPTY_YOUTUBE_METADATA_LOADED };
      youtubeDefaultsSeededRef.current = null;
      return;
    }

    youtubeDefaultsSeededRef.current = null;
    youtubeMetadataLoadedRef.current = { ...EMPTY_YOUTUBE_METADATA_LOADED };
    setYoutubeAccountDefaults(undefined);
  }, [livestreamId]);

  useEffect(() => {
    if (!youtubeTargetActive) {
      youtubeDefaultsSeededRef.current = null;
    }
  }, [youtubeTargetActive]);

  useEffect(() => {
    if (!youtubeTargetActive || !livestreamId) {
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
  }, [livestreamId, youtubeTargetActive]);

  const updateYouTubeFields = useCallback(
    (patch: Partial<YouTubeLivestreamFields>) => {
      if (!value) return;
      const current: Record<string, unknown> = { ...(value.platforms.youtube ?? {}) };
      for (const [key, fieldValue] of Object.entries(patch)) {
        if (fieldValue === undefined) {
          delete current[key];
        } else {
          current[key] = fieldValue;
        }
      }
      const next: LivestreamEditorValues = {
        ...value,
        platforms: {
          ...value.platforms,
          youtube:
            Object.keys(current).length > 0 ? (current as YouTubeLivestreamFields) : undefined,
        },
      };
      onChange(next);
    },
    [onChange, value]
  );

  useEffect(() => {
    if (!value?.targets.includes('youtube') || !youtubeAccountDefaults) {
      return;
    }

    const seedKey = `${livestreamId}:${JSON.stringify(youtubeAccountDefaults)}`;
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
  }, [livestreamId, updateYouTubeFields, value, youtubeAccountDefaults]);

  const youtubeMadeForKidsValue = youtubeFields?.madeForKids ?? youtubeAccountDefaults?.madeForKids;
  const youtubeDefaultAudioLanguageValue = resolveYouTubeOptionalFieldValue(
    youtubeFields,
    'defaultAudioLanguage',
    youtubeAccountDefaults?.defaultAudioLanguage
  );
  const youtubeLicenseValue = youtubeFields?.license ?? youtubeAccountDefaults?.license;
  const youtubeEmbeddableValue = youtubeFields?.embeddable ?? youtubeAccountDefaults?.embeddable;
  const youtubeCategoryIdValue = youtubeFields?.categoryId ?? youtubeAccountDefaults?.categoryId;
  const youtubePlaylistId = youtubeFields?.playlistIds?.[0];
  const youtubePlaylistTitle = youtubeFields?.playlistTitles?.[0];
  const youtubeLanguageOptions = useMemo(
    () => youtubeLanguages.map((language) => ({ value: language.id, label: language.name })),
    [youtubeLanguages]
  );
  const youtubeCategoryOptions = useMemo(
    () => youtubeCategories.map((category) => ({ value: category.id, label: category.title })),
    [youtubeCategories]
  );

  const effectiveScheduleTimeZone = scheduleTimeZone || getLocalTimeZone();

  const resolvePersistableTags = useCallback((): string[] => {
    const current = latestValueRef.current ?? value;
    if (!current) return [];
    const parsed = parseSharedTagInput(tagInput);
    const { accepted } = partitionYouTubeCompatibleTags(parsed);
    return accepted.length > 0 ? mergeUniqueTags(current.tags, accepted) : [...current.tags];
  }, [tagInput, value]);

  const buildPersistableValue = useCallback(
    (tagsOverride?: string[]): LivestreamEditorValues | null => {
      if (!value) return null;

      const tags = tagsOverride ?? resolvePersistableTags();
      let next: LivestreamEditorValues = { ...value, tags };

      if (canEditLivestreamSchedule(value.status)) {
        if (scheduleDate && scheduleTime) {
          try {
            const iso = zonedDateTimeToUtcIso(
              scheduleDate,
              scheduleTime,
              effectiveScheduleTimeZone
            );
            next = {
              ...next,
              scheduledStartTime: iso,
              scheduledStartTimeZone: effectiveScheduleTimeZone,
            };
          } catch {
            // Keep the last stored value when the wall-clock trio is invalid.
          }
        } else {
          next = { ...next, scheduledStartTime: undefined, scheduledStartTimeZone: undefined };
        }
      }

      if (next.targets.length === 0 && schedulablePlatforms.length > 0) {
        next = { ...next, targets: [...schedulablePlatforms] };
      }

      if (youtubeAccountDefaults && next.targets.includes('youtube')) {
        const seedPatch = buildYouTubeAccountDefaultsSeedPatch(
          next.platforms.youtube,
          youtubeAccountDefaults
        );
        if (Object.keys(seedPatch).length > 0) {
          next = {
            ...next,
            platforms: {
              ...next.platforms,
              youtube: { ...next.platforms.youtube, ...seedPatch },
            },
          };
        }
      }

      return next;
    },
    [
      effectiveScheduleTimeZone,
      resolvePersistableTags,
      scheduleDate,
      scheduleTime,
      schedulablePlatforms,
      value,
      youtubeAccountDefaults,
    ]
  );

  const fieldBorderClass = useCallback(
    (field: string) =>
      cn(
        'mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground',
        fieldErrors.has(field)
          ? 'border-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-red-500'
          : 'border-border'
      ),
    [fieldErrors]
  );

  const clearFieldError = useCallback((field: string) => {
    setFieldErrors((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  }, []);

  const abortThumbnailUploadFlow = useCallback(() => {
    thumbnailRequestAbortRef.current?.abort();
    thumbnailRequestAbortRef.current = null;
    if (thumbnailXhrRef.current) {
      thumbnailXhrRef.current.abort();
      thumbnailXhrRef.current = null;
    }
  }, []);

  const resetThumbnailUploadUi = useCallback(() => {
    if (!isMountedRef.current) return;
    setThumbnailUploading(false);
    setThumbnailUploadProgress(0);
  }, []);

  useEffect(() => {
    return () => {
      abortThumbnailUploadFlow();
    };
  }, [abortThumbnailUploadFlow]);

  const handleTogglePlatform = (platform: ConnectedAccountPlatform) => {
    if (!value) return;
    const isSelected = value.targets.includes(platform);
    const nextTargets = isSelected
      ? value.targets.filter((entry) => entry !== platform)
      : [...value.targets, platform];
    clearFieldError('targets');
    onChange({ ...value, targets: nextTargets });
  };

  const commitTagsFromInput = useCallback(() => {
    const current = latestValueRef.current ?? value;
    if (!current) return;
    const parsed = parseSharedTagInput(tagInput);
    if (parsed.length === 0) return;

    const { accepted, tooShort } = partitionYouTubeCompatibleTags(parsed);
    if (tooShort.length > 0) {
      toast.error(formatTooShortYouTubeTagMessage(tooShort));
    }
    if (accepted.length > 0) {
      onChange({ ...current, tags: mergeUniqueTags(current.tags, accepted) });
    }
    setTagInput('');
  }, [onChange, tagInput, value]);

  const commitTagsBeforeSave = useCallback((): string[] => {
    const merged = resolvePersistableTags();
    const current = latestValueRef.current ?? value;
    if (!current) return merged;

    const parsed = parseSharedTagInput(tagInput);
    if (parsed.length > 0) {
      const { tooShort } = partitionYouTubeCompatibleTags(parsed);
      if (tooShort.length > 0) {
        toast.error(formatTooShortYouTubeTagMessage(tooShort));
      }
      flushSync(() => {
        onChange({ ...current, tags: merged });
        setTagInput('');
      });
    }
    return merged;
  }, [onChange, resolvePersistableTags, tagInput, value]);

  const validateBeforeSave = useCallback((): { ok: true; tags: string[] } | { ok: false } => {
    if (!value) return { ok: false };
    const tags = commitTagsBeforeSave();
    const errors = new Set<string>();
    if (value.title.trim() === '') {
      errors.add('title');
    }
    if (errors.size > 0) {
      setFieldErrors(errors);
      toast.error('Title is required.');
      const focusId = livestreamFieldFocusId('title');
      if (focusId) {
        requestAnimationFrame(() => {
          document.getElementById(focusId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          document.getElementById(focusId)?.focus();
        });
      }
      return { ok: false };
    }
    setFieldErrors(new Set());
    return { ok: true, tags };
  }, [commitTagsBeforeSave, value]);

  const clearSchedule = () => {
    clearFieldError('scheduleTime');
    clearFieldError('scheduleDate');
    clearFieldError('scheduledStartTime');
    const tz = getLocalTimeZone();
    setScheduleDate(getDefaultScheduleDate(tz));
    setScheduleTime('');
    setScheduleTimeZone(tz);
  };

  const resolvedScheduledStartTimeIso = useMemo((): string | null => {
    if (scheduleDate && scheduleTime) {
      try {
        return zonedDateTimeToUtcIso(scheduleDate, scheduleTime, effectiveScheduleTimeZone);
      } catch {
        return null;
      }
    }
    return null;
  }, [effectiveScheduleTimeZone, scheduleDate, scheduleTime]);

  const schedulePastWarning =
    isScheduleEditable &&
    resolvedScheduledStartTimeIso !== null &&
    isPublishAtInPast(resolvedScheduledStartTimeIso);
  const scheduleValidationMessage =
    isScheduleEditable && resolvedScheduledStartTimeIso !== null
      ? validateSchedulePublishAtIso(resolvedScheduledStartTimeIso)
      : undefined;

  const validateBeforeSchedule = useCallback((): { ok: true; tags: string[] } | { ok: false } => {
    if (!value) return { ok: false };
    const tags = commitTagsBeforeSave();
    const errors = new Set<string>();

    if (value.title.trim() === '') {
      errors.add('title');
    }

    if (!scheduleTime.trim()) {
      errors.add('scheduleTime');
    } else if (!scheduleDate.trim()) {
      errors.add('scheduleDate');
    } else if (!resolvedScheduledStartTimeIso) {
      errors.add('scheduledStartTime');
    } else if (scheduleValidationMessage) {
      errors.add('scheduledStartTime');
    }

    const effectiveTargets =
      value.targets.length > 0
        ? value.targets
        : schedulablePlatforms.length > 0
          ? [...schedulablePlatforms]
          : [];
    const hasSchedulableTarget = effectiveTargets.some((platform) =>
      schedulablePlatforms.includes(platform)
    );
    if (schedulablePlatforms.length > 0 && !hasSchedulableTarget) {
      errors.add('targets');
    }

    if (willUseDeferredFacebookArm && !autoPromoteEnabled) {
      errors.add('autoPromoteToMainKey');
    }

    if (errors.size > 0) {
      setFieldErrors(errors);
      if (errors.has('title') && errors.size === 1) {
        toast.error('Title is required.');
      } else if (errors.has('scheduleTime') && errors.size === 1) {
        toast.error('Choose a scheduled start time before scheduling.');
      } else if (errors.has('scheduleDate') && errors.size === 1) {
        toast.error('Choose a scheduled start date before scheduling.');
      } else if (errors.has('scheduledStartTime') && errors.size === 1) {
        toast.error(scheduleValidationMessage ?? 'Choose a valid scheduled start date and time.');
      } else if (errors.has('targets') && errors.size === 1) {
        toast.error('Select at least one connected platform before scheduling.');
      } else if (errors.has('autoPromoteToMainKey') && errors.size === 1) {
        toast.error(facebookDeferredArmDisabledMessage());
      } else {
        toast.error('Fill in required fields before scheduling.');
      }

      const firstField = LIVESTREAM_SCHEDULE_FIELD_ORDER.find((field) => errors.has(field));
      if (firstField) {
        const focusId = livestreamFieldFocusId(firstField);
        if (focusId) {
          requestAnimationFrame(() => {
            document
              .getElementById(focusId)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            document.getElementById(focusId)?.focus();
          });
        }
      }
      return { ok: false };
    }

    setFieldErrors(new Set());
    return { ok: true, tags };
  }, [
    autoPromoteEnabled,
    commitTagsBeforeSave,
    resolvedScheduledStartTimeIso,
    scheduleDate,
    scheduleTime,
    scheduleValidationMessage,
    schedulablePlatforms,
    value,
    willUseDeferredFacebookArm,
  ]);

  const handleThumbnailFile = async (file: File) => {
    if (!value || !livestreamId || !isMetadataEditable) return;
    const requestLivestreamId = livestreamId;
    const ac = new AbortController();
    abortThumbnailUploadFlow();
    thumbnailRequestAbortRef.current = ac;
    const isCancelled = () =>
      ac.signal.aborted || latestLivestreamIdRef.current !== requestLivestreamId;
    const canUpdateThumbnailUi = () => isMountedRef.current && !isCancelled();

    const rejectThumbnailSelection = (message: string) => {
      toast.error(message);
      thumbnailRequestAbortRef.current = null;
      if (thumbnailInputRef.current) {
        thumbnailInputRef.current.value = '';
      }
      setThumbnailFileName(null);
    };

    if (file.size > MAX_DRAFT_THUMBNAIL_BYTES) {
      rejectThumbnailSelection(draftThumbnailMaxSizeExceededMessage());
      return;
    }
    if (!isAllowedDraftThumbnailContentType(file.type)) {
      rejectThumbnailSelection(DRAFT_THUMBNAIL_DISALLOWED_TYPE_MESSAGE);
      return;
    }

    setThumbnailFileName(file.name);
    setThumbnailUploading(true);
    setThumbnailUploadProgress(0);

    try {
      const presignRes = await fetch(`/api/livestreams/${livestreamId}/thumbnail/presign`, {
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

      const completeRes = await fetch(`/api/livestreams/${livestreamId}/thumbnail/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingKey }),
        signal: ac.signal,
      });
      if (isCancelled()) return;
      if (!completeRes.ok) {
        const err = (await completeRes.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message ?? 'Failed to finalize thumbnail');
      }
      const payload = (await completeRes.json()) as ApiResponse<
        Livestream & { thumbnailPreviewUrl?: string }
      >;
      // The thumbnail is already persisted (and synced to YouTube when scheduled), so refresh the
      // list now rather than waiting for Save, which the user may skip by cancelling.
      void onThumbnailChanged?.();
      const latest = latestValueRef.current ?? value;
      if (!latest || isCancelled()) return;
      const updated = payload.data;
      onChange({
        ...latest,
        thumbnailR2Key: updated?.thumbnailR2Key,
        thumbnailContentType: updated?.thumbnailContentType,
        thumbnailPreviewUrl: updated?.thumbnailPreviewUrl ?? latest.thumbnailPreviewUrl,
        platforms: updated?.platforms ?? latest.platforms,
      });
      toast.success(isDraft ? 'Thumbnail uploaded' : 'Thumbnail updated on YouTube');
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === 'THUMBNAIL_UPLOAD_ABORTED' || error.name === 'AbortError')
      ) {
        return;
      }
      toast.error(error instanceof Error ? error.message : 'Thumbnail upload failed');
    } finally {
      const supersededByNewUpload =
        thumbnailRequestAbortRef.current !== ac && thumbnailRequestAbortRef.current !== null;
      if (thumbnailRequestAbortRef.current === ac) {
        thumbnailRequestAbortRef.current = null;
      }
      thumbnailXhrRef.current = null;
      if (!supersededByNewUpload) {
        resetThumbnailUploadUi();
      }
    }
  };

  const handleRemoveThumbnail = async () => {
    if (!value || !livestreamId || !isDraft) return;
    setThumbnailUploading(true);
    try {
      const response = await fetch(`/api/livestreams/${livestreamId}/thumbnail`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message ?? 'Failed to remove thumbnail');
      }
      void onThumbnailChanged?.();
      const latest = latestValueRef.current ?? value;
      if (!latest) return;
      onChange({
        ...latest,
        thumbnailR2Key: undefined,
        thumbnailContentType: undefined,
        thumbnailPreviewUrl: undefined,
      });
      setThumbnailFileName(null);
      if (thumbnailInputRef.current) {
        thumbnailInputRef.current.value = '';
      }
      toast.success('Thumbnail removed');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to remove thumbnail');
    } finally {
      resetThumbnailUploadUi();
    }
  };

  const handleScheduleLivestream = useCallback(async () => {
    if (!value || !isDraft) return;

    setScheduleError(null);
    const validation = validateBeforeSchedule();
    if (!validation.ok) {
      return;
    }

    const persistable = buildPersistableValue(validation.tags);
    if (!persistable) return;

    const scheduledStartTime = persistable.scheduledStartTime ?? null;
    if (!scheduledStartTime) {
      return;
    }

    if (schedulablePlatforms.length === 0) {
      setScheduleError(
        youtubeConnection && !isFacebookLivestreamSchedulable(facebookConnection)
          ? 'Add a YouTube stream key on the Connections page before scheduling.'
          : isFacebookLivestreamSchedulingEnabled() &&
              facebookConnection &&
              !isYouTubeLivestreamSchedulable(youtubeConnection)
            ? 'Connect a Facebook Page on the Connections page before scheduling.'
            : isFacebookLivestreamSchedulingEnabled()
              ? 'Connect YouTube or Facebook on the Connections page before scheduling.'
              : 'Connect YouTube on the Connections page before scheduling.'
      );
      return;
    }

    setIsScheduling(true);

    try {
      const saveResult = await onSave({
        closeAfterSave: false,
        suppressErrorToast: true,
        values: persistable,
      });
      if (!saveResult.saved) {
        setScheduleError('Save your changes before scheduling this livestream.');
        return;
      }

      const targetId = saveResult.livestreamId ?? value.id;
      if (!targetId) {
        setScheduleError('Save your changes before scheduling this livestream.');
        return;
      }

      const response = await fetch(`/api/livestreams/${targetId}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledStartTime }),
      });

      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { message?: string } | null;
        setScheduleError(err?.message ?? 'Failed to schedule livestream.');
        return;
      }

      const payload = (await response.json()) as ApiResponse<Livestream>;
      toast.success('Livestream scheduled');
      await onScheduled?.();
      onClose();
    } catch (error) {
      console.error('Failed to schedule livestream.', error);
      setScheduleError(error instanceof Error ? error.message : 'Failed to schedule livestream.');
    } finally {
      setIsScheduling(false);
    }
  }, [
    buildPersistableValue,
    isDraft,
    onClose,
    onSave,
    onScheduled,
    schedulablePlatforms,
    validateBeforeSchedule,
    value,
    youtubeConnection,
    facebookConnection,
  ]);

  const handleConnectNavigation = useCallback(async () => {
    if (!value || thumbnailUploading || isScheduling) return;

    const isCreateLivestreamEmptyForConnect =
      mode === 'create' &&
      value.title.trim() === '' &&
      value.description.trim() === '' &&
      value.tags.length === 0 &&
      tagInput.trim() === '' &&
      !(value.thumbnailR2Key || value.thumbnailPreviewUrl) &&
      !value.scheduledStartTime;

    commitTagsBeforeSave();

    if (isCreateLivestreamEmptyForConnect) {
      onClose();
      router.push('/profile/connections');
      return;
    }

    const persistable = buildPersistableValue();
    if (!persistable) return;

    const result = await onSave({ closeAfterSave: false, values: persistable });
    if (result.saved) {
      router.push('/profile/connections');
    }
  }, [
    buildPersistableValue,
    commitTagsBeforeSave,
    isScheduling,
    mode,
    onClose,
    onSave,
    router,
    tagInput,
    thumbnailUploading,
    value,
  ]);

  const handleConnectClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void handleConnectNavigation();
  };

  const handleClose = () => {
    if (thumbnailUploading || isScheduling) return;
    abortThumbnailUploadFlow();
    onClose();
  };

  const handleDeleteLivestream = async () => {
    if (!value?.id || !onDelete) return;
    setIsDeleting(true);
    try {
      const deleted = await onDelete(value.id);
      if (deleted) {
        setShowDeleteConfirm(false);
        onClose();
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const canSave =
    Boolean(value) &&
    isMetadataEditable &&
    value.title.trim() !== '' &&
    !thumbnailUploading &&
    !isScheduling;

  const sharedThumbnailSelectionLabel =
    thumbnailFileName ??
    (value?.thumbnailR2Key || value?.thumbnailPreviewUrl ? 'Current thumbnail' : 'No file chosen');

  const deleteAriaLabel = isDraft ? 'Delete livestream draft' : 'Delete livestream';
  const deleteDialogTitle = isDraft ? 'Delete livestream draft?' : 'Delete livestream?';
  const deleteDialogDescription = isDraft
    ? 'This will permanently delete this livestream draft and cannot be undone.'
    : 'This will permanently delete this livestream and cannot be undone.';
  const deleteActionLabel = isDraft ? 'Delete draft' : 'Delete livestream';

  return (
    <Dialog
      open={value !== null}
      onOpenChange={(open) => {
        if (!open) {
          if (thumbnailUploading) return;
          abortThumbnailUploadFlow();
          handleClose();
        }
      }}
    >
      <DialogContent
        className="flex max-h-[90vh] w-full max-w-2xl flex-col p-0 sm:max-w-2xl"
        onInteractOutside={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
      >
        <DialogHeader className="px-6 pt-6">
          <DialogTitle>{mode === 'edit' ? 'Edit livestream' : 'Livestream details'}</DialogTitle>
          <DialogDescription>
            {isScheduleEditable
              ? 'Configure metadata and your intended start time before scheduling on YouTube.'
              : 'Update metadata and thumbnail. Schedule, stream key, and platform targets are locked.'}
          </DialogDescription>
        </DialogHeader>

        {value ? (
          <div className="flex-1 space-y-6 overflow-y-auto px-6 pb-4">
            {showYouTubeStreamKeyControls || showFacebookStreamKeyControls ? (
              <section
                className={`grid gap-4 ${showYouTubeStreamKeyControls && showFacebookStreamKeyControls ? 'lg:grid-cols-2' : 'grid-cols-1'}`}
              >
                {showYouTubeStreamKeyControls ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="livestream-key-slot"
                          className="text-sm font-semibold text-foreground"
                        >
                          YouTube stream key
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Switch between your main and temporary YouTube stream keys.
                        </p>
                      </div>
                      <Select
                        value={value.keySlot}
                        onValueChange={(next) =>
                          void handleKeySlotChange(next as LivestreamKeySlot)
                        }
                        disabled={keySlotChanging}
                      >
                        <SelectTrigger id="livestream-key-slot" className="w-[200px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="main">Main stream key</SelectItem>
                          <SelectItem
                            value="temp"
                            disabled={youtubeConnection?.hasYoutubeTempStreamKey !== true}
                          >
                            Temporary stream key
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {keySlotChanging ? (
                      <p className="text-xs text-muted-foreground">Updating stream key…</p>
                    ) : null}
                    {keySlotConflictWarning ? (
                      <p
                        className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                        role="status"
                      >
                        {keySlotConflictWarning}
                      </p>
                    ) : null}
                    {youtubeConnection?.hasYoutubeTempStreamKey !== true ? (
                      <p className="text-xs text-muted-foreground">
                        Add a temporary stream key on{' '}
                        <Link href="/profile/connections" className="underline underline-offset-2">
                          Connections
                        </Link>{' '}
                        to use the temporary key slot.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {showFacebookStreamKeyControls && livestreamId ? (
                  <FacebookStreamKeyButton
                    livestreamId={livestreamId}
                    status={value.status}
                    facebookLiveVideoId={value.facebookLiveVideoId}
                    facebookStreamUrl={value.facebookStreamUrl}
                    isDeferredPending={isFacebookDeferredArmPending(value)}
                    preparationMinutes={autoPromoteMinutes}
                    onLivestreamUpdated={handleFacebookLivestreamUpdated}
                  />
                ) : null}
              </section>
            ) : null}
            {showAutoStreamPreparationSection ? (
              <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-foreground">
                    Automatic stream preparation
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {willUseTempStreamKey && willUseDeferredFacebookArm
                      ? isDraft
                        ? 'This livestream will use the temporary YouTube stream key and wait to create its Facebook stream key until the active streams finish.'
                        : 'Prepare the active YouTube and Facebook streams before your broadcast starts.'
                      : willUseDeferredFacebookArm
                        ? isDraft
                          ? 'Another Facebook livestream is already scheduled. This one will receive its stream key automatically before start, after the earlier stream ends.'
                          : 'Your Facebook stream key will be created automatically before start, after the earlier scheduled Facebook livestream ends.'
                        : isDraft
                          ? 'This livestream will use the temporary YouTube stream key until the main key is free.'
                          : 'Switch to the main YouTube stream key before your broadcast starts.'}
                  </p>
                </div>
                <label className="flex items-start gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={autoPromoteEnabled}
                    disabled={!isScheduleEditable}
                    onChange={(event) =>
                      updateAutoPromoteSettings({ autoPromoteToMainKey: event.target.checked })
                    }
                  />
                  <span>
                    {willUseTempStreamKey && willUseDeferredFacebookArm
                      ? 'Automatically prepare the active stream before start'
                      : willUseDeferredFacebookArm
                        ? 'Automatically create the Facebook stream key before start'
                        : 'Automatically switch to the main YouTube stream key before start'}
                  </span>
                </label>
                {autoPromoteEnabled ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <label
                      htmlFor="livestream-auto-promote-minutes"
                      className="text-sm text-muted-foreground"
                    >
                      Preparation timing
                    </label>
                    <Select
                      value={String(autoPromoteMinutes)}
                      onValueChange={(next) =>
                        updateAutoPromoteSettings({
                          autoPromoteToMainKeyMinutes: Number.parseInt(next, 10),
                        })
                      }
                      disabled={!isScheduleEditable}
                    >
                      <SelectTrigger id="livestream-auto-promote-minutes" className="w-[240px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {AUTO_PROMOTE_TO_MAIN_KEY_MINUTE_OPTIONS.map((minutes) => (
                          <SelectItem key={minutes} value={String(minutes)}>
                            {formatAutoPromoteToMainKeyMinutesLabel(minutes)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : willUseDeferredFacebookArm ? (
                  <p
                    className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                    role="status"
                  >
                    Do not schedule this Facebook livestream while automatic preparation is off.
                    Only one Facebook stream can be prepared at a time; without automatic
                    preparation, additional Facebook livestreams will never receive a stream key.
                  </p>
                ) : null}
              </section>
            ) : null}
            {connectionsResolvedSuccessfully && schedulablePlatforms.length === 0 ? (
              <div
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 dark:border-red-900/60 dark:bg-red-950/30"
                role="status"
              >
                <p className="text-sm text-red-600 dark:text-red-400">
                  {youtubeConnection && isYouTubeLivestreamSchedulable(youtubeConnection) ? (
                    <>
                      Add a YouTube stream key on the{' '}
                      <Link href="/profile/connections" className="underline underline-offset-2">
                        Connections
                      </Link>{' '}
                      page before you can schedule a livestream.
                    </>
                  ) : isFacebookLivestreamSchedulingEnabled() && facebookConnection ? (
                    <>
                      Connect a Facebook Page on the{' '}
                      <Link href="/profile/connections" className="underline underline-offset-2">
                        Connections
                      </Link>{' '}
                      page before you can schedule a Facebook livestream.
                    </>
                  ) : (
                    <>
                      No connected platforms found.{' '}
                      <Link href="/profile/connections" className="underline underline-offset-2">
                        Go to Connections
                      </Link>{' '}
                      to connect YouTube
                      {isFacebookLivestreamSchedulingEnabled() ? ' or Facebook' : ''}.
                    </>
                  )}
                </p>
              </div>
            ) : null}
            <section id="livestream-platforms" tabIndex={-1} className="space-y-2 outline-none">
              <h3 className="text-sm font-semibold text-foreground">Platforms</h3>
              {displayPlatforms.length > 0 ? (
                <LivestreamPlatformToggles
                  availablePlatforms={displayPlatforms}
                  selectedPlatforms={value.targets}
                  connectedPlatforms={schedulablePlatforms}
                  connectionsResolved={connectionsResolvedSuccessfully}
                  targetsLocked={!isScheduleEditable}
                  onToggle={handleTogglePlatform}
                  onConnectClick={() => {
                    void handleConnectNavigation();
                  }}
                />
              ) : connectionsResolvedSuccessfully ? (
                <p className="text-xs text-muted-foreground">
                  Platforms appear here after YouTube
                  {isFacebookLivestreamSchedulingEnabled() ? ' or Facebook' : ''} is connected and
                  ready to schedule.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Loading connected platforms…</p>
              )}
              {fieldErrors.has('targets') ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Select YouTube before scheduling.
                </p>
              ) : null}
              {schedulablePlatforms.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Don&apos;t see a specific platform?{' '}
                  <Link
                    href="/profile/connections"
                    className="underline underline-offset-2"
                    onClick={handleConnectClick}
                  >
                    Manage connections
                  </Link>
                </p>
              ) : null}
            </section>

            <section className="space-y-4 rounded-lg border border-border bg-background p-4">
              <div>
                <label htmlFor="livestream-title" className="text-sm font-medium text-foreground">
                  Title
                  <RequiredFieldMarker />
                </label>
                <input
                  id="livestream-title"
                  value={value.title}
                  required
                  disabled={!isMetadataEditable}
                  maxLength={MAX_DRAFT_TITLE_LENGTH}
                  onChange={(event) => {
                    clearFieldError('title');
                    onChange({ ...value, title: event.target.value });
                  }}
                  aria-invalid={fieldErrors.has('title')}
                  className={fieldBorderClass('title')}
                />
              </div>

              <div>
                <label
                  htmlFor="livestream-description"
                  className="text-sm font-medium text-foreground"
                >
                  Description
                </label>
                <Textarea
                  id="livestream-description"
                  value={value.description}
                  disabled={!isMetadataEditable}
                  rows={4}
                  onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
                    onChange({ ...value, description: event.target.value });
                  }}
                  className={cn(fieldBorderClass('description'), 'mt-1 min-h-24')}
                />
              </div>

              <div>
                <label htmlFor="livestream-tags" className="text-sm font-medium text-foreground">
                  Tags
                </label>
                <div
                  className={cn(
                    'mt-1 rounded-md border bg-background px-2 py-2',
                    fieldErrors.has('tags') ? 'border-red-600 dark:border-red-500' : 'border-border'
                  )}
                >
                  <div className="mb-2 flex flex-wrap gap-2">
                    {value.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
                      >
                        {tag}
                        {isMetadataEditable ? (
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
                        ) : null}
                      </span>
                    ))}
                  </div>
                  <input
                    id="livestream-tags"
                    value={tagInput}
                    disabled={!isMetadataEditable}
                    onChange={(event) => setTagInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ',') {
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
                    placeholder="Type a tag and press Enter or comma"
                    className="block w-full border-0 bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-60"
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Press Enter or comma to add tags. Each tag must be at least 2 characters.
                </p>
              </div>

              <div>
                <label
                  htmlFor="livestream-visibility"
                  className="text-sm font-medium text-foreground"
                >
                  Visibility
                </label>
                <Select
                  value={value.visibility}
                  disabled={!isMetadataEditable}
                  onValueChange={(next) => {
                    onChange({ ...value, visibility: next as PlatformUploadVisibility });
                  }}
                >
                  <SelectTrigger
                    id="livestream-visibility"
                    aria-required
                    className={cn(
                      fieldBorderClass('visibility'),
                      'flex h-10 items-center justify-between text-left'
                    )}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRAFT_VISIBILITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </section>

            <fieldset
              disabled={!isScheduleEditable}
              className="space-y-3 rounded-lg border border-border bg-background p-4"
            >
              <div>
                <p className="text-sm font-medium text-foreground">
                  Scheduled start
                  <RequiredFieldMarker />
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                <ScheduleDateTimeFields
                  platform="youtube"
                  dateId="livestream-schedule-date"
                  timeId="livestream-schedule-time"
                  dateStr={scheduleDate}
                  timeStr={scheduleTime}
                  disabled={!isScheduleEditable}
                  dateInvalid={
                    fieldErrors.has('scheduleDate') || fieldErrors.has('scheduledStartTime')
                  }
                  timeInvalid={
                    fieldErrors.has('scheduleTime') || fieldErrors.has('scheduledStartTime')
                  }
                  dateClassName={
                    fieldErrors.has('scheduleDate') || fieldErrors.has('scheduledStartTime')
                      ? 'border-red-600 focus-visible:ring-red-600 dark:border-red-500'
                      : undefined
                  }
                  timeClassName={
                    fieldErrors.has('scheduleTime') || fieldErrors.has('scheduledStartTime')
                      ? 'border-red-600 focus-visible:ring-red-600 dark:border-red-500'
                      : undefined
                  }
                  onDateChange={(nextDate) => {
                    clearFieldError('scheduleDate');
                    clearFieldError('scheduledStartTime');
                    setScheduleDate(nextDate);
                  }}
                  onTimeChange={(nextTime) => {
                    clearFieldError('scheduleTime');
                    clearFieldError('scheduledStartTime');
                    setScheduleTime(nextTime);
                  }}
                />
                <div className="min-w-0">
                  <label
                    htmlFor="livestream-schedule-timezone"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Timezone
                  </label>
                  <YouTubeTimezoneSelect
                    id="livestream-schedule-timezone"
                    value={effectiveScheduleTimeZone}
                    options={supportedTimeZones}
                    onValueChange={(next) => {
                      clearFieldError('scheduledStartTime');
                      setScheduleTimeZone(next);
                    }}
                    className="mt-1 w-full rounded-md border border-border bg-background px-3"
                  />
                </div>
              </div>
              {fieldErrors.has('scheduleTime') ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Choose a scheduled start time.
                </p>
              ) : fieldErrors.has('scheduleDate') ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Choose a scheduled start date.
                </p>
              ) : fieldErrors.has('scheduledStartTime') ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  Choose a valid scheduled start date and time.
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                {isScheduleEditable ? (
                  <button
                    type="button"
                    onClick={clearSchedule}
                    className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Clear schedule
                  </button>
                ) : null}
                {isScheduleEditable ? (
                  scheduleValidationMessage ? (
                    <p className="text-sm text-red-600 dark:text-red-400">
                      {scheduleValidationMessage}
                    </p>
                  ) : schedulePastWarning ? (
                    <p className="text-sm text-amber-600 dark:text-amber-400">
                      Scheduled time is in the past.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Must be at least 10 minutes and at most {getScheduleMaxLeadLabel('youtube')}{' '}
                      from now.
                    </p>
                  )
                ) : !isScheduleEditable ? (
                  <p className="text-xs text-muted-foreground">
                    Scheduled start cannot be changed after the broadcast has started.
                  </p>
                ) : null}
              </div>
            </fieldset>

            {youtubeTargetActive ? (
              <section className="space-y-2 rounded-lg border border-border bg-background p-4">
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
                    <fieldset
                      disabled={!isMetadataEditable}
                      className="space-y-6 rounded-lg border border-border bg-muted/20 p-3"
                    >
                      <div>
                        <label
                          htmlFor="livestream-youtube-category"
                          className="text-sm font-medium text-foreground"
                        >
                          Category
                        </label>
                        <SearchableSelect
                          id="livestream-youtube-category"
                          value={youtubeCategoryIdValue}
                          placeholder="Select category"
                          options={youtubeCategoryOptions}
                          onValueChange={(next) =>
                            updateYouTubeFields({ categoryId: next ?? undefined })
                          }
                          className={fieldBorderClass('youtube.categoryId')}
                        />
                      </div>

                      <div>
                        {isDraft ? (
                          <>
                            <label
                              htmlFor="livestream-youtube-playlist"
                              className="text-sm font-medium text-foreground"
                            >
                              Playlist
                            </label>
                            <YouTubePlaylistCombobox
                              id="livestream-youtube-playlist"
                              playlistId={youtubePlaylistId}
                              playlistTitle={youtubePlaylistTitle}
                              onPlaylistChange={(next) => {
                                updateYouTubeFields({
                                  playlistIds: next.playlistId ? [next.playlistId] : [],
                                  playlistTitles: next.playlistTitle ? [next.playlistTitle] : [],
                                });
                              }}
                              className={fieldBorderClass('youtube.playlistIds')}
                            />
                          </>
                        ) : isScheduled || value?.status === 'live' ? (
                          <p className="text-xs text-muted-foreground">
                            Playlist can only be set before scheduling. After that, change it in
                            YouTube Studio.
                          </p>
                        ) : null}
                      </div>

                      <fieldset className="space-y-2">
                        <legend className="text-sm font-medium text-foreground">Audience</legend>
                        <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                          <input
                            type="radio"
                            name="livestream-youtube-made-for-kids"
                            className="mt-1"
                            checked={youtubeMadeForKidsValue === true}
                            onChange={() => updateYouTubeFields({ madeForKids: true })}
                          />
                          <span>Yes, it&apos;s made for kids.</span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-2 text-sm text-foreground">
                          <input
                            type="radio"
                            name="livestream-youtube-made-for-kids"
                            className="mt-1"
                            checked={youtubeMadeForKidsValue === false}
                            onChange={() => updateYouTubeFields({ madeForKids: false })}
                          />
                          <span>No, it&apos;s not made for kids.</span>
                        </label>
                      </fieldset>

                      <div className="space-y-3">
                        <p className="text-sm font-medium text-foreground">Stream language</p>
                        <SearchableSelect
                          id="livestream-youtube-stream-language"
                          value={youtubeDefaultAudioLanguageValue}
                          placeholder="Select stream language"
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
                              license: next as YouTubeLivestreamFields['license'],
                            })
                          }
                        >
                          <SelectTrigger
                            id="livestream-youtube-license"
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
                            onChange={(event) =>
                              updateYouTubeFields({ embeddable: event.target.checked })
                            }
                          />
                          <span>Allow embedding</span>
                        </label>
                      </div>
                    </fieldset>
                  ) : null}
                </div>
              </section>
            ) : null}

            <section className="space-y-3 rounded-lg border border-border bg-background p-4">
              <div>
                <p className="text-sm font-medium text-foreground">Thumbnail</p>
                <p className="text-xs text-muted-foreground">
                  {isDraft
                    ? `JPG or PNG, up to ${MAX_DRAFT_THUMBNAIL_BYTES / (1024 * 1024)} MB.`
                    : isMetadataEditable
                      ? 'Upload a new image to replace the YouTube thumbnail. JPG or PNG only.'
                      : 'Thumbnail is managed on YouTube after the broadcast has ended.'}
                </p>
              </div>
              {value.thumbnailPreviewUrl ? (
                <div className="relative inline-block max-w-full">
                  <Image
                    src={value.thumbnailPreviewUrl}
                    alt="Livestream thumbnail preview"
                    width={800}
                    height={450}
                    unoptimized
                    className="max-h-40 max-w-full rounded-md border border-border object-contain"
                  />
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="livestream-thumbnail-file" className="sr-only">
                  Choose thumbnail image
                </label>
                <input
                  id="livestream-thumbnail-file"
                  ref={thumbnailInputRef}
                  type="file"
                  accept={DRAFT_THUMBNAIL_INPUT_ACCEPT}
                  className="hidden"
                  disabled={!isMetadataEditable || thumbnailUploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      void handleThumbnailFile(file);
                    }
                  }}
                />
                {isMetadataEditable ? (
                  <>
                    <button
                      type="button"
                      disabled={thumbnailUploading}
                      onClick={() => thumbnailInputRef.current?.click()}
                      className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                    >
                      {isDraft ? 'Choose file' : 'Change thumbnail'}
                    </button>
                    <span className="max-w-full truncate text-xs text-muted-foreground">
                      {sharedThumbnailSelectionLabel}
                    </span>
                    {isDraft && (value.thumbnailR2Key || value.thumbnailPreviewUrl) ? (
                      <button
                        type="button"
                        disabled={thumbnailUploading}
                        onClick={() => {
                          void handleRemoveThumbnail();
                        }}
                        className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
                      >
                        Remove
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
              {thumbnailUploading ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Uploading thumbnail…</span>
                    <span>{thumbnailUploadProgress}%</span>
                  </div>
                  <Progress value={thumbnailUploadProgress} className="h-2" />
                </div>
              ) : null}
            </section>

            {scheduleError && !isMinSmViewport ? (
              <div className="pb-2">
                <LivestreamScheduleInlineError message={scheduleError} />
              </div>
            ) : null}

            {!isMinSmViewport ? (
              <DialogFooter className="mt-3 -mx-6 flex-col gap-2 border-t border-border bg-background px-6 pb-4 pt-3">
                <div className="flex w-full items-center gap-2">
                  {mode === 'edit' && onDelete && value ? (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      disabled={isScheduling || isDeleting}
                      className="inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-background p-2 text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                      aria-label={deleteAriaLabel}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={isScheduling}
                    className="min-w-0 flex-1 rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </div>
                {isMetadataEditable ? (
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleError(null);
                      const validation = validateBeforeSave();
                      if (!validation.ok) return;
                      const persistable = buildPersistableValue(validation.tags);
                      if (!persistable) return;
                      void (async () => {
                        try {
                          const result = await onSave({
                            closeAfterSave: true,
                            values: persistable,
                          });
                          if (result.message) toast.success(result.message);
                        } catch (error) {
                          console.error('Failed to save livestream.', error);
                        }
                      })();
                    }}
                    disabled={!canSave || isSaving || isScheduling}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
                  >
                    {isSaving ? 'Saving…' : 'Save'}
                  </button>
                ) : null}
                {isDraft ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleScheduleLivestream();
                    }}
                    disabled={thumbnailUploading || isSaving || isScheduling}
                    className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                  >
                    {isScheduling ? 'Scheduling…' : 'Schedule livestream'}
                  </button>
                ) : null}
              </DialogFooter>
            ) : null}
          </div>
        ) : null}

        {scheduleError && isMinSmViewport ? (
          <div className="px-6 pb-2">
            <LivestreamScheduleInlineError message={scheduleError} />
          </div>
        ) : null}

        {isMinSmViewport ? (
          <DialogFooter className="mt-3 shrink-0 flex flex-col gap-2 border-t border-border bg-background px-6 pb-6 pt-3 sm:flex-row sm:justify-end">
            {mode === 'edit' && onDelete && value ? (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                disabled={isScheduling || isDeleting}
                className="inline-flex w-auto items-center justify-center rounded-md border border-border bg-background p-2 text-foreground transition-colors hover:bg-muted disabled:opacity-60 sm:mr-auto"
                aria-label={deleteAriaLabel}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleClose}
              disabled={isScheduling}
              className="rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-60"
            >
              Cancel
            </button>
            {isMetadataEditable ? (
              <button
                type="button"
                onClick={() => {
                  setScheduleError(null);
                  const validation = validateBeforeSave();
                  if (!validation.ok) return;
                  const persistable = buildPersistableValue(validation.tags);
                  if (!persistable) return;
                  void (async () => {
                    try {
                      const result = await onSave({
                        closeAfterSave: true,
                        values: persistable,
                      });
                      if (result.message) toast.success(result.message);
                    } catch (error) {
                      console.error('Failed to save livestream.', error);
                    }
                  })();
                }}
                disabled={!canSave || isSaving || isScheduling}
                className="rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
              >
                {isSaving ? 'Saving…' : 'Save'}
              </button>
            ) : null}
            {isDraft ? (
              <button
                type="button"
                onClick={() => {
                  void handleScheduleLivestream();
                }}
                disabled={thumbnailUploading || isSaving || isScheduling}
                className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
              >
                {isScheduling ? 'Scheduling…' : 'Schedule livestream'}
              </button>
            ) : null}
          </DialogFooter>
        ) : null}
      </DialogContent>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteDialogTitle}</AlertDialogTitle>
            <AlertDialogDescription>{deleteDialogDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteLivestream();
              }}
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={isDeleting}
            >
              {isDeleting ? 'Deleting…' : deleteActionLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

/**
 * Maps a persisted livestream row to editor values.
 * @param livestream - Livestream from the API.
 * @returns Values for {@link LivestreamMetadataModal}.
 */
export function createLivestreamEditorValues(livestream: Livestream): LivestreamEditorValues {
  return {
    id: livestream.id,
    status: livestream.status,
    title: livestream.title,
    description: livestream.description,
    tags: [...livestream.tags],
    visibility: livestream.visibility,
    targets: [...livestream.targets],
    platforms: livestream.platforms ?? {},
    ...(livestream.scheduledStartTime ? { scheduledStartTime: livestream.scheduledStartTime } : {}),
    ...(livestream.scheduledStartTimeZone
      ? { scheduledStartTimeZone: livestream.scheduledStartTimeZone }
      : {}),
    ...(livestream.thumbnailR2Key ? { thumbnailR2Key: livestream.thumbnailR2Key } : {}),
    ...(livestream.thumbnailContentType
      ? { thumbnailContentType: livestream.thumbnailContentType }
      : {}),
    ...(livestream.thumbnailPreviewUrl
      ? { thumbnailPreviewUrl: livestream.thumbnailPreviewUrl }
      : {}),
    ...(livestream.keySlot ? { keySlot: livestream.keySlot } : {}),
    ...(livestream.keySwapPromotedAt ? { keySwapPromotedAt: livestream.keySwapPromotedAt } : {}),
    ...(livestream.autoPromoteToMainKey === true || livestream.autoPromoteToMainKey === false
      ? { autoPromoteToMainKey: livestream.autoPromoteToMainKey }
      : {}),
    ...(livestream.autoPromoteToMainKeyMinutes != null
      ? { autoPromoteToMainKeyMinutes: livestream.autoPromoteToMainKeyMinutes }
      : {}),
    ...(livestream.facebookLiveVideoId
      ? { facebookLiveVideoId: livestream.facebookLiveVideoId }
      : {}),
    ...(livestream.facebookStreamUrl ? { facebookStreamUrl: livestream.facebookStreamUrl } : {}),
  };
}
