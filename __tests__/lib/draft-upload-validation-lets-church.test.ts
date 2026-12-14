import { describe, expect, it } from 'vitest';
import { validateDraftForUpload } from '@/lib/draft-upload-validation';

describe('validateDraftForUpload lets_church', () => {
  it('requires a speaker when lets_church is targeted', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      visibility: 'public',
      targets: ['lets_church'],
      platforms: {
        lets_church: {},
      },
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'speakerName' }),
      ])
    );
  });

  it('passes when speakerId is set', () => {
    const issues = validateDraftForUpload({
      title: 'Sermon',
      description: '',
      tags: [],
      visibility: 'public',
      targets: ['lets_church'],
      platforms: {
        lets_church: {
          speakerId: 'speaker-1',
          speakerName: 'Pastor Lee',
        },
      },
    });

    expect(issues.filter((i) => i.field === 'speakerName' || i.field.startsWith('lets_church.'))).toEqual([]);
  });
});

