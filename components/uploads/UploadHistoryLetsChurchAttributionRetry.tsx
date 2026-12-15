'use client';

import { isLetsChurchSpeakerAttributionFailure } from '@/lib/platforms/lets-church-speaker-attribution';
import type { ConnectedAccountPlatform, PlatformUploadStatus } from '@/types';

/**
 * Props for {@link UploadHistoryLetsChurchAttributionRetry}.
 */
export interface UploadHistoryLetsChurchAttributionRetryProps {
  /** Platform identifier for this history row. */
  platform: ConnectedAccountPlatform;
  /** Platform upload status. */
  status: PlatformUploadStatus;
  /** Persisted platform error text (may include attribution failure note). */
  errorMessage: string | null;
  /** Starts speaker-attribution retry for this job. */
  onRetry: () => void | Promise<void>;
  /** When true, shows a busy label. */
  retryBusy?: boolean;
  /** When true, disables the button. */
  disabled?: boolean;
}

/**
 * Retry control for completed Let's Church rows whose speaker attribution failed
 * (upload succeeded; transcript/attribution did not).
 * @param props - Platform row fields and retry handler.
 * @returns Retry button, or null when this row is not an LC attribution failure.
 */
export function UploadHistoryLetsChurchAttributionRetry({
  platform,
  status,
  errorMessage,
  onRetry,
  retryBusy = false,
  disabled = false,
}: UploadHistoryLetsChurchAttributionRetryProps) {
  if (
    platform !== 'lets_church' ||
    status !== 'completed' ||
    !isLetsChurchSpeakerAttributionFailure(errorMessage)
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
      {retryBusy ? 'Retrying speaker attribution…' : 'Retry speaker attribution'}
    </button>
  );
}
