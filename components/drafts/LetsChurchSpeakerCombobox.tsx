'use client';

import { useEffect, useId, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { ApiResponse } from '@/types';
import type { LetsChurchSpeakerOption } from '@/lib/platforms/lets-church-options';

/** Selected speaker values stored on the draft. */
export interface LetsChurchSpeakerValue {
  speakerId: string;
  speakerName: string;
}

interface LetsChurchSpeakerComboboxProps {
  id: string;
  speakerId?: string;
  speakerName: string;
  onSpeakerChange: (value: LetsChurchSpeakerValue) => void;
  invalid?: boolean;
  /** When true, exposes `aria-required` on the search input for assistive technology. */
  required?: boolean;
  className?: string;
}

/**
 * Let's Church speaker picker with search and a Create option for new channel speakers.
 * Create calls the Let's Church API immediately and stores the returned speaker id.
 * @param props - Picker configuration and callbacks.
 * @returns Speaker picker UI.
 */
export function LetsChurchSpeakerCombobox({
  id,
  speakerId,
  speakerName,
  onSpeakerChange,
  invalid = false,
  required = false,
  className,
}: LetsChurchSpeakerComboboxProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [speakers, setSpeakers] = useState<LetsChurchSpeakerOption[]>([]);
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
      ? `/api/platforms/lets-church/speakers?q=${encodeURIComponent(q)}`
      : '/api/platforms/lets-church/speakers';
    void fetch(url)
      .then(async (res) => {
        const payload = (await res.json().catch(() => ({}))) as ApiResponse<
          LetsChurchSpeakerOption[]
        > & { message?: string };
        if (!res.ok) {
          throw new Error(payload.message || 'Failed to load speakers');
        }
        if (!cancelled) {
          setSpeakers(Array.isArray(payload.data) ? payload.data : []);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load speakers');
          setSpeakers([]);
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
  const createName = trimmedQuery || speakerName.trim();
  const showCreateOption =
    !loading &&
    createName !== '' &&
    !speakers.some((speaker) => speaker.name.trim().toLowerCase() === createName.toLowerCase());

  const handleCreate = async () => {
    if (!createName || !showCreateOption) return;
    setCreating(true);
    setError(null);
    try {
      const response = await fetch('/api/platforms/lets-church/speakers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: createName }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiResponse<LetsChurchSpeakerOption> & {
        message?: string;
      };
      if (!response.ok || !payload.data) {
        throw new Error(payload.message || 'Failed to create speaker');
      }
      onSpeakerChange({ speakerId: payload.data.id, speakerName: payload.data.name });
      setOpen(false);
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create speaker');
    } finally {
      setCreating(false);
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
              !speakerName.trim() && 'text-muted-foreground',
              invalid && 'border-destructive'
            )}
          >
            <span className="min-w-0 flex-1 truncate pr-6 text-left">
              {speakerName.trim() || 'Select speaker'}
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
            aria-label="Search or create speakers"
            aria-controls={listboxId}
            aria-required={required || undefined}
          />
          {error ? (
            <p className="mb-2 text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div id={listboxId} role="listbox" className="max-h-56 space-y-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading…
              </div>
            ) : speakers.length === 0 && !showCreateOption ? (
              <p className="px-2 py-3 text-sm text-muted-foreground">No speakers found.</p>
            ) : (
              speakers.map((speaker) => (
                <button
                  key={speaker.id}
                  type="button"
                  role="option"
                  aria-selected={speaker.id === speakerId}
                  className={cn(
                    'flex w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
                    speaker.id === speakerId && 'bg-muted'
                  )}
                  onClick={() => {
                    onSpeakerChange({ speakerId: speaker.id, speakerName: speaker.name });
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  {speaker.name}
                </button>
              ))
            )}
            {showCreateOption ? (
              <button
                type="button"
                role="option"
                aria-selected={false}
                disabled={creating}
                onClick={() => void handleCreate()}
                className="mt-1 flex w-full rounded-md border border-border px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-60"
              >
                {creating ? 'Creating…' : `Create “${createName}”`}
              </button>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
      <p className="mt-1 text-xs text-muted-foreground">
        Search or create a speaker. New speakers are created on Let&apos;s Church right away.
      </p>
    </div>
  );
}
