import { describe, expect, it } from 'vitest';
import {
  buildDraftSeriesFieldHelperText,
  draftHasSeriesOverrides,
  platformUsesSharedSeries,
  resolveDraftSeriesNameForPlatform,
  resolveDraftSeriesNameForStorage,
} from '@/lib/draft-series';

describe('draft-series', () => {
  it('platformUsesSharedSeries treats null and undefined as shared', () => {
    expect(platformUsesSharedSeries('youtube', {})).toBe(true);
    expect(platformUsesSharedSeries('youtube', { youtube: { playlistTitles: null } })).toBe(true);
    expect(
      platformUsesSharedSeries('youtube', { youtube: { playlistTitles: ['Advent'] } })
    ).toBe(false);
    expect(platformUsesSharedSeries('sermon_audio', { sermon_audio: { subtitle: null } })).toBe(
      true
    );
    expect(
      platformUsesSharedSeries('sermon_audio', { sermon_audio: { subtitle: 'Advent' } })
    ).toBe(false);
    expect(platformUsesSharedSeries('lets_church', { lets_church: { seriesTitle: null } })).toBe(
      true
    );
  });

  it('resolveDraftSeriesNameForStorage uses shared name when no overrides', () => {
    expect(
      resolveDraftSeriesNameForStorage({
        seriesName: 'Shared Series',
        targets: ['youtube', 'sermon_audio', 'lets_church'],
        platforms: {
          youtube: { playlistTitles: null },
          sermon_audio: { subtitle: null },
          lets_church: { seriesTitle: null },
        },
      })
    ).toBe('Shared Series');
  });

  it('resolveDraftSeriesNameForStorage promotes the first platform override', () => {
    expect(
      resolveDraftSeriesNameForStorage({
        seriesName: 'Stale',
        targets: ['youtube', 'sermon_audio'],
        platforms: {
          youtube: { playlistTitles: ['YT Series'] },
          sermon_audio: { subtitle: 'SA Series' },
        },
      })
    ).toBe('YT Series');
    expect(
      draftHasSeriesOverrides({
        seriesName: 'Stale',
        targets: ['sermon_audio'],
        platforms: { sermon_audio: { subtitle: 'SA Series' } },
      })
    ).toBe(true);
  });

  it('buildDraftSeriesFieldHelperText covers optional + create timing for selected platforms', () => {
    expect(buildDraftSeriesFieldHelperText(['lets_church'])).toBe(
      "Optional. Search or create a series. New names are created on Let's Church right away."
    );
    expect(buildDraftSeriesFieldHelperText(['youtube', 'sermon_audio', 'lets_church'])).toBe(
      "Optional. Search or create a playlist/series. New names are created on YouTube and SermonAudio when uploading, and on Let's Church right away."
    );
    expect(buildDraftSeriesFieldHelperText(['sermon_audio'])).toContain(
      'on SermonAudio when the sermon uploads'
    );
    expect(buildDraftSeriesFieldHelperText(['youtube'])).not.toMatch(/schedul/i);
  });

  it('resolveDraftSeriesNameForPlatform prefers override then shared', () => {
    expect(
      resolveDraftSeriesNameForPlatform(
        {
          seriesName: 'Shared',
          targets: ['sermon_audio'],
          platforms: { sermon_audio: { subtitle: null } },
        },
        'sermon_audio'
      )
    ).toBe('Shared');
    expect(
      resolveDraftSeriesNameForPlatform(
        {
          seriesName: 'Shared',
          targets: ['sermon_audio'],
          platforms: { sermon_audio: { subtitle: 'Override' } },
        },
        'sermon_audio'
      )
    ).toBe('Override');
  });
});
