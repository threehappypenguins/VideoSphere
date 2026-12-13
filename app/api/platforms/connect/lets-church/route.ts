import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import { LETS_CHURCH_TOKEN_EXPIRY } from '@/lib/platforms/lets-church';
import {
  LETS_CHURCH_API_BASE,
  letsChurchAuthHeaders,
  letsChurchUpstreamResponseStatus,
  readLetsChurchApiErrorDetails,
} from '@/lib/platforms/lets-church-http';
import {
  createConnectedAccount,
  getConnectedAccount,
  updateConnection,
} from '@/lib/repositories/connected-accounts';
import type { ConnectedAccountPublic } from '@/types';

interface ConnectLetsChurchBody {
  apiKey?: unknown;
  channelId?: unknown;
  label?: unknown;
}

/**
 * Connects or updates a Let's Church account using an API key and channel id.
 * @param req - Incoming POST request with `{ apiKey, channelId, label? }`.
 * @returns JSON with the public connected account shape, or a structured error.
 */
export async function POST(req: NextRequest) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not authenticated.' } },
      { status: 401 }
    );
  }

  let body: ConnectLetsChurchBody;
  try {
    body = (await req.json()) as ConnectLetsChurchBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 }
    );
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
  const label = typeof body.label === 'string' ? body.label.trim() : '';

  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'LETS_CHURCH_API_KEY_REQUIRED', message: 'apiKey is required.' },
      },
      { status: 400 }
    );
  }

  if (!channelId) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'LETS_CHURCH_CHANNEL_ID_REQUIRED',
          message: 'channelId is required.',
        },
      },
      { status: 400 }
    );
  }

  let channelName = channelId;
  try {
    const response = await fetch(`${LETS_CHURCH_API_BASE}/me`, {
      method: 'GET',
      headers: letsChurchAuthHeaders(apiKey),
      cache: 'no-store',
      redirect: 'error',
    });

    if (!response.ok) {
      const details = await readLetsChurchApiErrorDetails(response);
      if (response.status === 401 || response.status === 403) {
        return NextResponse.json(
          {
            ok: false,
            error: {
              code: 'LETS_CHURCH_CREDENTIALS_INVALID',
              message: "Let's Church API key could not be verified.",
              statusCode: response.status,
              ...(process.env.NODE_ENV === 'development' && details ? { details } : {}),
            },
          },
          { status: 400 }
        );
      }

      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'LETS_CHURCH_UPSTREAM_UNAVAILABLE',
            message: "Let's Church is temporarily unavailable. Try again in a few minutes.",
            statusCode: response.status,
            ...(process.env.NODE_ENV === 'development' && details ? { details } : {}),
          },
        },
        { status: letsChurchUpstreamResponseStatus(response.status) }
      );
    }

    const payload = (await response.json().catch(() => ({}))) as { channels?: unknown };
    let matched = false;
    if (Array.isArray(payload.channels)) {
      for (const row of payload.channels) {
        if (!row || typeof row !== 'object') continue;
        const id =
          typeof (row as { id?: unknown }).id === 'string'
            ? (row as { id: string }).id.trim()
            : '';
        if (id !== channelId) continue;
        matched = true;
        const name =
          typeof (row as { name?: unknown }).name === 'string'
            ? (row as { name: string }).name.trim()
            : '';
        if (name) {
          channelName = name;
        }
        break;
      }
    }

    if (!matched) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'LETS_CHURCH_CHANNEL_NOT_ALLOWED',
            message: 'The selected channel is not available for this API key.',
          },
        },
        { status: 400 }
      );
    }
  } catch (err) {
    console.error('[POST /api/platforms/connect/lets-church] Verify error:', err);
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'LETS_CHURCH_UPSTREAM_UNAVAILABLE',
          message: "Let's Church is temporarily unavailable. Try again in a few minutes.",
        },
      },
      { status: 503 }
    );
  }

  const platformName = label || channelName;

  try {
    const existing = await getConnectedAccount(userId, 'lets_church');
    let account: ConnectedAccountPublic | null;

    if (existing) {
      account = await updateConnection(
        existing.id,
        apiKey,
        '',
        LETS_CHURCH_TOKEN_EXPIRY,
        channelId,
        platformName
      );
      if (!account) {
        return NextResponse.json(
          {
            ok: false,
            error: {
              code: 'LETS_CHURCH_UPDATE_FAILED',
              message: "Failed to update the Let's Church connection.",
            },
          },
          { status: 500 }
        );
      }
    } else {
      account = await createConnectedAccount({
        userId,
        platform: 'lets_church',
        accessToken: apiKey,
        refreshToken: '',
        tokenExpiry: LETS_CHURCH_TOKEN_EXPIRY,
        platformUserId: channelId,
        platformName,
      });
    }

    return NextResponse.json({ ok: true, account }, { status: 200 });
  } catch (err) {
    console.error('[POST /api/platforms/connect/lets-church] Unexpected error:', err);
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'LETS_CHURCH_CONNECT_FAILED',
          message: "Failed to save the Let's Church connection.",
        },
      },
      { status: 500 }
    );
  }
}
