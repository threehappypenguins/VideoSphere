'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ApiResponse } from '@/types';
import type { LetsChurchSpeakerOption } from '@/lib/platforms/lets-church-options';

interface SpeakerLabelRow {
  label: string;
  speakingSeconds?: number;
  paragraphCount?: number;
  speaker?: { id: string; name: string } | null;
}

interface LetsChurchSpeakerLabelsEditorProps {
  /** Let's Church upload id (`platformVideoId`). */
  uploadId: string;
  /**
   * Channel used for this upload when known (from platform_upload snapshot).
   * Ensures speaker lists match the upload channel after reconnect.
   */
  channelId?: string;
  /** Optional class names for the wrapper. */
  className?: string;
}

/**
 * Post-upload UI to map each diarized Let's Church speaker label to a channel speaker.
 * @param props - Upload id and optional className.
 * @returns Speaker-label mapping editor, or null while transcript is not ready.
 */
export function LetsChurchSpeakerLabelsEditor({
  uploadId,
  channelId,
  className,
}: LetsChurchSpeakerLabelsEditorProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transcriptReady, setTranscriptReady] = useState(false);
  const [labels, setLabels] = useState<SpeakerLabelRow[]>([]);
  const [speakers, setSpeakers] = useState<LetsChurchSpeakerOption[]>([]);
  const [draftMap, setDraftMap] = useState<Record<string, string | null>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const labelsRes = await fetch(
        `/api/platforms/lets-church/uploads/${encodeURIComponent(uploadId)}/speaker-labels`
      );

      const labelsPayload = (await labelsRes.json().catch(() => ({}))) as ApiResponse<{
        transcriptReady: boolean;
        labels: SpeakerLabelRow[];
        channelId?: string;
      }> & { message?: string };

      if (!labelsRes.ok) {
        throw new Error(labelsPayload.message || 'Failed to load speaker labels');
      }

      const nextChannelId =
        labelsPayload.data?.channelId?.trim() || channelId?.trim() || undefined;

      const speakersUrl = nextChannelId
        ? `/api/platforms/lets-church/speakers?channelId=${encodeURIComponent(nextChannelId)}`
        : '/api/platforms/lets-church/speakers';
      const speakersRes = await fetch(speakersUrl);
      const speakersPayload = (await speakersRes.json().catch(() => ({}))) as ApiResponse<
        LetsChurchSpeakerOption[]
      > & { message?: string };
      if (!speakersRes.ok) {
        throw new Error(speakersPayload.message || 'Failed to load speakers');
      }

      const nextLabels = Array.isArray(labelsPayload.data?.labels)
        ? labelsPayload.data.labels
        : [];
      const ready = labelsPayload.data?.transcriptReady === true;
      setTranscriptReady(ready);
      setLabels(nextLabels);
      setSpeakers(Array.isArray(speakersPayload.data) ? speakersPayload.data : []);
      const map: Record<string, string | null> = {};
      for (const row of nextLabels) {
        map[row.label] = row.speaker?.id ?? null;
      }
      setDraftMap(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load speaker labels');
    } finally {
      setLoading(false);
    }
  }, [uploadId, channelId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/platforms/lets-church/uploads/${encodeURIComponent(uploadId)}/speaker-labels`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            labels: labels.map((row) => ({
              label: row.label,
              speakerId: draftMap[row.label] ?? null,
            })),
          }),
        }
      );
      const payload = (await response.json().catch(() => ({}))) as ApiResponse<{
        transcriptReady: boolean;
        labels: SpeakerLabelRow[];
      }> & { message?: string };
      if (!response.ok) {
        throw new Error(payload.message || 'Failed to save speaker labels');
      }
      const nextLabels = Array.isArray(payload.data?.labels) ? payload.data.labels : [];
      setLabels(nextLabels);
      setTranscriptReady(payload.data?.transcriptReady === true);
      const map: Record<string, string | null> = {};
      for (const row of nextLabels) {
        map[row.label] = row.speaker?.id ?? null;
      }
      setDraftMap(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save speaker labels');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className={className}>
        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading speaker labels…
        </div>
      </div>
    );
  }

  if (!transcriptReady) {
    return (
      <div className={className}>
        <p className="mt-2 text-xs text-muted-foreground">
          Speaker labels will appear once the transcript is ready on Let&apos;s Church.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-1 text-xs font-medium text-foreground underline-offset-2 hover:underline"
        >
          Refresh
        </button>
      </div>
    );
  }

  if (labels.length === 0) {
    return (
      <div className={className}>
        <p className="mt-2 text-xs text-muted-foreground">No speaker labels were detected.</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <p className="mt-2 text-xs font-medium text-foreground">Map speaker labels</p>
      <div className="mt-1 space-y-2">
        {labels.map((row) => (
          <label key={row.label} className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">
              {row.label}
              {typeof row.speakingSeconds === 'number'
                ? ` · ${Math.round(row.speakingSeconds)}s`
                : ''}
            </span>
            <select
              value={draftMap[row.label] ?? ''}
              onChange={(e) => {
                const next = e.target.value;
                setDraftMap((prev) => ({
                  ...prev,
                  [row.label]: next ? next : null,
                }));
              }}
              className="rounded-md border border-border bg-background px-2 py-1 text-xs"
            >
              <option value="">Unassigned</option>
              {speakers.map((speaker) => (
                <option key={speaker.id} value={speaker.id}>
                  {speaker.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {error ? (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-muted disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save mappings'}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void load()}
          className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-60"
        >
          Refresh
        </button>
      </div>
    </div>
  );
}
