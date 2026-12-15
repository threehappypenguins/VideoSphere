'use client';

import { isSermonAudioPostUploadFailure } from '@/lib/uploads/platform-upload-failure';
import type { ConnectedAccountPlatform, PlatformUploadStatus } from '@/types';

/**
 * Props for {@link UploadHistorySermonAudioPublishRetry}.
 */
export interface UploadHistorySermonAudioPublishRetryProps {
  /** Platform identifier for this history row. */
  platform: ConnectedAccountPlatform;
  /** Platform upload status. */
  status: PlatformUploadStatus;
  /** Remote SermonAudio sermon id when media transfer already succeeded. */
  platformVideoId?: string | null;
  /** Persisted platform error text (used to detect processing/publish failures). */
  errorMessage?: string | null;
  /** Starts processing+publish retry for this job. */
  onRetry: () => void | Promise<void>;
  /** When true, shows a busy label. */
  retryBusy?: boolean;
  /** When true, disables the button. */
  disabled?: boolean;
}

/**
 * Retry control for SermonAudio rows that finished media transfer but failed during
 * processing / auto-publish (R2 source may already be gone).
 * @param props - Platform row fields and retry handler.
 * @returns Retry button, or null when this row is not an SA post-upload failure.
 */
export function UploadHistorySermonAudioPublishRetry({
  platform,
  status,
  platformVideoId,
  errorMessage,
  onRetry,
  retryBusy = false,
  disabled = false,
}: UploadHistorySermonAudioPublishRetryProps) {
  if (
    !isSermonAudioPostUploadFailure({
      platform,
      status,
      platformVideoId,
      errorMessage,
    })
  ) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => {
        void onRetry();
      }}
      disabled={disabled || retryBusy}
      className="mt-2 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-muted disabled:opacity-60"
    >
      {retryBusy ? 'Retrying publish…' : 'Retry publish'}
    </button>
  );
}
