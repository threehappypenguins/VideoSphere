'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * Non-secret Let's Church settings used to prefill the connect/edit form.
 * @property channelId - Let's Church channel id selected for uploads.
 * @property label - Display label for this connection in VideoSphere.
 */
export interface LetsChurchExistingConnection {
  channelId: string;
  label: string;
}

interface LetsChurchChannelOption {
  id: string;
  name: string;
  slug: string;
}

interface LetsChurchConnectButtonProps {
  label: string;
  className?: string;
  /** When set, opens the form in edit mode with these values prefilled. */
  existingConnection?: LetsChurchExistingConnection;
}

/**
 * Opens a two-step modal to connect or edit a Let's Church account (API key, then channel).
 * @param props - Button label, optional className, and optional existing connection settings.
 * @returns Connect / Edit button with modal form.
 */
export function LetsChurchConnectButton({
  label,
  className,
  existingConnection,
}: LetsChurchConnectButtonProps) {
  const router = useRouter();
  const isEditing = existingConnection != null;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'key' | 'channel'>('key');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [apiKey, setApiKey] = useState('');
  const [channels, setChannels] = useState<LetsChurchChannelOption[]>([]);
  const [username, setUsername] = useState<string | null>(null);
  const [channelId, setChannelId] = useState('');
  const [connectionLabel, setConnectionLabel] = useState('');

  const resetForm = () => {
    setApiKey('');
    setChannels([]);
    setUsername(null);
    setChannelId('');
    setConnectionLabel('');
    setError(null);
    setStep('key');
  };

  const loadExistingConnection = (connection: LetsChurchExistingConnection) => {
    setApiKey('');
    setChannels([]);
    setUsername(null);
    setChannelId(connection.channelId);
    setConnectionLabel(connection.label);
    setError(null);
    setStep('key');
  };

  const handleOpen = () => {
    if (existingConnection) {
      loadExistingConnection(existingConnection);
    } else {
      resetForm();
    }
    setOpen(true);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (submitting) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      resetForm();
    }
  };

  const handleVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/platforms/connect/lets-church/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        username?: string | null;
        channels?: LetsChurchChannelOption[];
        error?: { message?: string; details?: string };
      };

      if (!response.ok || !payload.ok) {
        const message = payload.error?.message ?? "Failed to verify Let's Church API key.";
        const details = payload.error?.details?.trim();
        setError(details ? `${message} ${details}` : message);
        return;
      }

      const nextChannels = Array.isArray(payload.channels) ? payload.channels : [];
      if (nextChannels.length === 0) {
        setError('This API key has no channels available for upload.');
        return;
      }

      setUsername(payload.username ?? null);
      setChannels(nextChannels);
      const preferred =
        nextChannels.find((c) => c.id === channelId)?.id ?? nextChannels[0]?.id ?? '';
      setChannelId(preferred);
      if (!connectionLabel.trim()) {
        const preferredChannel = nextChannels.find((c) => c.id === preferred);
        setConnectionLabel(preferredChannel?.name ?? '');
      }
      setStep('channel');
    } catch {
      setError("Failed to verify Let's Church API key. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const trimmedLabel = connectionLabel.trim();
      const response = await fetch('/api/platforms/connect/lets-church', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey,
          channelId: channelId.trim(),
          ...(trimmedLabel ? { label: trimmedLabel } : {}),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string; details?: string };
      };

      if (!response.ok || !payload.ok) {
        const message = payload.error?.message ?? "Failed to save Let's Church connection.";
        const details = payload.error?.details?.trim();
        setError(details ? `${message} ${details}` : message);
        return;
      }

      setOpen(false);
      resetForm();
      router.refresh();
    } catch {
      setError("Failed to save Let's Church connection. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const dialogTitle = isEditing ? "Edit Let's Church Account" : "Connect Let's Church Account";
  const dialogDescription =
    step === 'key'
      ? isEditing
        ? 'Re-enter your Let’s Church API key to refresh channels and update the connection.'
        : 'Enter your Let’s Church API key (Account → Security → API keys). Keys are stored encrypted.'
      : 'Choose the channel VideoSphere should upload to with this key.';

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={
          className ??
          'inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90'
        }
      >
        {label}
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="max-h-[90vh] max-w-lg overflow-y-auto"
          onPointerDownOutside={(event) => {
            if (submitting) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (submitting) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{dialogDescription}</DialogDescription>
          </DialogHeader>

          {step === 'key' ? (
            <form onSubmit={handleVerify} className="space-y-4">
              <div>
                <label
                  htmlFor="lets-church-api-key"
                  className="block text-sm font-medium text-foreground"
                >
                  API Key
                </label>
                <input
                  id="lets-church-api-key"
                  type="password"
                  required
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  autoComplete="off"
                  placeholder="lc_…"
                />
              </div>

              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}

              <DialogFooter className="gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleOpenChange(false)}
                  disabled={submitting}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !apiKey.trim()}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                >
                  {submitting ? 'Checking…' : 'Continue'}
                </button>
              </DialogFooter>
            </form>
          ) : (
            <form onSubmit={handleConnect} className="space-y-4">
              {username ? (
                <p className="text-sm text-muted-foreground">
                  Signed in as <span className="font-medium text-foreground">{username}</span>
                </p>
              ) : null}

              <div>
                <label
                  htmlFor="lets-church-channel"
                  className="block text-sm font-medium text-foreground"
                >
                  Channel
                </label>
                <select
                  id="lets-church-channel"
                  required
                  value={channelId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setChannelId(nextId);
                    const selected = channels.find((c) => c.id === nextId);
                    if (selected && !connectionLabel.trim()) {
                      setConnectionLabel(selected.name);
                    }
                  }}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                >
                  {channels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channel.name}
                      {channel.slug ? ` (${channel.slug})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="lets-church-label"
                  className="block text-sm font-medium text-foreground"
                >
                  Label
                </label>
                <input
                  id="lets-church-label"
                  type="text"
                  placeholder={
                    channels.find((c) => c.id === channelId)?.name || 'Channel name'
                  }
                  value={connectionLabel}
                  onChange={(e) => setConnectionLabel(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </div>

              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}

              <DialogFooter className="gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('key');
                  }}
                  disabled={submitting}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting || !channelId.trim()}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                >
                  {submitting ? 'Saving…' : isEditing ? 'Save changes' : 'Connect'}
                </button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
