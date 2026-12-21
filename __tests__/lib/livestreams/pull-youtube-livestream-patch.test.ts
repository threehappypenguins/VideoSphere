import { describe, expect, it } from 'vitest';

import {
  buildLivestreamPatchFromYouTubeMetadata,
  THUMBNAIL_UPLOAD_GRACE_MS,
} from '@/lib/livestreams/pull-youtube-livestream-patch';
import type { Livestream } from '@/types';

function makeLivestream(overrides: Partial<Livestream> = {}): Livestream {
  return {
    id: 'ls-1',
    userId: 'user-1',
    status: 'scheduled',
    title: 'Old title',
    description: 'Old description',
    tags: ['old'],
    visibility: 'public',
    targets: ['youtube'],
    platforms: { youtube: { categoryId: '24' } },
    scheduledStartTime: '2026-07-01T18:00:00.000Z',
    youtubeBroadcastId: 'broadcast-1',
    youtubeLifecycleStatus: 'ready',
    $createdAt: '2026-01-01T00:00:00.000Z',
    $updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('buildLivestreamPatchFromYouTubeMetadata', () => {
  it('returns a patch when YouTube metadata differs from the local row', () => {
    const patch = buildLivestreamPatchFromYouTubeMetadata(makeLivestream(), {
      title: 'New title',
      description: 'New description',
      tags: ['new'],
      privacyStatus: 'unlisted',
      scheduledStartTime: '2026-07-02T19:00:00.000Z',
      lifeCycleStatus: 'live',
      categoryId: '22',
      madeForKids: true,
    });

    expect(patch).toEqual({
      title: 'New title',
      description: 'New description',
      tags: ['new'],
      visibility: 'unlisted',
      scheduledStartTime: '2026-07-02T19:00:00.000Z',
      youtubeLifecycleStatus: 'live',
      status: 'live',
      platformsPatch: {
        youtube: {
          categoryId: '22',
          madeForKids: true,
        },
      },
    });
  });

  it('does not overwrite local playlist fields from YouTube pull metadata', () => {
    const patch = buildLivestreamPatchFromYouTubeMetadata(
      makeLivestream({
        platforms: {
          youtube: {
            categoryId: '24',
            playlistIds: ['PLlocal'],
            playlistTitles: ['Sunday Services'],
          },
        },
      }),
      {
        title: 'Old title',
        description: 'Old description',
        tags: ['old'],
        privacyStatus: 'public',
        scheduledStartTime: '2026-07-01T18:00:00.000Z',
        lifeCycleStatus: 'ready',
        categoryId: '24',
      }
    );

    expect(patch).toBeNull();
  });

  it('returns null when the local row already matches YouTube', () => {
    const livestream = makeLivestream({
      title: 'Same title',
      description: 'Same description',
      tags: ['a'],
      visibility: 'private',
      scheduledStartTime: '2026-07-01T18:00:00.000Z',
      platforms: {
        youtube: {
          categoryId: '22',
          madeForKids: false,
          thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
        },
      },
      youtubeLifecycleStatus: 'ready',
    });

    expect(
      buildLivestreamPatchFromYouTubeMetadata(livestream, {
        title: 'Same title',
        description: 'Same description',
        tags: ['a'],
        privacyStatus: 'private',
        scheduledStartTime: '2026-07-01T18:00:00.000Z',
        lifeCycleStatus: 'ready',
        categoryId: '22',
        madeForKids: false,
        thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
      })
    ).toBeNull();
  });

  it('stores the YouTube thumbnail URL when none is saved locally', () => {
    const livestream = makeLivestream({
      title: 'Same title',
      description: 'Same description',
      tags: [],
      visibility: 'private',
      scheduledStartTime: '2026-07-01T18:00:00.000Z',
      youtubeLifecycleStatus: 'ready',
    });
    const signedUrl = 'https://i9.ytimg.com/vi/abc/maxresdefault.jpg?sqp=AAA&rs=BBB';

    const patch = buildLivestreamPatchFromYouTubeMetadata(livestream, {
      title: 'Same title',
      description: 'Same description',
      tags: [],
      privacyStatus: 'private',
      scheduledStartTime: '2026-07-01T18:00:00.000Z',
      lifeCycleStatus: 'ready',
      thumbnailUrl: signedUrl,
    });

    expect(patch).toEqual({ platformsPatch: { youtube: { thumbnailUrl: signedUrl } } });
  });

  it('updates the stored thumbnail URL when YouTube returns a new one', () => {
    const livestream = makeLivestream({
      title: 'Same title',
      description: 'Same description',
      tags: [],
      visibility: 'private',
      scheduledStartTime: '2026-07-01T18:00:00.000Z',
      youtubeLifecycleStatus: 'ready',
      platforms: {
        youtube: { thumbnailUrl: 'https://i9.ytimg.com/vi/abc/maxresdefault.jpg?sqp=OLD' },
      },
    });
    const nextUrl = 'https://i9.ytimg.com/vi/abc/maxresdefault.jpg?sqp=NEW';

    const patch = buildLivestreamPatchFromYouTubeMetadata(livestream, {
      title: 'Same title',
      description: 'Same description',
      tags: [],
      privacyStatus: 'private',
      scheduledStartTime: '2026-07-01T18:00:00.000Z',
      lifeCycleStatus: 'ready',
      thumbnailUrl: nextUrl,
    });

    expect(patch?.platformsPatch).toEqual({ youtube: { thumbnailUrl: nextUrl } });
  });

  describe('recently uploaded thumbnail', () => {
    const uploadedAt = '2026-07-01T12:00:00.000Z';
    const uploadedMs = Date.parse(uploadedAt);
    const savedUrl = 'https://i9.ytimg.com/vi/abc/maxresdefault.jpg?sqp=SAVED';
    const staleUrl = 'https://i9.ytimg.com/vi/abc/maxresdefault.jpg?sqp=STALE';

    function pull(nowMs: number) {
      const livestream = makeLivestream({
        title: 'Same title',
        description: 'Same description',
        tags: [],
        visibility: 'private',
        scheduledStartTime: '2026-07-01T18:00:00.000Z',
        youtubeLifecycleStatus: 'ready',
        platforms: { youtube: { thumbnailUrl: savedUrl, thumbnailUpdatedAt: uploadedAt } },
      });
      return buildLivestreamPatchFromYouTubeMetadata(
        livestream,
        {
          title: 'Same title',
          description: 'Same description',
          tags: [],
          privacyStatus: 'private',
          scheduledStartTime: '2026-07-01T18:00:00.000Z',
          lifeCycleStatus: 'ready',
          thumbnailUrl: staleUrl,
        },
        nowMs
      );
    }

    it('keeps the uploaded thumbnail when YouTube still reports a different URL', () => {
      expect(pull(uploadedMs + THUMBNAIL_UPLOAD_GRACE_MS - 1)).toBeNull();
    });

    it('accepts the YouTube thumbnail again once the grace window has passed', () => {
      const patch = pull(uploadedMs + THUMBNAIL_UPLOAD_GRACE_MS);
      expect(patch?.platformsPatch).toEqual({ youtube: { thumbnailUrl: staleUrl } });
    });
  });
});
