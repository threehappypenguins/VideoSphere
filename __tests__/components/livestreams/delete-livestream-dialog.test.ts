import { describe, expect, it } from 'vitest';

import { getDeleteLivestreamDialogCopy } from '@/components/livestreams/DeleteLivestreamDialog';
import type { Livestream } from '@/types';

const base: Livestream = {
  id: 'ls-1',
  userId: 'user-1',
  status: 'ended',
  title: 'Sunday Service',
  description: '',
  tags: [],
  visibility: 'public',
  targets: ['youtube'],
  platforms: {},
  youtubeBroadcastId: 'abc123',
  $createdAt: '2026-01-01T00:00:00.000Z',
  $updatedAt: '2026-01-02T00:00:00.000Z',
};

describe('getDeleteLivestreamDialogCopy', () => {
  it('uses draft wording without mentioning YouTube', () => {
    const copy = getDeleteLivestreamDialogCopy({
      ...base,
      status: 'draft',
      youtubeBroadcastId: undefined,
    });

    expect(copy.title).toBe('Delete livestream draft?');
    expect(copy.actionLabel).toBe('Delete draft');
    expect(copy.description).toContain('"Sunday Service"');
    expect(copy.description).not.toContain('YouTube');
  });

  it('warns that a streamed livestream also deletes its YouTube broadcast', () => {
    const copy = getDeleteLivestreamDialogCopy(base);

    expect(copy.title).toBe('Delete livestream?');
    expect(copy.description).toContain('its broadcast on YouTube');
    expect(copy.description).toContain('cannot be undone');
  });

  it('calls out that a live livestream is live right now', () => {
    const copy = getDeleteLivestreamDialogCopy({ ...base, status: 'live' });

    expect(copy.title).toBe('Delete live livestream?');
    expect(copy.description).toContain('is live right now');
  });

  it('does not mention YouTube when there is no linked broadcast', () => {
    const copy = getDeleteLivestreamDialogCopy({
      ...base,
      status: 'scheduled',
      youtubeBroadcastId: undefined,
    });

    expect(copy.description).not.toContain('YouTube');
  });

  it('falls back to a placeholder for untitled livestreams', () => {
    const copy = getDeleteLivestreamDialogCopy({ ...base, title: '  ' });

    expect(copy.description).toContain('"Untitled livestream"');
  });
});
