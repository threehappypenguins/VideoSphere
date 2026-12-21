'use client';

import type { ReactNode } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';

/**
 * Props for {@link ConfirmDialog}.
 * @property open - Whether the dialog is visible.
 * @property title - Dialog heading.
 * @property description - Explanation of what confirming will do.
 * @property confirmLabel - Label for the confirm button.
 * @property pendingLabel - Label for the confirm button while `isPending` is true.
 * @property cancelLabel - Label for the cancel button (defaults to "Cancel").
 * @property isPending - True while the confirmed action is running; disables both buttons and blocks dismissal.
 * @property destructive - Styles the confirm button red (defaults to true).
 * @property onConfirm - Called when the user confirms. May be async.
 * @property onCancel - Called when the user cancels or dismisses the dialog.
 */
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  cancelLabel?: string;
  isPending?: boolean;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Accessible confirmation modal that replaces `window.confirm` prompts.
 * @param props - Dialog content, state, and handlers.
 * @returns A controlled alert dialog.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = 'Cancel',
  isPending = false,
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isPending) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              // Keep the dialog open until the caller closes it, so `isPending` can show progress.
              event.preventDefault();
              void onConfirm();
            }}
            className={cn(destructive && 'bg-red-600 text-white hover:bg-red-700')}
            disabled={isPending}
          >
            {isPending && pendingLabel ? pendingLabel : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
