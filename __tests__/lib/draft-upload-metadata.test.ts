import { describe, it, expect, vi } from 'vitest';
import { normalizeBackupFileNameSettings } from '@/lib/backup-filename';
import {
  assertDraftDocumentJsonWithinLimit,
  buildMetadataForPlatform,
  DraftDocumentTooLargeError,
  draftDocumentFromRow,
  MAX_DRAFT_DOCUMENT_CHARS,
  mergeDraftPlatforms,
  mergeDraftPlatformsPatch,
  normalizeDraftPlatforms,
  parseDraftTargetsAllowEmpty,
  parseDraftTargetsFromRequestBody,
  draftHasPersistableTitle,
  parseDraftPlatformsPatchBody,
  parsePlatformsFromRequestBody,
  parseTagsFromRequestBody,
  resolveDraftTitleForStorage,
  resolveSharedRootsForStorage,
  stringifyDraftDocumentForStorage,
  visibilityFromRow,
} from '@/lib/draft-upload-metadata';
import type { Draft, DraftPlatforms } from '@/types';

const defaultBackupNaming = normalizeBackupFileNameSettings(undefined);

describe('draft-upload-metadata', () => {
  it('resolveDraftTitleForStorage prefers first override when any titleOverride is set', () => {
    expect(
      resolveDraftTitleForStorage({
        title: ' Shared ',
        targets: ['youtube', 'vimeo'],
        platforms: {
          youtube: { titleOverride: 'YouTube only' },
          vimeo: { titleOverride: 'Vimeo only' },
        },
      })
    ).toBe('YouTube only');
  });

  it('resolveDraftTitleForStorage uses shared title when no overrides are present', () => {
    expect(
      resolveDraftTitleForStorage({
        title: ' Shared ',
        targets: ['youtube', 'vimeo'],
        platforms: {},
      })
    ).toBe('Shared');
  });

  it('resolveDraftTitleForStorage uses first non-empty override among selected targets', () => {
    expect(
      resolveDraftTitleForStorage({
        title: 'Stale shared',
        targets: ['youtube', 'vimeo', 'sermon_audio'],
        platforms: {
          vimeo: { titleOverride: 'Vimeo Title' },
          youtube: { titleOverride: 'YouTube Title' },
          sermon_audio: { titleOverride: 'SA Title' },
        },
      })
    ).toBe('YouTube Title');
  });

  it('resolveDraftTitleForStorage skips empty overrides and unselected targets', () => {
    expect(
      resolveDraftTitleForStorage({
        title: '   ',
        targets: ['facebook'],
        platforms: {
          youtube: { titleOverride: 'YouTube Title' },
          facebook: { titleOverride: 'Facebook Title' },
        },
      })
    ).toBe('Facebook Title');

    expect(
      draftHasPersistableTitle({
        title: '',
        targets: ['youtube'],
        platforms: { youtube: { titleOverride: '   ' } },
      })
    ).toBe(false);
  });

  it('assertDraftDocumentJsonWithinLimit throws when JSON exceeds storage column max', () => {
    const huge = 'z'.repeat(MAX_DRAFT_DOCUMENT_CHARS + 1);
    expect(() => assertDraftDocumentJsonWithinLimit(huge)).toThrow(DraftDocumentTooLargeError);
  });

  it('draftDocumentFromRow parses document JSON with top-level tags', () => {
    const doc = stringifyDraftDocumentForStorage({
      targets: ['youtube', 'vimeo'],
      title: 'T',
      description: 'D',
      visibility: 'unlisted',
      tags: ['a', 'b'],
      labels: [],
      platforms: { vimeo: { categoryUris: ['/categories/1'] } },
    });
    const row = { document: doc };
    expect(draftDocumentFromRow(row)).toEqual({
      targets: ['youtube', 'vimeo'],
      title: 'T',
      description: 'D',
      visibility: 'unlisted',
      tags: ['a', 'b'],
      labels: [],
      platforms: { vimeo: { categoryUris: ['/categories/1'] } },
      backupNaming: defaultBackupNaming,
      usedInUploadAt: undefined,
    });
  });

  it('draftDocumentFromRow ignores extra top-level row keys', () => {
    const doc = stringifyDraftDocumentForStorage({
      targets: ['youtube'],
      title: 'Only',
      description: '',
      visibility: 'private',
      tags: [],
      labels: [],
      platforms: {},
    });
    expect(
      draftDocumentFromRow({
        document: doc,
        title: 'IGNORED',
        description: 'IGNORED',
      }).title
    ).toBe('Only');
  });

  it('normalizeDraftPlatforms dedupes vimeo categoryUris in first-seen order', () => {
    expect(
      normalizeDraftPlatforms({
        vimeo: {
          categoryUris: [
            '/categories/animation',
            ' /categories/animation ',
            '/categories/music',
            '/categories/animation',
          ],
        },
      })
    ).toEqual({
      vimeo: { categoryUris: ['/categories/animation', '/categories/music'] },
    });
  });

  it('draftDocumentFromRow uses defaults when missing or invalid', () => {
    expect(draftDocumentFromRow({})).toEqual({
      targets: [],
      title: '',
      description: '',
      visibility: 'public',
      tags: [],
      labels: [],
      platforms: {},
      backupNaming: defaultBackupNaming,
    });
    expect(draftDocumentFromRow({ document: 'not-json' })).toEqual({
      targets: [],
      title: '',
      description: '',
      visibility: 'public',
      tags: [],
      labels: [],
      platforms: {},
      backupNaming: defaultBackupNaming,
    });
  });

  it('draftDocumentFromRow computes backupNaming datePrefixDate at parse time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-18T12:00:00.000Z'));
    expect(draftDocumentFromRow({}).backupNaming?.datePrefixDate).toBe('2026-06-18');

    vi.setSystemTime(new Date('2026-06-19T12:00:00.000Z'));
    expect(draftDocumentFromRow({ document: 'not-json' }).backupNaming?.datePrefixDate).toBe(
      '2026-06-19'
    );

    vi.useRealTimers();
  });

  it('draftDocumentFromRow migrates legacy per-platform tags to top-level tags', () => {
    const legacy = JSON.stringify({
      targets: ['youtube'],
      title: 'L',
      description: '',
      visibility: 'public',
      platforms: { youtube: { categoryId: '22', tags: ['legacy'] } },
    });
    expect(draftDocumentFromRow({ document: legacy }).tags).toEqual(['legacy']);
  });

  it('visibilityFromRow defaults invalid values to public', () => {
    expect(visibilityFromRow(undefined)).toBe('public');
    expect(visibilityFromRow('')).toBe('public');
    expect(visibilityFromRow('secret')).toBe('public');
    expect(visibilityFromRow('public')).toBe('public');
  });

  it('parseDraftTargetsFromRequestBody rejects invalid targets', () => {
    expect(parseDraftTargetsFromRequestBody('x')).toEqual({
      ok: false,
      error: 'targets must be a non-empty array of platform ids',
    });
    expect(parseDraftTargetsFromRequestBody([])).toEqual({
      ok: false,
      error:
        'targets must include at least one of: youtube, vimeo, google_drive, sftp, smb, sermon_audio, facebook, lets_church',
    });
    expect(parseDraftTargetsFromRequestBody(['youtube', 'youtube'])).toEqual({
      ok: true,
      value: ['youtube'],
    });
  });

  it('parseDraftTargetsAllowEmpty rejects non-array values', () => {
    expect(parseDraftTargetsAllowEmpty('x')).toEqual({
      ok: false,
      error: 'targets must be an array of platform ids',
    });
  });

  it('parseDraftTargetsAllowEmpty rejects unknown platform ids', () => {
    expect(parseDraftTargetsAllowEmpty(['youtube', 'tiktok'])).toEqual({
      ok: false,
      error: 'targets contains unknown platform ids',
    });
  });

  it('parseDraftTargetsAllowEmpty dedupes and allows an empty list', () => {
    expect(parseDraftTargetsAllowEmpty(['youtube', 'youtube', 'vimeo'])).toEqual({
      ok: true,
      value: ['youtube', 'vimeo'],
    });
    expect(parseDraftTargetsAllowEmpty([])).toEqual({
      ok: true,
      value: [],
    });
  });

  it('parseTagsFromRequestBody', () => {
    expect(parseTagsFromRequestBody(undefined)).toEqual({ ok: true, value: [] });
    expect(parseTagsFromRequestBody('x')).toEqual({
      ok: false,
      error: 'tags must be an array of strings',
    });
    expect(parseTagsFromRequestBody(['a', 1, 'b'])).toEqual({ ok: true, value: ['a', 'b'] });
  });

  it('parsePlatformsFromRequestBody rejects non-objects', () => {
    expect(parsePlatformsFromRequestBody('x')).toEqual({
      ok: false,
      error: 'platforms must be a JSON object',
    });
    expect(parsePlatformsFromRequestBody(undefined)).toEqual({ ok: true, value: {} });
  });

  it('parseDraftPlatformsPatchBody keeps empty strings for merge/clear semantics', () => {
    expect(parseDraftPlatformsPatchBody({ vimeo: { categoryUris: [] } })).toEqual({
      ok: true,
      value: { vimeo: { categoryUris: [] } },
    });
    expect(parsePlatformsFromRequestBody({ vimeo: { categoryUris: [] } })).toEqual({
      ok: true,
      value: {},
    });
  });

  it('parseDraftPlatformsPatchBody accepts null as empty patch', () => {
    expect(parseDraftPlatformsPatchBody(null)).toEqual({ ok: true, value: {} });
    expect(parseDraftPlatformsPatchBody('x')).toEqual({
      ok: false,
      error: 'platforms must be a JSON object',
    });
  });

  it('mergeDraftPlatforms deep-merges per platform', () => {
    const base: DraftPlatforms = {
      youtube: { categoryId: '22', madeForKids: false },
      vimeo: { categoryUris: ['/categories/a'] },
    };
    const patch: DraftPlatforms = {
      youtube: { categoryId: '10' },
    };
    expect(mergeDraftPlatforms(base, patch)).toEqual({
      youtube: { categoryId: '10', madeForKids: false },
      vimeo: { categoryUris: ['/categories/a'] },
    });
  });

  it('mergeDraftPlatformsPatch updates only keys present in patch', () => {
    const base: Draft['platforms'] = {
      youtube: { categoryId: '22', madeForKids: true },
    };
    expect(
      mergeDraftPlatformsPatch(base, {
        youtube: { categoryId: '10' },
      })
    ).toEqual({
      youtube: { categoryId: '10', madeForKids: true },
    });
  });

  it('mergeDraftPlatformsPatch can clear categoryUris with empty array', () => {
    const base: Draft['platforms'] = {
      vimeo: { categoryUris: ['/categories/x'] },
    };
    expect(mergeDraftPlatformsPatch(base, { vimeo: { categoryUris: [] } })).toEqual({
      vimeo: { categoryUris: undefined },
    });
  });

  it('mergeDraftPlatformsPatch can clear contentRating with null', () => {
    const base: Draft['platforms'] = {
      vimeo: { contentRating: ['safe'] },
    };
    expect(mergeDraftPlatformsPatch(base, { vimeo: { contentRating: null } })).toEqual({
      vimeo: { contentRating: undefined },
    });
  });

  it('mergeDraftPlatformsPatch dedupes vimeo categoryUris in first-seen order', () => {
    expect(
      mergeDraftPlatformsPatch(
        { vimeo: {} },
        {
          vimeo: {
            categoryUris: [
              '/categories/animation',
              ' /categories/animation ',
              '/categories/music',
              '/categories/animation',
            ],
          },
        }
      )
    ).toEqual({
      vimeo: { categoryUris: ['/categories/animation', '/categories/music'] },
    });
  });

  it('buildMetadataForPlatform copies shared tags to each platform', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube', 'sermon_audio'],
      title: '  Shared Title  ',
      description: '  Shared Description  ',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: { categoryId: '22' },
        sermon_audio: { speakerName: 'Rev. Smith', preachDate: '2026-06-01' },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').title).toBe('Shared Title');
    expect(buildMetadataForPlatform(draft, 'youtube').description).toBe('Shared Description');

    const sa = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(sa.title).toBe('Shared Title');
    expect(sa.fullTitle).toBe('Shared Title');
    expect(sa.description).toBe('Shared Description');
    expect(sa.moreInfoText).toBe('Shared Description');
  });

  it('buildMetadataForPlatform uses per-platform visibility overrides for YouTube and Vimeo', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube', 'vimeo'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: { visibilityOverride: 'private' },
        vimeo: { visibilityOverride: 'unlisted' },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').visibility).toBe('private');
    expect(buildMetadataForPlatform(draft, 'vimeo').visibility).toBe('unlisted');
  });

  it('buildMetadataForPlatform uses per-platform thumbnail overrides when set', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube', 'vimeo'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      thumbnailR2Key: 'draft-thumbnails/u1/d1/shared.jpg',
      thumbnailContentType: 'image/jpeg',
      platforms: {
        youtube: {
          thumbnailR2KeyOverride: 'draft-thumbnails/u1/d1/youtube.jpg',
          thumbnailContentTypeOverride: 'image/png',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').thumbnailR2Key).toBe(
      'draft-thumbnails/u1/d1/youtube.jpg'
    );
    expect(buildMetadataForPlatform(draft, 'youtube').thumbnailContentType).toBe('image/png');
    expect(buildMetadataForPlatform(draft, 'vimeo').thumbnailR2Key).toBe(
      'draft-thumbnails/u1/d1/shared.jpg'
    );
  });

  it('buildMetadataForPlatform does not fall back to shared thumbnail when override is explicitly empty', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube', 'vimeo'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      thumbnailR2Key: 'draft-thumbnails/u1/d1/shared.jpg',
      thumbnailContentType: 'image/jpeg',
      platforms: {
        youtube: { thumbnailR2KeyOverride: '' },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').thumbnailR2Key).toBeUndefined();
    expect(buildMetadataForPlatform(draft, 'vimeo').thumbnailR2Key).toBe(
      'draft-thumbnails/u1/d1/shared.jpg'
    );
  });

  it('buildMetadataForPlatform falls back to shared thumbnail when override is null', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube', 'vimeo'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      thumbnailR2Key: 'draft-thumbnails/u1/d1/shared.jpg',
      thumbnailContentType: 'image/jpeg',
      platforms: {
        youtube: {
          thumbnailR2KeyOverride: null,
          thumbnailContentTypeOverride: null,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').thumbnailR2Key).toBe(
      'draft-thumbnails/u1/d1/shared.jpg'
    );
    expect(buildMetadataForPlatform(draft, 'youtube').thumbnailContentType).toBe('image/jpeg');
  });

  it('normalizeDraftPlatforms preserves explicit empty thumbnailR2KeyOverride', () => {
    expect(
      normalizeDraftPlatforms({
        youtube: { thumbnailR2KeyOverride: '' },
        facebook: {
          thumbnailR2KeyOverride: '',
          thumbnailContentTypeOverride: '',
        },
      })
    ).toEqual({
      youtube: { thumbnailR2KeyOverride: '' },
      facebook: {
        thumbnailR2KeyOverride: '',
        thumbnailContentTypeOverride: '',
      },
    });
  });

  it('draftDocumentFromRow preserves explicit empty thumbnailR2KeyOverride', () => {
    const doc = draftDocumentFromRow({
      document: JSON.stringify({
        targets: ['youtube'],
        title: 'T',
        description: 'D',
        visibility: 'public',
        tags: [],
        thumbnailR2Key: 'draft-thumbnails/u1/d1/shared.jpg',
        platforms: {
          youtube: { thumbnailR2KeyOverride: '' },
        },
      }),
    });

    expect(doc.platforms.youtube).toEqual({ thumbnailR2KeyOverride: '' });
    expect(doc.thumbnailR2Key).toBe('draft-thumbnails/u1/d1/shared.jpg');
  });

  it('mergeDraftPlatformsPatch preserves explicit empty thumbnailR2KeyOverride', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          youtube: {
            thumbnailR2KeyOverride: 'draft-thumbnails/u1/d1/youtube.jpg',
            thumbnailContentTypeOverride: 'image/jpeg',
          },
        },
        {
          youtube: {
            thumbnailR2KeyOverride: '',
            thumbnailContentTypeOverride: '',
          },
        }
      )
    ).toEqual({
      youtube: {
        thumbnailR2KeyOverride: '',
        thumbnailContentTypeOverride: '',
      },
    });
  });

  it('mergeDraftPlatformsPatch clears thumbnail overrides when patch sends null', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          youtube: {
            categoryId: '22',
            thumbnailR2KeyOverride: 'draft-thumbnails/u1/d1/youtube.jpg',
            thumbnailContentTypeOverride: 'image/jpeg',
          },
          facebook: {
            thumbnailR2KeyOverride: 'draft-thumbnails/u1/d1/fb.jpg',
          },
        },
        {
          youtube: {
            thumbnailR2KeyOverride: null,
            thumbnailContentTypeOverride: null,
          },
          facebook: {
            thumbnailR2KeyOverride: null,
            thumbnailContentTypeOverride: null,
          },
        }
      )
    ).toEqual({
      youtube: { categoryId: '22' },
      facebook: {},
    });
  });

  it('mergeDraftPlatformsPatch preserves explicit empty descriptionOverride', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          youtube: { descriptionOverride: 'Old YT' },
          vimeo: { descriptionOverride: 'Old Vimeo' },
        },
        {
          youtube: { descriptionOverride: '' },
          vimeo: { descriptionOverride: 'Keep me' },
        }
      )
    ).toEqual({
      youtube: { descriptionOverride: '' },
      vimeo: { descriptionOverride: 'Keep me' },
    });
  });

  it('mergeDraftPlatformsPatch clears copy overrides when patch sends null', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          youtube: {
            categoryId: '22',
            titleOverride: 'YT',
            descriptionOverride: 'Desc',
            tagsOverride: ['a'],
            visibilityOverride: 'private',
          },
        },
        {
          youtube: {
            titleOverride: null,
            descriptionOverride: null,
            tagsOverride: null,
            visibilityOverride: null,
          },
        }
      )
    ).toEqual({
      youtube: { categoryId: '22' },
    });
  });

  it('mergeDraftPlatformsPatch leaves copy overrides unchanged when keys are omitted', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          youtube: {
            titleOverride: 'Keep title',
            descriptionOverride: 'Keep description',
          },
        },
        {
          youtube: { categoryId: '22' },
        }
      )
    ).toEqual({
      youtube: {
        categoryId: '22',
        titleOverride: 'Keep title',
        descriptionOverride: 'Keep description',
      },
    });
  });

  it('normalizeDraftPlatforms preserves explicit empty title and description overrides', () => {
    expect(
      normalizeDraftPlatforms({
        youtube: { titleOverride: '', descriptionOverride: '' },
      })
    ).toEqual({
      youtube: { titleOverride: '', descriptionOverride: '' },
    });
  });

  it('resolveSharedRootsForStorage rewrites roots from first platform overrides', () => {
    const resolved = resolveSharedRootsForStorage({
      title: 'Stale shared title',
      description: 'Stale shared description',
      tags: ['stale'],
      visibility: 'public',
      targets: ['youtube', 'vimeo'],
      platforms: {
        youtube: {
          titleOverride: 'YT Title',
          descriptionOverride: '',
          tagsOverride: ['yt-tag'],
          visibilityOverride: 'unlisted',
        },
        vimeo: {
          titleOverride: 'Vimeo Title',
          descriptionOverride: 'Vimeo Desc',
          tagsOverride: ['vimeo-tag'],
          visibilityOverride: 'private',
        },
      },
    });

    expect(resolved.title).toBe('YT Title');
    expect(resolved.description).toBe('');
    expect(resolved.tags).toEqual(['yt-tag']);
    expect(resolved.visibility).toBe('unlisted');
  });

  it('resolveSharedRootsForStorage promotes first series override to seriesName', () => {
    const resolved = resolveSharedRootsForStorage({
      title: 'T',
      description: '',
      tags: [],
      visibility: 'public',
      seriesName: 'Stale series',
      targets: ['youtube', 'sermon_audio'],
      platforms: {
        youtube: { playlistTitles: ['Advent'] },
        sermon_audio: { subtitle: 'Romans' },
      },
    });

    expect(resolved.seriesName).toBe('Advent');
  });

  it('buildMetadataForPlatform keeps blank descriptionOverride instead of shared description', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube', 'vimeo'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: { descriptionOverride: 'YT Desc' },
        vimeo: { descriptionOverride: '' },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').description).toBe('YT Desc');
    expect(buildMetadataForPlatform(draft, 'vimeo').description).toBe('');
  });

  it('mergeDraftPlatformsPatch clears sermon_audio speakerID when patch sends null', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          sermon_audio: {
            speakerID: 42,
            speakerName: null,
          },
        },
        {
          sermon_audio: {
            speakerID: null,
          },
        }
      )
    ).toEqual({
      sermon_audio: {
        speakerName: null,
      },
    });
  });

  it('mergeDraftPlatformsPatch clears youtube playlist ids/titles and SA seriesID with null', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          youtube: {
            playlistIds: ['pl_1'],
            playlistTitles: ['Advent'],
          },
          sermon_audio: {
            seriesID: 9,
            subtitle: null,
          },
        },
        {
          youtube: {
            playlistIds: null,
            playlistTitles: null,
          },
          sermon_audio: {
            seriesID: null,
          },
        }
      )
    ).toEqual({
      youtube: {},
      sermon_audio: {
        subtitle: null,
      },
    });
  });

  it('mergeDraftPlatformsPatch clears sermon_audio displayTitle when patch sends null or empty', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          sermon_audio: {
            speakerName: 'Rev. Smith',
            displayTitle: 'Old short',
          },
        },
        {
          sermon_audio: {
            displayTitle: null,
          },
        }
      )
    ).toEqual({
      sermon_audio: {
        speakerName: 'Rev. Smith',
      },
    });

    expect(
      mergeDraftPlatformsPatch(
        {
          sermon_audio: {
            displayTitle: 'Old short',
          },
        },
        {
          sermon_audio: {
            displayTitle: '',
          },
        }
      )
    ).toEqual({
      sermon_audio: {},
    });
  });

  it('mergeDraftPlatformsPatch keeps sermon_audio displayTitle when the key is omitted', () => {
    expect(
      mergeDraftPlatformsPatch(
        {
          sermon_audio: {
            displayTitle: 'Old short',
            speakerName: 'Rev. Smith',
          },
        },
        {
          sermon_audio: {
            speakerName: 'Rev. Smith',
          },
        }
      )
    ).toEqual({
      sermon_audio: {
        displayTitle: 'Old short',
        speakerName: 'Rev. Smith',
      },
    });
  });

  it('buildMetadataForPlatform omits sermon_audio displayTitle when title is 30 chars or fewer', () => {
    const shortTitle = 'A'.repeat(30);
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: shortTitle,
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          displayTitle: 'Stale short',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.displayTitle).toBeUndefined();
  });

  it('resolveSharedRootsForStorage clears stale sermon_audio displayTitle when title is short', () => {
    const resolved = resolveSharedRootsForStorage({
      title: 'Short enough title here!!',
      description: '',
      tags: [],
      visibility: 'public',
      targets: ['sermon_audio'],
      platforms: {
        sermon_audio: {
          displayTitle: 'Should clear',
        },
      },
    });

    expect(resolved.platforms.sermon_audio?.displayTitle).toBeUndefined();
  });

  it('buildMetadataForPlatform passes playlistTitles and playlistIds for YouTube', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: {
          playlistTitles: ['My Show', 'Dup', 'dup'],
          playlistIds: ['PLabc123'],
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };
    const meta = buildMetadataForPlatform(draft, 'youtube');
    expect(meta.playlistTitles).toEqual(['My Show', 'Dup']);
    expect(meta.playlistIds).toEqual(['PLabc123']);
  });

  it('buildMetadataForPlatform passes recordingDate for YouTube from shared recordedDate', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      recordedDate: '2025-06-08',
      visibility: 'public',
      platforms: {
        youtube: {},
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').recordingDate).toBe('2025-06-08');
  });

  it('buildMetadataForPlatform prefers YouTube dateOverride over shared recordedDate', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      recordedDate: '2025-01-01',
      visibility: 'public',
      platforms: {
        youtube: {
          dateOverride: '2025-06-08',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').recordingDate).toBe('2025-06-08');
  });

  it('buildMetadataForPlatform suppresses backup date prefix/year folder for blank dateOverride', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sftp'],
      title: 'T',
      description: 'D',
      tags: [],
      recordedDate: '2025-01-01',
      visibility: 'public',
      backupNaming: {
        ...defaultBackupNaming,
        datePrefixEnabled: true,
        yearFolderEnabled: true,
        datePrefixDate: '2025-01-01',
      },
      platforms: {
        sftp: {
          dateOverride: '',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const naming = buildMetadataForPlatform(draft, 'sftp').backupNaming;
    expect(naming?.datePrefixEnabled).toBe(false);
    expect(naming?.yearFolderEnabled).toBe(false);
  });

  it('buildMetadataForPlatform omits recordingDate for YouTube when unset', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: {},
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').recordingDate).toBeUndefined();
  });

  it('normalizeDraftPlatforms migrates YouTube recordingDate into dateOverride', () => {
    expect(
      normalizeDraftPlatforms({
        youtube: { recordingDate: '2025-06-08' },
      }).youtube
    ).toEqual({ dateOverride: '2025-06-08' });
  });

  it('mergeDraftPlatformsPatch updates YouTube dateOverride from legacy recordingDate', () => {
    expect(
      mergeDraftPlatformsPatch({ youtube: {} }, { youtube: { recordingDate: '2025-06-08' } })
        .youtube?.dateOverride
    ).toBe('2025-06-08');
  });

  it('mergeDraftPlatformsPatch clears YouTube dateOverride with empty string', () => {
    expect(
      mergeDraftPlatformsPatch(
        { youtube: { dateOverride: '2025-06-08' } },
        { youtube: { dateOverride: '' } }
      ).youtube?.dateOverride
    ).toBe('');
  });

  it('mergeDraftPlatformsPatch persists YouTube isShort when true', () => {
    expect(
      mergeDraftPlatformsPatch({ youtube: {} }, { youtube: { isShort: true } }).youtube?.isShort
    ).toBe(true);
  });

  it('mergeDraftPlatformsPatch clears YouTube isShort when false', () => {
    expect(
      mergeDraftPlatformsPatch({ youtube: { isShort: true } }, { youtube: { isShort: false } })
        .youtube?.isShort
    ).toBeUndefined();
  });

  it('buildMetadataForPlatform passes isShort for YouTube when set', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: {
          isShort: true,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').isShort).toBe(true);
  });

  it('buildMetadataForPlatform passes notifySubscribers for YouTube when set false', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: {
          notifySubscribers: false,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').notifySubscribers).toBe(false);
  });

  it('buildMetadataForPlatform omits notifySubscribers for YouTube when unset', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {
        youtube: {},
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'youtube').notifySubscribers).toBeUndefined();
  });

  it('buildMetadataForPlatform omits playlistTitles when none are set', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: { youtube: { categoryId: '22' } },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };
    expect(buildMetadataForPlatform(draft, 'youtube').playlistTitles).toBeUndefined();
  });

  it('normalizeDraftPlatforms trims YouTube playlistTitles and playlistIds', () => {
    const parsed = parsePlatformsFromRequestBody({
      youtube: {
        playlistTitles: ['  a  ', 'b'],
        playlistIds: [' PL1 ', 'PL2'],
      },
    });
    expect(parsed.ok && parsed.value.youtube).toEqual({
      playlistTitles: ['a', 'b'],
      playlistIds: ['PL1', 'PL2'],
    });
  });

  it('normalizeDraftPlatforms preserves platforms.smb as an empty object', () => {
    const parsed = parsePlatformsFromRequestBody({
      youtube: { categoryId: '22' },
      smb: {},
    });
    expect(parsed.ok && parsed.value).toEqual({
      youtube: { categoryId: '22' },
      smb: {},
    });
  });

  it('normalizeDraftPlatforms preserves platforms.sftp as an empty object', () => {
    const parsed = parsePlatformsFromRequestBody({
      youtube: { categoryId: '22' },
      sftp: {},
    });
    expect(parsed.ok && parsed.value).toEqual({
      youtube: { categoryId: '22' },
      sftp: {},
    });
  });

  it('mergeDraftPlatforms carries sftp through', () => {
    const base: DraftPlatforms = {
      youtube: { categoryId: '22' },
      sftp: {},
    };
    expect(mergeDraftPlatforms(base, { sftp: {} })).toEqual({
      youtube: { categoryId: '22' },
      sftp: {},
    });
  });

  it('mergeDraftPlatformsPatch preserves platforms.sftp', () => {
    const base: DraftPlatforms = { youtube: { categoryId: '22' } };
    expect(mergeDraftPlatformsPatch(base, { sftp: {} })).toEqual({
      youtube: { categoryId: '22' },
      sftp: {},
    });
  });

  it('draftDocumentFromRow round-trips platforms.sftp', () => {
    const doc = draftDocumentFromRow({
      document: JSON.stringify({
        targets: ['sftp'],
        title: 'Backup',
        description: '',
        visibility: 'private',
        tags: [],
        platforms: { sftp: {} },
      }),
    });
    expect(doc.platforms.sftp).toEqual({});
  });

  it('buildMetadataForPlatform uses empty tags when draft has none', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['vimeo'],
      title: 'T',
      description: 'D',
      tags: [],
      visibility: 'public',
      platforms: {},
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };
    const meta = buildMetadataForPlatform(draft, 'vimeo');
    expect(meta.tags).toEqual([]);
  });

  it('normalizeDraftPlatforms normalizes sermon_audio fields', () => {
    expect(
      normalizeDraftPlatforms({
        sermon_audio: {
          speakerName: '  Rev. Smith  ',
          speakerID: 42,
          preachDate: '2026-01-15',
          eventType: 'Sunday Service',
          subtitle: ' Faith & Works ',
          seriesID: 12,
          bibleText: 'John 3:16',
          displayTitle: ' Short ',
          languageCode: 'en',
          autoPublishOnProcessed: false,
          publishDate: ' 2026-07-01T09:00:00-04:00 ',
          titleOverride: '  SA Title  ',
          descriptionOverride: ' SA Desc ',
          tagsOverride: ['  holy ', 'day'],
          thumbnailR2KeyOverride: ' draft-thumbnails/u1/d1/sa.jpg ',
          thumbnailContentTypeOverride: ' image/png ',
        },
      })
    ).toEqual({
      sermon_audio: {
        speakerName: 'Rev. Smith',
        speakerID: 42,
        dateOverride: '2026-01-15',
        eventType: 'Sunday Service',
        subtitle: 'Faith & Works',
        seriesID: 12,
        bibleText: 'John 3:16',
        displayTitle: 'Short',
        languageCode: 'en',
        autoPublishOnProcessed: false,
        publishTimestamp: Math.floor(Date.parse('2026-07-01T09:00:00-04:00') / 1000),
        titleOverride: 'SA Title',
        descriptionOverride: 'SA Desc',
        tagsOverride: ['holy', 'day'],
        thumbnailR2KeyOverride: 'draft-thumbnails/u1/d1/sa.jpg',
        thumbnailContentTypeOverride: 'image/png',
      },
    });
  });

  it('normalizeDraftPlatforms drops visibilityOverride from sermon_audio', () => {
    expect(
      normalizeDraftPlatforms({
        sermon_audio: {
          speakerName: 'Rev. Smith',
          preachDate: '2026-01-15',
          eventType: 'Sunday Service',
          visibilityOverride: 'private',
        },
      })
    ).toEqual({
      sermon_audio: {
        speakerName: 'Rev. Smith',
        dateOverride: '2026-01-15',
        eventType: 'Sunday Service',
      },
    });
  });

  it('normalizeDraftPlatforms normalizes sermon_audio crossPublish settings', () => {
    expect(
      normalizeDraftPlatforms({
        sermon_audio: {
          crossPublish: {
            enabled: true,
            facebook: {
              postLink: true,
              uploadFullVideo: true,
              linkMessage: ' Check this out ',
            },
          },
        },
      })
    ).toEqual({
      sermon_audio: {
        crossPublish: {
          enabled: true,
          facebook: {
            postLink: true,
            uploadFullVideo: true,
            linkMessage: 'Check this out',
          },
        },
      },
    });
  });

  it('buildMetadataForPlatform sermon_audio prefers overrides over shared values', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: ['shared-tag'],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          titleOverride: 'Override Title',
          descriptionOverride: 'Override Description',
          tagsOverride: ['override-tag'],
          speakerName: 'Rev. Smith',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.title).toBe('Override Title');
    expect(meta.fullTitle).toBe('Override Title');
    expect(meta.description).toBe('Override Description');
    expect(meta.moreInfoText).toBe('Override Description');
    expect(meta.tags).toEqual(['override-tag']);
    expect(meta.speakerName).toBe('Rev. Smith');
  });

  it('buildMetadataForPlatform sermon_audio falls back to shared values when overrides are absent', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: ['faith', 'hope'],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          speakerName: 'Rev. Smith',
          speakerID: 77,
          preachDate: '2026-06-01',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.title).toBe('Shared Title');
    expect(meta.fullTitle).toBe('Shared Title');
    expect(meta.description).toBe('Shared Description');
    expect(meta.moreInfoText).toBe('Shared Description');
    expect(meta.tags).toEqual(['faith', 'hope']);
    expect(meta.speakerName).toBe('Rev. Smith');
    expect(meta.speakerID).toBe(77);
    expect(meta.preachDate).toBe('2026-06-01');
  });

  it('buildMetadataForPlatform sermon_audio uses root speakerName when platform speakerName is cleared', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: [],
      speakerName: 'Rev. Shared',
      visibility: 'public',
      platforms: {
        sermon_audio: {
          speakerName: null,
          speakerID: 77,
          preachDate: '2026-06-01',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.speakerName).toBe('Rev. Shared');
    expect(meta.speakerID).toBe(77);
  });

  it('buildMetadataForPlatform youtube uses root seriesName when playlistTitles are cleared', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['youtube'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: [],
      seriesName: 'Advent Series',
      visibility: 'public',
      platforms: {
        youtube: {
          playlistTitles: null,
          playlistIds: null,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'youtube');
    expect(meta.playlistTitles).toEqual(['Advent Series']);
    expect(meta.playlistIds).toBeUndefined();
  });

  it('buildMetadataForPlatform sermon_audio uses root seriesName as subtitle when seriesID is cleared', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: [],
      seriesName: 'Advent Series',
      visibility: 'public',
      platforms: {
        sermon_audio: {
          subtitle: null,
          seriesID: null,
          preachDate: '2026-06-01',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.subtitle).toBe('Advent Series');
    expect(meta.seriesID).toBeUndefined();
  });

  it('buildMetadataForPlatform sermon_audio omits null speakerID so speakerName can create on upload', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: [],
      speakerName: 'Supercalifragilisticexpialidocious',
      visibility: 'public',
      platforms: {
        sermon_audio: {
          speakerName: null,
          speakerID: null,
          preachDate: '2026-06-01',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.speakerName).toBe('Supercalifragilisticexpialidocious');
    expect(meta.speakerID).toBeUndefined();
  });

  it('buildMetadataForPlatform sermon_audio defaults autoPublishOnProcessed to true when unset', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Title',
      description: 'Description',
      tags: [],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          speakerName: 'Rev. Smith',
          preachDate: '2026-06-01',
          eventType: 'Sunday Service',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'sermon_audio').autoPublishOnProcessed).toBe(true);
  });

  it('buildMetadataForPlatform sermon_audio respects autoPublishOnProcessed false', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Title',
      description: 'Description',
      tags: [],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          autoPublishOnProcessed: false,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'sermon_audio').autoPublishOnProcessed).toBe(false);
  });

  it('buildMetadataForPlatform sermon_audio includes publishTimestamp when set', () => {
    const publishTimestamp = 1_782_772_962;
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Title',
      description: 'Description',
      tags: [],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          speakerName: 'Rev. Smith',
          preachDate: '2026-06-01',
          publishTimestamp,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.publishTimestamp).toBe(publishTimestamp);
    expect(meta.autoPublishOnProcessed).toBe(false);
  });

  it('buildMetadataForPlatform sermon_audio includes crossPublish settings when set', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Title',
      description: 'Description',
      tags: [],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          crossPublish: {
            enabled: true,
            youtube: { uploadFullVideo: true, privacy: 'private' },
          },
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'sermon_audio').crossPublish).toEqual({
      enabled: true,
      youtube: { uploadFullVideo: true, privacy: 'private' },
    });
  });

  it('buildMetadataForPlatform sermon_audio includes series fields when set', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'Shared Title',
      description: 'Shared Description',
      tags: ['faith'],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          subtitle: 'Romans',
          seriesID: 55,
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'sermon_audio');
    expect(meta.subtitle).toBe('Romans');
    expect(meta.seriesID).toBe(55);
  });

  it('buildMetadataForPlatform sermon_audio joins tags as keywords', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'T',
      description: 'D',
      tags: ['faith', 'hope'],
      visibility: 'public',
      platforms: {
        sermon_audio: {
          speakerName: 'Rev. Smith',
        },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'sermon_audio').keywords).toBe('faith, hope');
  });

  it('buildMetadataForPlatform sermon_audio strips spaces and hash prefixes from keywords', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sermon_audio'],
      title: 'T',
      description: 'D',
      tags: ['this is', '#faith'],
      visibility: 'public',
      platforms: {},
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'sermon_audio').keywords).toBe('thisis, faith');
  });

  it('normalizeDraftPlatforms normalizes facebook fields', () => {
    expect(
      normalizeDraftPlatforms({
        facebook: {
          videoState: 'SCHEDULED',
          scheduledPublishTime: 1_700_000_000.9,
          titleOverride: ' FB title ',
          thumbnailR2KeyOverride: ' draft-thumbnails/u1/d1/fb.jpg ',
          thumbnailContentTypeOverride: ' image/jpeg ',
        },
      })
    ).toEqual({
      facebook: {
        videoState: 'SCHEDULED',
        scheduledPublishTime: 1_700_000_000,
        titleOverride: 'FB title',
        thumbnailR2KeyOverride: 'draft-thumbnails/u1/d1/fb.jpg',
        thumbnailContentTypeOverride: 'image/jpeg',
      },
    });
  });

  it('mergeDraftPlatformsPatch handles facebook patch keys', () => {
    const base: Draft['platforms'] = {
      facebook: {
        videoState: 'PUBLISHED',
        titleOverride: 'Old title',
      },
    };
    expect(
      mergeDraftPlatformsPatch(base, {
        facebook: {
          videoState: 'SCHEDULED',
          scheduledPublishTime: 1_800_000_000,
        },
      })
    ).toEqual({
      facebook: {
        videoState: 'SCHEDULED',
        scheduledPublishTime: 1_800_000_000,
        titleOverride: 'Old title',
      },
    });
  });

  it('buildMetadataForPlatform returns facebook-specific metadata', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['facebook'],
      title: 'Shared',
      description: 'Desc',
      tags: ['a'],
      visibility: 'public',
      platforms: {
        facebook: {
          videoState: 'SCHEDULED',
          scheduledPublishTime: 1_800_000_000,
          titleOverride: 'FB title',
        },
      },
      thumbnailR2Key: 'thumb/key.jpg',
      thumbnailContentType: 'image/jpeg',
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    const meta = buildMetadataForPlatform(draft, 'facebook');
    expect(meta.title).toBe('FB title');
    expect(meta.description).toBe('Desc');
    expect(meta.tags).toEqual([]);
    expect(meta.visibility).toBe('public');
    expect(meta.thumbnailR2Key).toBe('thumb/key.jpg');
    expect(meta.facebookVideoState).toBe('SCHEDULED');
    expect(meta.facebookScheduledPublishTime).toBe(1_800_000_000);
  });

  it('buildMetadataForPlatform uses backup title overrides for SFTP', () => {
    const draft: Draft = {
      id: 'd1',
      userId: 'u1',
      targets: ['sftp'],
      title: 'Shared Title',
      description: 'Desc',
      tags: [],
      visibility: 'public',
      platforms: {
        sftp: { titleOverride: 'Backup Title' },
      },
      $createdAt: '2000-01-01T00:00:00.000Z',
      $updatedAt: '2000-01-01T00:00:00.000Z',
    };

    expect(buildMetadataForPlatform(draft, 'sftp').title).toBe('Backup Title');
  });
});
