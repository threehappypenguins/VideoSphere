'use client';

import { useEffect, useId, useState } from 'react';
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
  className?: string;
}

/**
 * Let's Church series picker with list/create.
 * @param props - Picker configuration and callbacks.
 * @returns Series picker UI.
 */
export function LetsChurchSeriesCombobox({
  id,
  seriesId,
  seriesTitle,
  onSeriesChange,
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

  const handleCreate = async () => {
    const title = query.trim() || seriesTitle.trim();
    if (!title) return;
    setCreating(true);
    setError(null);
    try {
      const response = await fetch('/api/platforms/lets-church/series', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiResponse<LetsChurchSeriesOption> & {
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

  return (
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
          placeholder="Search or create…"
          className="mb-2"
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
          {loading ? (
            <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading…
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
        </div>
        <button
          type="button"
          disabled={creating || !(query.trim() || seriesTitle.trim())}
          onClick={() => void handleCreate()}
          className="mt-2 w-full rounded-md border border-border px-2 py-1.5 text-sm hover:bg-muted disabled:opacity-60"
        >
          {creating ? 'Creating…' : `Create “${(query.trim() || seriesTitle.trim()) || 'series'}”`}
        </button>
      </PopoverContent>
    </Popover>
  );
}
