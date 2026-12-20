'use client';

import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { ApiResponse } from '@/types';
import type { LetsChurchSeriesOption } from '@/lib/platforms/lets-church-options';

/** Selected series values stored on the draft. */
export interface LetsChurchSeriesValue {
  seriesId: string;
  seriesTitle: string;
}

interface LetsChurchSeriesComboboxProps {
  id: string;
  seriesId?: string;
  seriesTitle: string;
  onSeriesChange: (value: LetsChurchSeriesValue | null) => void;
  /**
   * Optional helper under the picker. Pass `''` to hide (e.g. when the parent
   * shows one shared series helper for all platforms).
   */
  hint?: string;
  className?: string;
}

/**
 * Let's Church series picker with search. Type a new name and press Enter to create
 * the series on Let's Church immediately.
 * @param props - Picker configuration and callbacks.
 * @returns Series picker UI.
 */
export function LetsChurchSeriesCombobox({
  id,
  seriesId,
  seriesTitle,
  onSeriesChange,
  hint = "Optional. Search or create a series. New names are created on Let's Church right away.",
  className,
}: LetsChurchSeriesComboboxProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [series, setSeries] = useState<LetsChurchSeriesOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const q = query.trim();
    const url = q
      ? `/api/platforms/lets-church/series?q=${encodeURIComponent(q)}`
      : '/api/platforms/lets-church/series';
    void fetch(url)
      .then(async (res) => {
        const payload = (await res.json().catch(() => ({}))) as ApiResponse<
          LetsChurchSeriesOption[]
        > & { message?: string };
        if (!res.ok) {
          throw new Error(payload.message || 'Failed to load series');
        }
        if (!cancelled) {
          setSeries(Array.isArray(payload.data) ? payload.data : []);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load series');
          setSeries([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query]);

  const trimmedQuery = query.trim();
  const canCreate =
    !loading &&
    !creating &&
    trimmedQuery !== '' &&
    !series.some((item) => item.title.trim().toLowerCase() === trimmedQuery.toLowerCase());

  const handleCreate = async (name: string) => {
    const title = name.trim();
    if (!title) return;
    setCreating(true);
    setError(null);
    try {
      const response = await fetch('/api/platforms/lets-church/series', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const payload = (await response
        .json()
        .catch(() => ({}))) as ApiResponse<LetsChurchSeriesOption> & {
        message?: string;
      };
      if (!response.ok || !payload.data) {
        throw new Error(payload.message || 'Failed to create series');
      }
      onSeriesChange({ seriesId: payload.data.id, seriesTitle: payload.data.title });
      setOpen(false);
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create series');
    } finally {
      setCreating(false);
    }
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (canCreate) {
      void handleCreate(trimmedQuery);
    }
  };

  return (
    <div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            className={cn(
              className,
              // `!flex` + absolute chevron: fieldBorderClass includes `block`, which otherwise
              // stacks the icon under the label (especially in multi-platform cards).
              'relative !flex h-10 w-full items-center text-left',
              !seriesTitle.trim() && 'text-muted-foreground'
            )}
          >
            <span className="min-w-0 flex-1 truncate pr-6 text-left">
              {seriesTitle.trim() || 'No series'}
            </span>
            <ChevronDown
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50"
              aria-hidden
            />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-2" align="start">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search or create…"
            className="mb-2"
            aria-label="Search or create series"
            aria-controls={listboxId}
          />
          {error ? (
            <p className="mb-2 text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div id={listboxId} role="listbox" className="max-h-56 space-y-1 overflow-y-auto">
            <button
              type="button"
              role="option"
              aria-selected={!seriesId}
              className={cn(
                'flex w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
                !seriesId && 'bg-muted'
              )}
              onClick={() => {
                onSeriesChange(null);
                setOpen(false);
                setQuery('');
              }}
            >
              No series
            </button>
            {loading || creating ? (
              <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {creating ? 'Creating…' : 'Loading…'}
              </div>
            ) : (
              series.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={item.id === seriesId}
                  className={cn(
                    'flex w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
                    item.id === seriesId && 'bg-muted'
                  )}
                  onClick={() => {
                    onSeriesChange({ seriesId: item.id, seriesTitle: item.title });
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  {item.title}
                </button>
              ))
            )}
            {!loading && !creating && series.length === 0 && canCreate ? (
              <p className="px-2 py-2 text-sm text-muted-foreground">
                No match. Press Enter to create &ldquo;{trimmedQuery}&rdquo;.
              </p>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
