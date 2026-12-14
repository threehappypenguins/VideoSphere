import { describe, expect, it } from 'vitest';
import {
  draftHasSpeakerOverrides,
  platformUsesSharedSpeaker,
  resolveDraftSpeakerNameForPlatform,
  resolveDraftSpeakerNameForStorage,
} from '@/lib/draft-speaker';

describe('draft-speaker', () => {
  it('platformUsesSharedSpeaker treats null and undefined as shared', () => {
    expect(platformUsesSharedSpeaker(undefined)).toBe(true);
    expect(platformUsesSharedSpeaker({ speakerName: null })).toBe(true);
    expect(platformUsesSharedSpeaker({ speakerName: 'Rev. Smith' })).toBe(false);
  });

  it('resolveDraftSpeakerNameForStorage uses shared name when no overrides', () => {
    expect(
      resolveDraftSpeakerNameForStorage({
        speakerName: 'Rev. Shared',
        targets: ['sermon_audio', 'lets_church'],
        platforms: {
          sermon_audio: { speakerName: null },
          lets_church: { speakerName: null },
        },
      })
    ).toBe('Rev. Shared');
  });

  it('resolveDraftSpeakerNameForStorage promotes the first platform override', () => {
    expect(
      resolveDraftSpeakerNameForStorage({
        speakerName: 'Stale',
        targets: ['sermon_audio', 'lets_church'],
        platforms: {
          sermon_audio: { speakerName: 'SA Speaker' },
          lets_church: { speakerName: 'LC Speaker' },
        },
      })
    ).toBe('SA Speaker');
    expect(
      draftHasSpeakerOverrides({
        speakerName: 'Stale',
        targets: ['sermon_audio', 'lets_church'],
        platforms: {
          sermon_audio: { speakerName: 'SA Speaker' },
        },
      })
    ).toBe(true);
  });

  it('resolveDraftSpeakerNameForPlatform prefers override then shared', () => {
    expect(
      resolveDraftSpeakerNameForPlatform(
        {
          speakerName: 'Shared',
          targets: ['sermon_audio'],
          platforms: { sermon_audio: { speakerName: null } },
        },
        'sermon_audio'
      )
    ).toBe('Shared');
    expect(
      resolveDraftSpeakerNameForPlatform(
        {
          speakerName: 'Shared',
          targets: ['sermon_audio'],
          platforms: { sermon_audio: { speakerName: 'Override' } },
        },
        'sermon_audio'
      )
    ).toBe('Override');
  });
});
