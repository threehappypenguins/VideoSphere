import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import { LETS_CHURCH_API_BASE, letsChurchJsonHeaders } from '@/lib/platforms/lets-church-http';
import { getConnectedAccountWithTokens } from '@/lib/repositories/connected-accounts';
import {
  findOwnedLetsChurchPlatformUploadByVideoId,
  userOwnsLetsChurchUploadForChannel,
} from '@/lib/repositories/platform-uploads';
import type { ApiError } from '@/types';

export { LETS_CHURCH_API_BASE, letsChurchJsonHeaders };

type LetsChurchConnectionResult =
  | { ok: true; userId: string; apiKey: string; channelId: string }
  | { ok: false; response: NextResponse };

/**
 * Resolves the authenticated user's Let's Church connection for API proxy routes.
 * @param req - Incoming request (session auth).
 * @returns API key and channel id, or an error response.
 */
export async function requireLetsChurchConnection(
  req: NextRequest
): Promise<LetsChurchConnectionResult> {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    const errRes: ApiError = {
      error: 'Unauthorized',
      message: 'Not authenticated',
      statusCode: 401,
    };
    return { ok: false, response: NextResponse.json(errRes, { status: 401 }) };
  }

  const account = await getConnectedAccountWithTokens(userId, 'lets_church');
  if (!account) {
    const errRes: ApiError = {
      error: 'Not Found',
      message: "Let's Church is not connected",
      statusCode: 404,
    };
    return { ok: false, response: NextResponse.json(errRes, { status: 404 }) };
  }

  const channelId = account.platformUserId.trim();
  if (!channelId) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: "Let's Church channel ID is missing on the connected account",
      statusCode: 400,
    };
    return { ok: false, response: NextResponse.json(errRes, { status: 400 }) };
  }

  const apiKey = account.accessToken.trim();
  if (!apiKey) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: "Let's Church API key is missing on the connected account",
      statusCode: 400,
    };
    return { ok: false, response: NextResponse.json(errRes, { status: 400 }) };
  }

  return { ok: true, userId, apiKey, channelId };
}

/**
 * Resolves which Let's Church channel to use for an existing upload id.
 * Requires a VideoSphere-owned `platform_upload` for `uploadId` so callers cannot
 * probe arbitrary Let's Church upload ids via the connected channel fallback.
 * Prefers the channel snapshotted on that row at distribute time so reconnecting
 * to a different channel does not break speaker-label history.
 * @param userId - Authenticated user id.
 * @param connectedChannelId - Channel on the current connection (fallback when owned row has no snapshot).
 * @param uploadId - Let's Church upload id (`platformVideoId`).
 * @returns Channel id for API calls, or `null` when the user does not own the upload.
 */
export async function resolveLetsChurchChannelIdForUpload(
  userId: string,
  connectedChannelId: string,
  uploadId: string
): Promise<string | null> {
  const owned = await findOwnedLetsChurchPlatformUploadByVideoId(userId, uploadId);
  if (!owned) return null;
  const stored = owned.letsChurchChannelId?.trim();
  if (stored) return stored;
  const connected = connectedChannelId.trim();
  return connected || null;
}

/**
 * Resolves a channel id for speaker list requests.
 * Allows the connected channel, or a channel previously used on an owned LC upload.
 * @param userId - Authenticated user id.
 * @param connectedChannelId - Channel on the current connection.
 * @param requestedChannelId - Optional `channelId` query value.
 * @returns Channel to query, or `null` when the request is not allowed.
 */
export async function resolveLetsChurchChannelIdForSpeakers(
  userId: string,
  connectedChannelId: string,
  requestedChannelId: string | null | undefined
): Promise<string | null> {
  const connected = connectedChannelId.trim();
  const requested = requestedChannelId?.trim() ?? '';
  if (!requested || requested === connected) {
    return connected || null;
  }
  if (await userOwnsLetsChurchUploadForChannel(userId, requested)) {
    return requested;
  }
  return null;
}

/**
 * Reads the connected Let's Church channel id for distribute-time snapshots.
 * @param userId - Authenticated user id.
 * @returns Channel id, or `undefined` when Let's Church is not connected.
 */
export async function getConnectedLetsChurchChannelId(
  userId: string
): Promise<string | undefined> {
  const account = await getConnectedAccountWithTokens(userId, 'lets_church');
  const channelId = account?.platformUserId?.trim();
  return channelId || undefined;
}
