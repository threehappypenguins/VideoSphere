/**
 * Integration-style tests for POST /api/livestreams/[id]/schedule
 *
 * Mocks YouTube livestream API helpers and repositories to assert key-slot
 * assignment and missing-stream-key validation.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/api/auth', () => ({
  getAuthenticatedUserId: vi.fn(),
}));

vi.mock('@/lib/repositories/livestreams', () => ({
  getLivestreamById: vi.fn(),
  listArmedYouTubeLivestreamsForUser: vi.fn(),
  listScheduledOrLiveFacebookLivestreamsForUser: vi.fn(),
  getArmedFacebookLivestreamForUser: vi.fn(),
  updateLivestream: vi.fn(),
}));

vi.mock('@/lib/livestreams/arm-facebook-livestream', () => ({
  armFacebookLivestream: vi.fn(),
}));

vi.mock('@/lib/livestreams/facebook-deferred-arm-scheduler', () => ({
  syncFacebookDeferredArmSchedule: vi.fn(),
}));

vi.mock('@/lib/livestreams/facebook-livestream-feature', () => ({
  FACEBOOK_LIVESTREAM_SCHEDULING_ENABLED: true,
  isFacebookLivestreamSchedulingEnabled: () => true,
  preserveDisabledLivestreamTargets: () => [],
}));

vi.mock('@/lib/repositories/connected-accounts', () => ({
  getConnectedAccountWithTokens: vi.fn(),
}));

vi.mock('@/lib/platforms/token-refresh', () => ({
  refreshTokenIfNeeded: vi.fn(async (account: { accessToken: string }) => ({
    accessToken: account.accessToken,
    refreshToken: 'refresh',
  })),
}));

vi.mock('@/lib/platforms/youtube-api', () => ({
  requireYouTubeConnection: vi.fn(),
  youtubeUpstreamErrorResponse: vi.fn((details: string) =>
    Response.json({ error: 'Bad Gateway', message: details, statusCode: 502 }, { status: 502 })
  ),
}));

vi.mock('@/lib/livestreams/sync-youtube-broadcast', () => ({
  syncLivestreamMetadataToYouTube: vi.fn(),
}));

vi.mock('@/lib/platforms/youtube-livestream-api', () => ({
  scheduleYouTubeLiveBroadcast: vi.fn(),
  findYouTubeLiveStreamIdByKey: vi.fn(),
  bindYouTubeBroadcastToStream: vi.fn(),
  getYouTubeBroadcastLifecycleStatus: vi.fn(),
}));

import { syncLivestreamMetadataToYouTube } from '@/lib/livestreams/sync-youtube-broadcast';
import { armFacebookLivestream } from '@/lib/livestreams/arm-facebook-livestream';
import { syncFacebookDeferredArmSchedule } from '@/lib/livestreams/facebook-deferred-arm-scheduler';
import { POST } from '@/app/api/livestreams/[id]/schedule/route';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import {
  getLivestreamById,
  listArmedYouTubeLivestreamsForUser,
  listScheduledOrLiveFacebookLivestreamsForUser,
  getArmedFacebookLivestreamForUser,
  updateLivestream,
} from '@/lib/repositories/livestreams';
import { getConnectedAccountWithTokens } from '@/lib/repositories/connected-accounts';
import { requireYouTubeConnection } from '@/lib/platforms/youtube-api';
import {
  scheduleYouTubeLiveBroadcast,
  findYouTubeLiveStreamIdByKey,
  bindYouTubeBroadcastToStream,
  getYouTubeBroadcastLifecycleStatus,
} from '@/lib/platforms/youtube-livestream-api';
import type { ConnectedAccount, Livestream } from '@/types';

const USER_ID = 'user-123';
const LIVESTREAM_ID = 'livestream-abc';
const SCHEDULED_START = '2026-07-01T18:00:00.000Z';

function makeArmedLivestream(index: number, keySlot: 'main' | 'temp'): Livestream {
  return {
    id: `armed-${index}`,
    userId: USER_ID,
    status: 'scheduled',
    title: `Armed ${index}`,
    description: '',
    tags: [],
    visibility: 'public',
    targets: ['youtube'],
    platforms: {},
    scheduledStartTime: `2026-07-0${index + 1}T12:00:00.000Z`,
    keySlot,
    $createdAt: '2026-01-01T00:00:00.000Z',
    $updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function baseDraftLivestream(): Livestream {
  return {
    id: LIVESTREAM_ID,
    userId: USER_ID,
    status: 'draft',
    title: 'Sunday Service',
    description: 'Live worship',
    tags: ['church'],
    visibility: 'public',
    targets: ['youtube'],
    platforms: {},
    $createdAt: '2026-01-01T00:00:00.000Z',
    $updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeConnectedAccount(overrides: Partial<ConnectedAccount> = {}): ConnectedAccount {
  return {
    id: 'conn-yt',
    userId: USER_ID,
    platform: 'youtube',
    platformUserId: 'yt-channel',
    platformName: 'My Channel',
    tokenExpiry: new Date(Date.now() + 3600_000).toISOString(),
    hasRefreshToken: true,
    hasYoutubeMainStreamKey:
      overrides.youtubeMainStreamKey !== undefined
        ? Boolean(overrides.youtubeMainStreamKey?.trim())
        : true,
    hasYoutubeTempStreamKey:
      overrides.youtubeTempStreamKey !== undefined
        ? Boolean(overrides.youtubeTempStreamKey?.trim())
        : true,
    accessToken: 'access',
    refreshToken: 'refresh',
    youtubeMainStreamKey: 'main-stream-key',
    youtubeTempStreamKey: 'temp-stream-key',
    $createdAt: '2026-01-01T00:00:00.000Z',
    $updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeScheduleRequest(): NextRequest {
  const url = new URL(`http://localhost:3000/api/livestreams/${LIVESTREAM_ID}/schedule`);
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: 'videosphere_session=test',
    },
    body: JSON.stringify({ scheduledStartTime: SCHEDULED_START }),
  });
}

function makeParams(id = LIVESTREAM_ID) {
  return { params: Promise.resolve({ id }) };
}

function mockYouTubeScheduleSuccess(): void {
  vi.mocked(scheduleYouTubeLiveBroadcast).mockResolvedValue({
    ok: true,
    broadcastId: 'broadcast-1',
  });
  vi.mocked(findYouTubeLiveStreamIdByKey).mockResolvedValue({
    ok: true,
    streamId: 'stream-1',
  });
  vi.mocked(bindYouTubeBroadcastToStream).mockResolvedValue({ ok: true });
  vi.mocked(getYouTubeBroadcastLifecycleStatus).mockResolvedValue({
    ok: true,
    lifeCycleStatus: 'ready',
  });
  vi.mocked(syncLivestreamMetadataToYouTube).mockResolvedValue({ ok: true, droppedTags: [] });
}

describe('POST /api/livestreams/[id]/schedule', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthenticatedUserId).mockResolvedValue(USER_ID);
    vi.mocked(requireYouTubeConnection).mockResolvedValue({
      ok: true,
      accessToken: 'yt-access-token',
    });
    vi.mocked(getLivestreamById).mockResolvedValue(baseDraftLivestream());
    vi.mocked(getConnectedAccountWithTokens).mockResolvedValue(makeConnectedAccount());
    mockYouTubeScheduleSuccess();
    vi.mocked(updateLivestream).mockImplementation(async (_id, patch) => ({
      ...baseDraftLivestream(),
      ...patch,
      status: patch.status ?? 'draft',
    }));
    vi.mocked(listScheduledOrLiveFacebookLivestreamsForUser).mockResolvedValue([]);
    vi.mocked(getArmedFacebookLivestreamForUser).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    { armedCount: 0, expectedSlot: 'main' as const },
    { armedCount: 1, expectedSlot: 'temp' as const },
    { armedCount: 2, expectedSlot: 'temp' as const },
    { armedCount: 5, expectedSlot: 'temp' as const },
  ])(
    'assigns keySlot=$expectedSlot when $armedCount armed livestream(s) exist',
    async ({ armedCount, expectedSlot }) => {
      const armed = Array.from({ length: armedCount }, (_, i) =>
        makeArmedLivestream(i, i === 0 ? 'main' : 'temp')
      );
      vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue(armed);

      const res = await POST(makeScheduleRequest(), makeParams());
      expect(res.status).toBe(200);

      const finalUpdate = vi.mocked(updateLivestream).mock.calls.at(-1)?.[1];
      expect(finalUpdate?.keySlot).toBe(expectedSlot);
      expect(finalUpdate?.status).toBe('scheduled');
      expect(finalUpdate?.scheduledStartTime).toBe(SCHEDULED_START);
      expect(finalUpdate?.youtubeBroadcastId).toBe('broadcast-1');
      expect(finalUpdate?.youtubeBoundStreamId).toBe('stream-1');
    }
  );

  it('returns 400 when main stream key is missing and slot would be main', async () => {
    vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue([]);
    vi.mocked(getConnectedAccountWithTokens).mockResolvedValue(
      makeConnectedAccount({ youtubeMainStreamKey: undefined })
    );

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.message).toBe(
      'Add a main stream key on the Connections page before scheduling a livestream.'
    );
    expect(scheduleYouTubeLiveBroadcast).not.toHaveBeenCalled();
    expect(updateLivestream).not.toHaveBeenCalled();
  });

  it('returns 400 when temp stream key is missing and slot would be temp', async () => {
    vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue([
      makeArmedLivestream(0, 'main'),
    ]);
    vi.mocked(getConnectedAccountWithTokens).mockResolvedValue(
      makeConnectedAccount({ youtubeTempStreamKey: undefined })
    );

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.message).toBe(
      'Add a temporary stream key on the Connections page before scheduling another livestream.'
    );
    expect(scheduleYouTubeLiveBroadcast).not.toHaveBeenCalled();
    expect(updateLivestream).not.toHaveBeenCalled();
  });

  it('returns 409 when livestream is not a draft', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      status: 'scheduled',
    });

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(409);
    expect((await res.json()).message).toBe('This livestream has already been scheduled.');
  });

  it('returns 502 without creating a YouTube broadcast when the stream key matches no live stream', async () => {
    vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue([]);
    vi.mocked(findYouTubeLiveStreamIdByKey).mockResolvedValue({
      ok: false,
      details: 'No YouTube live stream matched the provided stream key.',
    });

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(502);
    expect((await res.json()).message).toBe(
      'No YouTube live stream matched the provided stream key.'
    );
    expect(scheduleYouTubeLiveBroadcast).not.toHaveBeenCalled();
    expect(bindYouTubeBroadcastToStream).not.toHaveBeenCalled();
    expect(updateLivestream).not.toHaveBeenCalled();
  });

  it('syncs livestream metadata to YouTube after binding the broadcast', async () => {
    vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue([]);

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(200);

    expect(syncLivestreamMetadataToYouTube).toHaveBeenCalledWith(
      'yt-access-token',
      USER_ID,
      LIVESTREAM_ID,
      expect.objectContaining({ youtubeBroadcastId: 'broadcast-1' })
    );
  });

  it('persists auto-promote defaults when scheduling onto the temp key', async () => {
    vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue([
      makeArmedLivestream(0, 'main'),
    ]);

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(200);

    const finalUpdate = vi.mocked(updateLivestream).mock.calls.at(-1)?.[1];
    expect(finalUpdate?.keySlot).toBe('temp');
    expect(finalUpdate?.autoPromoteToMainKey).toBe(true);
    expect(finalUpdate?.autoPromoteToMainKeyMinutes).toBe(30);
  });

  it('returns 502 when YouTube metadata sync fails after binding', async () => {
    vi.mocked(listArmedYouTubeLivestreamsForUser).mockResolvedValue([]);
    vi.mocked(syncLivestreamMetadataToYouTube).mockResolvedValue({
      ok: false,
      details: 'quota exceeded',
    });

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(502);
    expect((await res.json()).message).toBe('quota exceeded');
  });

  it('returns 400 when targets include neither youtube nor facebook', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      targets: ['vimeo'],
    });

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe(
      'Livestream targets must include youtube or facebook to schedule'
    );
    expect(requireYouTubeConnection).not.toHaveBeenCalled();
    expect(updateLivestream).not.toHaveBeenCalled();
  });

  it('arms the first facebook-only livestream on schedule', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      targets: ['facebook'],
    });
    vi.mocked(getConnectedAccountWithTokens).mockImplementation(async (_userId, platform) => {
      if (platform === 'facebook') {
        return {
          ...makeConnectedAccount(),
          platform: 'facebook',
          facebookTargetType: 'page',
          facebookPageId: 'page-123',
        };
      }
      return makeConnectedAccount();
    });
    vi.mocked(updateLivestream).mockImplementation(async (_id, patch) => ({
      ...baseDraftLivestream(),
      targets: ['facebook'],
      ...patch,
      status: patch.status ?? 'draft',
    }));
    vi.mocked(armFacebookLivestream).mockResolvedValue({
      ok: true,
      livestream: {
        ...baseDraftLivestream(),
        targets: ['facebook'],
        status: 'scheduled',
        scheduledStartTime: SCHEDULED_START,
        facebookLiveVideoId: 'fb-video-1',
        facebookStreamUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/FB-1',
      },
      conflict: null,
    });

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(200);

    expect(requireYouTubeConnection).not.toHaveBeenCalled();
    expect(scheduleYouTubeLiveBroadcast).not.toHaveBeenCalled();
    expect(armFacebookLivestream).toHaveBeenCalled();
    expect(syncFacebookDeferredArmSchedule).not.toHaveBeenCalled();
  });

  it('defers facebook arm and schedules preparation for a second queued livestream', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      targets: ['facebook'],
    });
    vi.mocked(listScheduledOrLiveFacebookLivestreamsForUser).mockResolvedValue([
      {
        ...baseDraftLivestream(),
        id: 'existing-fb',
        status: 'scheduled',
        targets: ['facebook'],
        facebookLiveVideoId: 'fb-video-existing',
      },
    ]);
    const scheduledRow: Livestream = {
      ...baseDraftLivestream(),
      targets: ['facebook'],
      status: 'scheduled',
      scheduledStartTime: SCHEDULED_START,
      autoPromoteToMainKey: true,
      autoPromoteToMainKeyMinutes: 30,
    };
    vi.mocked(updateLivestream).mockResolvedValue(scheduledRow);

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(200);

    expect(armFacebookLivestream).not.toHaveBeenCalled();
    expect(syncFacebookDeferredArmSchedule).toHaveBeenCalledWith(scheduledRow);
    expect(vi.mocked(updateLivestream).mock.calls.at(-1)?.[1]).toMatchObject({
      autoPromoteToMainKey: true,
      autoPromoteToMainKeyMinutes: 30,
    });
  });

  it('returns 400 when scheduling a second facebook livestream with auto-preparation disabled', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      targets: ['facebook'],
      autoPromoteToMainKey: false,
    });
    vi.mocked(listScheduledOrLiveFacebookLivestreamsForUser).mockResolvedValue([
      {
        ...baseDraftLivestream(),
        id: 'existing-fb',
        status: 'scheduled',
        targets: ['facebook'],
      },
    ]);

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain('automatic stream preparation');
    expect(updateLivestream).not.toHaveBeenCalled();
  });

  it('returns 401 before scheduling when facebook is not connected', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      targets: ['facebook'],
    });
    vi.mocked(getConnectedAccountWithTokens).mockResolvedValue(null);

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(401);
    expect((await res.json()).message).toBe('Facebook is not connected');
    expect(updateLivestream).not.toHaveBeenCalled();
    expect(armFacebookLivestream).not.toHaveBeenCalled();
  });

  it('rolls back to draft when immediate facebook arm fails after scheduling', async () => {
    vi.mocked(getLivestreamById).mockResolvedValue({
      ...baseDraftLivestream(),
      targets: ['facebook'],
    });
    vi.mocked(getConnectedAccountWithTokens).mockImplementation(async (_userId, platform) => {
      if (platform === 'facebook') {
        return {
          ...makeConnectedAccount(),
          platform: 'facebook',
          accessToken: 'page-token',
          facebookTargetType: 'page',
          facebookPageId: 'page-123',
        };
      }
      return makeConnectedAccount();
    });
    vi.mocked(updateLivestream).mockImplementation(async (_id, patch) => ({
      ...baseDraftLivestream(),
      targets: ['facebook'],
      ...patch,
      status: patch.status ?? 'draft',
    }));
    vi.mocked(armFacebookLivestream).mockResolvedValue({
      ok: false,
      details: 'quota exceeded',
      statusCode: 502,
    });

    const res = await POST(makeScheduleRequest(), makeParams());
    expect(res.status).toBe(502);
    expect((await res.json()).message).toBe('quota exceeded');
    expect(updateLivestream).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ status: 'scheduled' })
    );
    expect(updateLivestream).toHaveBeenCalledWith(expect.any(String), { status: 'draft' });
  });
});
