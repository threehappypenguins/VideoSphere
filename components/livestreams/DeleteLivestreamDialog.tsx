'use client';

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
import { displayTitle } from '@/components/livestreams/LivestreamsListTable';
import type { Livestream } from '@/types';

/**
 * Builds the confirmation copy for deleting a livestream from a list row.
 * Livestreams that are linked to a YouTube broadcast also have that broadcast deleted by the API.
 * @param livestream - Livestream the user is about to delete.
 * @returns Dialog title, description, and confirm button label.
 */
export function getDeleteLivestreamDialogCopy(livestream: Livestream): {
  title: string;
  description: string;
  actionLabel: string;
} {
  const name = `"${displayTitle(livestream)}"`;

  if (livestream.status === 'draft') {
    return {
      title: 'Delete livestream draft?',
      description: `This will permanently delete the draft ${name}. This cannot be undone.`,
      actionLabel: 'Delete draft',
    };
  }

  const hasYouTubeBroadcast = Boolean(livestream.youtubeBroadcastId?.trim());
  const youtubeNote = hasYouTubeBroadcast ? ' and its broadcast on YouTube' : '';

  if (livestream.status === 'live') {
    return {
      title: 'Delete live livestream?',
      description: `${name} is live right now. This will permanently delete it from VideoSphere${youtubeNote}. This cannot be undone.`,
      actionLabel: 'Delete livestream',
    };
  }

  return {
    title: 'Delete livestream?',
    description: `This will permanently delete ${name} from VideoSphere${youtubeNote}. This cannot be undone.`,
    actionLabel: 'Delete livestream',
  };
}

/**
 * Props for {@link DeleteLivestreamDialog}.
 * @property livestream - Livestream pending deletion, or `null` when the dialog is closed.
 * @property isDeleting - Whether a delete request is in flight (disables the buttons).
 * @property onConfirm - Called when the user confirms the deletion.
 * @property onCancel - Called when the user cancels or dismisses the dialog.
 */
export interface DeleteLivestreamDialogProps {
  livestream: Livestream | null;
  isDeleting: boolean;
  onConfirm: (livestream: Livestream) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Confirmation modal shown before deleting a livestream (draft, scheduled, live, or streamed).
 * @param props - Dialog state and handlers.
 * @returns The alert dialog, closed when no livestream is pending deletion.
 */
export function DeleteLivestreamDialog({
  livestream,
  isDeleting,
  onConfirm,
  onCancel,
}: DeleteLivestreamDialogProps) {
  const copy = livestream ? getDeleteLivestreamDialogCopy(livestream) : null;

  return (
    <AlertDialog
      open={livestream !== null}
      onOpenChange={(open) => {
        if (!open && !isDeleting) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              if (livestream) void onConfirm(livestream);
            }}
            className="bg-red-600 text-white hover:bg-red-700"
            disabled={isDeleting}
          >
            {isDeleting ? 'Deleting…' : copy?.actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
