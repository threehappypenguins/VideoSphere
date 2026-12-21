'use client';

import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface DisconnectButtonProps {
  action: () => Promise<void>;
  platformLabel: string;
}

/**
 * Renders the disconnect button, which asks for confirmation in a modal before running the action.
 * @param props - Component props.
 * @param props.action - Server action that disconnects the account.
 * @param props.platformLabel - Display name of the platform being disconnected.
 * @returns The rendered UI output.
 */
export function DisconnectButton({ action, platformLabel }: DisconnectButtonProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <form ref={formRef} action={action}>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950"
        >
          Disconnect
        </button>
      </form>
      <ConfirmDialog
        open={confirmOpen}
        title={`Disconnect ${platformLabel}?`}
        description={`Are you sure you want to disconnect your ${platformLabel} account?`}
        confirmLabel="Disconnect"
        onConfirm={() => {
          setConfirmOpen(false);
          formRef.current?.requestSubmit();
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
