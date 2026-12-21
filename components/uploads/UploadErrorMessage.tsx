import { formatUploadError } from '@/lib/uploads/format-upload-error';
import { cn } from '@/lib/utils';

/**
 * Props for {@link UploadErrorMessage}.
 */
export interface UploadErrorMessageProps {
  /** Raw persisted platform upload error message. */
  message: string;
  /** Extra classes for the wrapper (e.g. spacing). */
  className?: string;
}

/**
 * Renders a platform upload error as a short wrapped summary, with long raw output (such as JSON
 * API responses) tucked into a collapsible "Show details" section that wraps instead of overflowing.
 * @param props - Raw error message and optional class name.
 * @returns Error summary element with optional details disclosure.
 */
export function UploadErrorMessage({ message, className }: UploadErrorMessageProps) {
  const { summary, details } = formatUploadError(message);

  return (
    <div className={cn('min-w-0 text-xs text-red-600', className)}>
      <p className="wrap-anywhere">{summary}</p>
      {details ? (
        <details className="mt-1">
          <summary className="cursor-pointer select-none text-muted-foreground underline underline-offset-2 hover:text-foreground">
            Show details
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11px] whitespace-pre-wrap wrap-anywhere">
            {details}
          </pre>
        </details>
      ) : null}
    </div>
  );
}
