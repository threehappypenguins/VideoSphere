/**
 * Cross-platform upload types — shared between YouTube, Vimeo, Google Drive, SFTP, and draft → distribute metadata.
 * Per-platform fields stay in separate optional interfaces and are composed into {@link PlatformUploadMetadata}.
 */

import type {
  PlatformUploadVisibility,
  SermonAudioCrossPublishSettings,
  VimeoDraftFields,
  BackupFileNameSettings,
  LetsChurchLicense,
} from '@/types';

/** Copy and visibility applied to every target platform. */
export interface SharedPlatformUploadMetadata {
  title: string;
  description: string;
  tags: string[];
  visibility: PlatformUploadVisibility;
  /** R2 key for custom thumbnail image (optional). */
  thumbnailR2Key?: string;
  thumbnailContentType?: string;
}

/** YouTube Data API upload–specific fields (omit unused keys for Vimeo-only jobs). */
export interface YoutubeSpecificUploadMetadata {
  /** YouTube Data API `snippet.categoryId`; omit to use server default. */
  categoryId?: string;
  /** YouTube `status.selfDeclaredMadeForKids` when set. */
  madeForKids?: boolean;
  defaultLanguage?: string;
  defaultAudioLanguage?: string;
  embeddable?: boolean;
  license?: 'youtube' | 'creativeCommon';
  notifySubscribers?: boolean;
  publishAt?: string;
  playlistIds?: string[];
  /**
   * Resolved with `playlists.list` then `playlists.insert` if no title match, then `playlistItems.insert`
   * (same pattern as [porjo/youtubeuploader](https://github.com/porjo/youtubeuploader) `playlistTitles` / `playlistIds`).
   * New playlists use the video’s `privacyStatus`.
   */
  playlistTitles?: string[];
  /** Sent to `recordingDetails.recordingDate` (RFC 3339 full-date). */
  recordingDate?: string;
  /** When true, draft targets YouTube Shorts (shorts URL returned on success; YouTube classifies from format/duration). */
  isShort?: boolean;
}

/** Vimeo API upload–specific fields (omit unused keys for YouTube-only jobs). */
export interface VimeoSpecificUploadMetadata {
  /** Category URIs for `PUT /videos/{id}/categories`. */
  vimeoCategoryUris?: string[];
  /** Vimeo-only create options (from draft `platforms.vimeo`). */
  vimeo?: VimeoDraftFields;
}

/** SermonAudio API upload–specific fields (omit unused keys for other platforms). */
export interface SermonAudioSpecificUploadMetadata {
  /** SA `fullTitle` — resolved draft title for this platform. */
  fullTitle?: string;
  /** SA short title when the full title is long. */
  displayTitle?: string;
  /** SA series/sub-heading label. */
  subtitle?: string;
  /** SermonAudio series id when linked to an existing SA series record. */
  seriesID?: number;
  speakerName?: string;
  /** SermonAudio speaker id when linked to an existing SA speaker record. */
  speakerID?: number;
  /** Preach date (`YYYY-MM-DD`). */
  preachDate?: string;
  /** Event type from SA filter options. */
  eventType?: string;
  bibleText?: string;
  /** SA description body (`moreInfoText`). */
  moreInfoText?: string;
  /** SA keywords/hashtags derived from tags at upload time (comma-separated). */
  keywords?: string;
  languageCode?: string;
  /** SA copyright acceptance flag on sermon create. */
  acceptCopyright?: boolean;
  /** When not explicitly false, publish after SA video processing completes (defaults to on). */
  autoPublishOnProcessed?: boolean;
  /** Scheduled publication Unix timestamp in seconds (`publishTimestamp` on publish PATCH). */
  publishTimestamp?: number;
  /** Cross Publish destination settings (sent as `socialSharingSettings` on publish PATCH). */
  crossPublish?: SermonAudioCrossPublishSettings;
}

/** Facebook Reels API upload–specific fields (omit unused keys for other platforms). */
export interface FacebookSpecificUploadMetadata {
  facebookVideoState?: 'PUBLISHED' | 'SCHEDULED';
  facebookScheduledPublishTime?: number;
}

/** Let's Church API upload–specific fields (omit unused keys for other platforms). */
export interface LetsChurchSpecificUploadMetadata {
  /** LC content license on upload create. */
  letsChurchLicense?: LetsChurchLicense;
  /** LC `commentsEnabled` on upload create. */
  letsChurchCommentsEnabled?: boolean;
  /** LC `downloadsEnabled` on upload create. */
  letsChurchDownloadsEnabled?: boolean;
  /** LC display/sermon date (`publishedAt`). */
  letsChurchPublishedAt?: string;
  /** LC scheduled publish time (`scheduledPublishAt`). */
  letsChurchScheduledPublishAt?: string;
  /** LC series id. */
  letsChurchSeriesId?: string;
  /** LC speaker id for post-upload primary-speaker / speaker-labels attribution. */
  letsChurchSpeakerId?: string;
}

/** Backup destination upload–specific fields (Google Drive, SFTP, SMB). */
export interface BackupSpecificUploadMetadata {
  backupNaming?: BackupFileNameSettings;
}

/**
 * Draft → adapter payload: shared copy plus optional per-platform blocks (flat merge for convenience).
 */
export type PlatformUploadMetadata = SharedPlatformUploadMetadata &
  YoutubeSpecificUploadMetadata &
  VimeoSpecificUploadMetadata &
  SermonAudioSpecificUploadMetadata &
  FacebookSpecificUploadMetadata &
  LetsChurchSpecificUploadMetadata &
  BackupSpecificUploadMetadata;

/**
 * Defines the shape of platform upload tokens.
 */
export interface PlatformUploadTokens {
  accessToken: string;
  refreshToken?: string;
  tokenExpiry?: string;
}

/**
 * Defines the shape of platform upload error.
 */
export interface PlatformUploadError {
  code: string;
  message: string;
  statusCode?: number;
  details?: string;
}

/**
 * Defines the PlatformUploadResult type.
 */
export type PlatformUploadResult =
  | {
      ok: true;
      platformVideoId: string;
      platformUrl: string;
      /**
       * SermonAudio only: set when a custom thumbnail binary was successfully uploaded during
       * distribute. Omitted when no thumbnail was provided or upload failed.
       */
      sermonAudioCustomThumbnailUploaded?: boolean;
    }
  | { ok: false; error: PlatformUploadError };
