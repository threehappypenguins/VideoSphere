import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import {
  LETS_CHURCH_API_BASE,
  letsChurchAuthHeaders,
  letsChurchUpstreamResponseStatus,
  readLetsChurchApiErrorDetails,
} from '@/lib/platforms/lets-church-http';

interface VerifyLetsChurchBody {
  apiKey?: unknown;
}

interface LetsChurchChannel {
  id: string;
  name: string;
  slug: string;
}

/**
 * Verifies a Let's Church API key via GET /me and returns uploadable channels.
 * @param req - Incoming POST request with `{ apiKey }`.
 * @returns Username and channels, or a structured error.
 */
export async function POST(req: NextRequest) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not authenticated.' } },
      { status: 401 }
    );
  }

  let body: VerifyLetsChurchBody;
  try {
    body = (await req.json()) as VerifyLetsChurchBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 }
    );
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'LETS_CHURCH_API_KEY_REQUIRED', message: 'apiKey is required.' },
      },
      { status: 400 }
    );
  }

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

    const payload = (await response.json().catch(() => ({}))) as {
      username?: unknown;
      channels?: unknown;
    };

    const channels: LetsChurchChannel[] = [];
    if (Array.isArray(payload.channels)) {
      for (const row of payload.channels) {
        if (!row || typeof row !== 'object') continue;
        const id =
          typeof (row as { id?: unknown }).id === 'string'
            ? (row as { id: string }).id.trim()
            : '';
        const name =
          typeof (row as { name?: unknown }).name === 'string'
            ? (row as { name: string }).name.trim()
            : '';
        const slug =
          typeof (row as { slug?: unknown }).slug === 'string'
            ? (row as { slug: string }).slug.trim()
            : '';
        if (!id) continue;
        channels.push({ id, name: name || id, slug: slug || id });
      }
    }

    return NextResponse.json({
      ok: true,
      username: typeof payload.username === 'string' ? payload.username : null,
      channels,
    });
  } catch (err) {
    console.error('[POST /api/platforms/connect/lets-church/verify] Unexpected error:', err);
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'LETS_CHURCH_VERIFY_FAILED',
          message: "Failed to verify the Let's Church API key.",
        },
      },
      { status: 500 }
    );
  }
}
