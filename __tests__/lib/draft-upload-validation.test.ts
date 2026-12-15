import { describe, expect, it } from 'vitest';
import { validateDraftForUpload } from '@/lib/draft-upload-validation';

describe('validateDraftForUpload', () => {
  it('requires a shared title when one metadata platform is selected', () => {
    const issues = validateDraftForUpload({
      title: '  ',
      description: 'Desc',
      tags: [],
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: {
        sermon_audio: {
          speakerName: 'Rev. Smith',
          preachDate: '2026-06-01',
          eventType: 'Sunday Service',
          languageCode: 'en',
        },
      },
    });
    expect(issues.some((issue) => issue.field === 'title')).toBe(true);
  });

  it('requires per-platform titles when overrides are enabled', () => {
    const issues = validateDraftForUpload({
      title: 'Shared',
      description: 'Desc',
      tags: [],
      visibility: 'public',
      targets: ['youtube', 'vimeo'],
      platforms: {
        youtube: { titleOverride: 'YouTube title' },
        vimeo: { titleOverride: '' },
      },
    });
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'title:vimeo',
        message: 'Vimeo title is required before upload.',
      }),
    ]);
  });

  it('requires facebook title when per-platform overrides are enabled', () => {
    const issues = validateDraftForUpload({
      title: '',
      description: 'Desc',
      tags: [],
      visibility: 'public',
      targets: ['youtube', 'facebook'],
      platforms: {
        youtube: { titleOverride: 'YouTube title' },
        facebook: { titleOverride: '  ' },
      },
    });
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'title:facebook',
        message: 'Facebook title is required before upload.',
      }),
    ]);
  });

  it('requires SermonAudio speaker, date, event category, and language on upload', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: { sermon_audio: {} },
    });
    expect(issues.map((issue) => issue.field)).toEqual([
      'speakerName',
      'recordedDate',
      'sermon_audio.eventType',
      'sermon_audio.languageCode',
    ]);
  });

  it('accepts SermonAudio upload when only speakerID is set', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      recordedDate: '2026-06-01',
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: {
        sermon_audio: {
          speakerID: 42,
          eventType: 'Sunday Service',
          languageCode: 'en',
        },
      },
    });
    expect(issues.map((issue) => issue.field)).toEqual([]);
  });

  it('accepts shared speakerName for SermonAudio when platform speakerName is cleared', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      recordedDate: '2026-06-01',
      speakerName: 'Rev. Shared',
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: {
        sermon_audio: {
          speakerName: null,
          eventType: 'Sunday Service',
          languageCode: 'en',
        },
      },
    });
    expect(issues.map((issue) => issue.field)).toEqual([]);
  });

  it('flags shared speaker field when Let\'s Church speakerId is missing in shared mode', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      recordedDate: '2026-06-01',
      speakerName: 'Rev. Shared',
      visibility: 'public',
      targets: ['sermon_audio', 'lets_church'],
      platforms: {
        sermon_audio: {
          speakerName: null,
          speakerID: 42,
          eventType: 'Sunday Service',
          languageCode: 'en',
        },
        lets_church: {
          speakerName: null,
        },
      },
    });
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'speakerName',
        message: expect.stringMatching(/Let's Church/i),
      }),
    ]);
  });

  it('accepts legacy preachDate when recordedDate is unset', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: {
        sermon_audio: {
          speakerID: 42,
          preachDate: '2026-06-01',
          eventType: 'Sunday Service',
          languageCode: 'en',
        },
      },
    });
    expect(issues.map((issue) => issue.field)).toEqual([]);
  });

  it('accepts per-platform titleOverride when only one metadata platform is selected', () => {
    const issues = validateDraftForUpload({
      title: '',
      description: 'Desc',
      tags: [],
      recordedDate: '2026-06-01',
      speakerName: 'Rev. Smith',
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: {
        sermon_audio: {
          titleOverride: 'SA-only title',
          speakerName: null,
          eventType: 'Sunday Service',
          languageCode: 'en',
        },
      },
    });
    expect(issues.map((issue) => issue.field)).toEqual([]);
  });

  it('rejects unlisted shared privacy when Vimeo does not support unlisted', () => {
    const issues = validateDraftForUpload({
      title: 'Title',
      description: 'Desc',
      tags: [],
      targets: ['youtube', 'vimeo'],
      visibility: 'unlisted',
      platforms: {},
      vimeoSupportsUnlistedPrivacy: false,
    });
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'visibility',
        message: expect.stringMatching(/Unlisted is not available on your Vimeo plan/i),
      }),
    ]);
  });

  it('allows unlisted YouTube override when Vimeo does not support unlisted', () => {
    const issues = validateDraftForUpload({
      title: 'Title',
      description: 'Desc',
      tags: [],
      targets: ['youtube', 'vimeo'],
      visibility: 'public',
      platforms: {
        youtube: { visibilityOverride: 'unlisted' },
        vimeo: { visibilityOverride: 'private' },
      },
      vimeoSupportsUnlistedPrivacy: false,
    });
    expect(issues.map((issue) => issue.field)).toEqual([]);
  });
});
