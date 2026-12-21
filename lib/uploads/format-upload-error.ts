/**
 * Human-friendly view of a persisted platform upload error message.
 * @property summary - Short, readable text that is always shown.
 * @property details - Full raw/pretty-printed text for an expandable section, or `null` when the
 * summary already contains everything.
 */
export interface FormattedUploadError {
  summary: string;
  details: string | null;
}

/** Messages longer than this are collapsed behind a details toggle even without a JSON payload. */
const MAX_INLINE_LENGTH = 240;

const DETAILS_MARKER = /\s*Details:\s*/;
const ERROR_CODE_PREFIX = /^([A-Z][A-Z0-9_]{3,}):\s*/;

/**
 * Formats a retry delay in seconds as a short phrase (e.g. "about 2 minutes").
 * @param seconds - Delay in seconds.
 * @returns Readable duration phrase.
 */
function formatRetryDelay(seconds: number): string {
  if (seconds < 90) {
    return `${Math.max(1, Math.round(seconds))} seconds`;
  }
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * Parses `text` as a JSON object, returning `null` when it is not one.
 * @param text - Candidate JSON text.
 * @returns Parsed object or `null`.
 */
function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Splits a long platform upload error (e.g. `CODE: message (HTTP 504) Details: {json}`) into a
 * short readable summary plus optional full details, so the UI never has to render a wall of
 * JSON by default.
 * @param message - Raw persisted error message.
 * @returns Summary text and optional expandable details.
 */
export function formatUploadError(message: string): FormattedUploadError {
  const raw = message.trim();
  const markerMatch = DETAILS_MARKER.exec(raw);

  if (markerMatch) {
    let summary = raw.slice(0, markerMatch.index).trim();
    const detailText = raw.slice(markerMatch.index + markerMatch[0].length).trim();
    const payload = parseJsonObject(detailText);

    if (payload) {
      const retryAfter = payload.retry_after;
      if (typeof retryAfter === 'number' && Number.isFinite(retryAfter) && retryAfter > 0) {
        summary = `${summary.replace(/\.$/, '')}. Try again in ${formatRetryDelay(retryAfter)}.`;
      }
      const code = ERROR_CODE_PREFIX.exec(raw)?.[1];
      const pretty = JSON.stringify(payload, null, 2);
      return { summary, details: code ? `${code}\n${pretty}` : pretty };
    }
    return { summary, details: raw };
  }

  if (raw.length > MAX_INLINE_LENGTH) {
    return { summary: `${raw.slice(0, MAX_INLINE_LENGTH).trimEnd()}…`, details: raw };
  }
  return { summary: raw, details: null };
}
