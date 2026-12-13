import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import { LETS_CHURCH_API_BASE, letsChurchJsonHeaders } from '@/lib/platforms/lets-church-http';
import { getConnectedAccountWithTokens } from '@/lib/repositories/connected-accounts';
import type { ApiError } from '@/types';

export { LETS_CHURCH_API_BASE, letsChurchJsonHeaders };

type LetsChurchConnectionResult =
  | { ok: true; apiKey: string; channelId: string }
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

  return { ok: true, apiKey, channelId };
}
