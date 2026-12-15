/**
 * Client-safe helpers for Let's Church speaker-attribution failure notes.
 * Kept free of Node-only imports so upload-history UI can detect retryable rows.
 */

/** Prefix persisted on completed LC rows when post-upload speaker attribution fails. */
export const LETS_CHURCH_SPEAKER_ATTRIBUTION_FAILURE_PREFIX = 'Speaker attribution failed:';

/**
 * Whether a platform upload error note is a Let's Church speaker-attribution failure.
 * @param errorMessage - Persisted platform upload error text.
 * @returns True when the message includes the attribution-failure prefix.
 */
export function isLetsChurchSpeakerAttributionFailure(
  errorMessage: string | null | undefined
): boolean {
  if (!errorMessage) return false;
  return errorMessage.includes(LETS_CHURCH_SPEAKER_ATTRIBUTION_FAILURE_PREFIX);
}

/**
 * Removes Let's Church speaker-attribution failure note(s) from an error message.
 * @param errorMessage - Persisted platform upload error text.
 * @returns Remaining error text, or `null` when nothing remains.
 */
export function stripLetsChurchSpeakerAttributionNote(
  errorMessage: string | null | undefined
): string | null {
  if (!errorMessage) return null;
  const parts = errorMessage
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !part.includes(LETS_CHURCH_SPEAKER_ATTRIBUTION_FAILURE_PREFIX));
  if (parts.length === 0) return null;
  return parts.join('; ');
}
