import { describe, expect, it } from 'vitest';
import {
  draftHasDateOverrides,
  parseRecordedDateFromRequestBody,
  resolveDraftDateForPlatform,
  resolveDraftDateForStorage,
} from '@/lib/draft-date';

describe('draft-date', () => {
  it('resolveDraftDateForStorage uses shared recordedDate when no overrides are set', () => {
    expect(
      resolveDraftDateForStorage({
        recordedDate: '2026-06-01',
        targets: ['youtube', 'sermon_audio'],
        platforms: {},
      })
    ).toBe('2026-06-01');
  });

  it('resolveDraftDateForStorage promotes the first non-empty override', () => {
    expect(
      resolveDraftDateForStorage({
        recordedDate: '2026-01-01',
        targets: ['youtube', 'sermon_audio'],
        platforms: {
          youtube: { dateOverride: '' },
          sermon_audio: { dateOverride: '2026-06-08' },
        },
      })
    ).toBe('2026-06-08');
  });

  it('draftHasDateOverrides is true when any selected platform has an override', () => {
    expect(
      draftHasDateOverrides({
        recordedDate: '2026-01-01',
        targets: ['youtube', 'vimeo'],
        platforms: { youtube: { dateOverride: '2026-06-08' } },
      })
    ).toBe(true);
  });

  it('resolveDraftDateForPlatform falls back to legacy preachDate', () => {
    expect(
      resolveDraftDateForPlatform(
        {
          targets: ['sermon_audio'],
          platforms: { sermon_audio: { preachDate: '2026-03-01' } },
        },
        'sermon_audio'
      )
    ).toBe('2026-03-01');
  });

  it('resolveDraftDateForPlatform returns undefined for platforms without dates', () => {
    expect(
      resolveDraftDateForPlatform(
        {
          recordedDate: '2026-06-01',
          targets: ['vimeo'],
          platforms: {},
        },
        'vimeo'
      )
    ).toBeUndefined();
  });
});

describe('parseRecordedDateFromRequestBody', () => {
  it('accepts a valid YYYY-MM-DD string', () => {
    expect(parseRecordedDateFromRequestBody(' 2026-06-08 ')).toEqual({
      ok: true,
      value: '2026-06-08',
    });
  });

  it('treats omitted (undefined) as unset, not a clear', () => {
    expect(parseRecordedDateFromRequestBody(undefined)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it('treats null and blank strings as clear', () => {
    expect(parseRecordedDateFromRequestBody(null)).toEqual({ ok: true, value: null });
    expect(parseRecordedDateFromRequestBody('')).toEqual({ ok: true, value: null });
    expect(parseRecordedDateFromRequestBody('   ')).toEqual({ ok: true, value: null });
  });

  it('rejects malformed calendar dates', () => {
    expect(parseRecordedDateFromRequestBody('06/08/2026')).toEqual({
      ok: false,
      error: 'recordedDate must be a valid calendar date in YYYY-MM-DD format',
    });
    expect(parseRecordedDateFromRequestBody('2026-13-01')).toEqual({
      ok: false,
      error: 'recordedDate must be a valid calendar date in YYYY-MM-DD format',
    });
    expect(parseRecordedDateFromRequestBody('not-a-date')).toEqual({
      ok: false,
      error: 'recordedDate must be a valid calendar date in YYYY-MM-DD format',
    });
  });

  it('rejects non-string non-null values', () => {
    expect(parseRecordedDateFromRequestBody(20260608)).toEqual({
      ok: false,
      error: 'recordedDate must be a YYYY-MM-DD string, null, or omitted',
    });
  });
});
