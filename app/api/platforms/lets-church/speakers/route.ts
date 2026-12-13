import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import {
  requireLetsChurchConnection,
  resolveLetsChurchChannelIdForSpeakers,
} from '@/lib/platforms/lets-church-api';
import {
  LETS_CHURCH_API_BASE,
  letsChurchAuthHeaders,
  letsChurchJsonHeaders,
  letsChurchUpstreamResponseStatus,
  readLetsChurchApiErrorDetails,
} from '@/lib/platforms/lets-church-http';
import type { ApiError, ApiResponse } from '@/types';
import type { LetsChurchSpeakerOption } from '@/lib/platforms/lets-church-options';

export type { LetsChurchSpeakerOption };

/**
 * Lists Let's Church speakers for the connected channel (or a historically used channel).
 * Pass `?channelId=` when remapping labels for an upload from a previous channel.
 * @param req - Incoming GET request.
 * @returns JSON list of speaker options.
 */
export async function GET(req: NextRequest) {
  const connection = await requireLetsChurchConnection(req);
  if (connection.ok === false) {
    return connection.response;
  }

  const requestedChannelId = req.nextUrl.searchParams.get('channelId');
  const channelId = await resolveLetsChurchChannelIdForSpeakers(
    connection.userId,
    connection.channelId,
    requestedChannelId
  );
  if (!channelId) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'channelId is not the connected channel or a channel used by your uploads',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  try {
    const response = await fetch(
      `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(channelId)}/speakers`,
      {
        method: 'GET',
        headers: letsChurchAuthHeaders(connection.apiKey),
        cache: 'no-store',
      }
    );

    if (!response.ok) {
      const status = letsChurchUpstreamResponseStatus(response.status);
      const errRes: ApiError = {
        error: status >= 500 ? 'Bad Gateway' : 'Bad Request',
        message: "Failed to load Let's Church speakers.",
        statusCode: status,
      };
      return NextResponse.json(errRes, { status });
    }

    const payload = (await response.json().catch(() => ({}))) as { speakers?: unknown };
    const speakers: LetsChurchSpeakerOption[] = [];
    if (Array.isArray(payload.speakers)) {
      for (const row of payload.speakers) {
        if (!row || typeof row !== 'object') continue;
        const id =
          typeof (row as { id?: unknown }).id === 'string'
            ? (row as { id: string }).id.trim()
            : '';
        const name =
          typeof (row as { name?: unknown }).name === 'string'
            ? (row as { name: string }).name.trim()
            : '';
        if (!id || !name) continue;
        speakers.push({
          id,
          name,
          slug:
            typeof (row as { slug?: unknown }).slug === 'string'
              ? (row as { slug: string }).slug.trim()
              : '',
        });
      }
    }

    const q = req.nextUrl.searchParams.get('q')?.trim().toLowerCase() ?? '';
    const filtered = q
      ? speakers.filter(
          (s) => s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q)
        )
      : speakers;

    const res: ApiResponse<LetsChurchSpeakerOption[]> = { data: filtered };
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    console.error('[GET /api/platforms/lets-church/speakers] Unexpected error:', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: "Failed to load Let's Church speakers",
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }
}

/**
 * Creates a Let's Church speaker on the connected channel.
 * @param req - Incoming POST with `{ name }`.
 * @returns Created speaker option.
 */
export async function POST(req: NextRequest) {
  const connection = await requireLetsChurchConnection(req);
  if (connection.ok === false) {
    return connection.response;
  }

  let body: { name?: unknown };
  try {
    body = (await req.json()) as { name?: unknown };
  } catch {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'Request body must be valid JSON',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'name is required',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  try {
    const response = await fetch(
      `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(connection.channelId)}/speakers`,
      {
        method: 'POST',
        headers: letsChurchJsonHeaders(connection.apiKey),
        body: JSON.stringify({
          name,
          idempotencyKey: randomUUID(),
        }),
      }
    );

    if (!response.ok) {
      const details = await readLetsChurchApiErrorDetails(response);
      const status = letsChurchUpstreamResponseStatus(response.status);
      const errRes: ApiError = {
        error: status >= 500 ? 'Bad Gateway' : 'Bad Request',
        message: details || "Failed to create Let's Church speaker.",
        statusCode: status,
      };
      return NextResponse.json(errRes, { status });
    }

    const payload = (await response.json().catch(() => ({}))) as { speaker?: unknown };
    const row = payload.speaker;
    if (!row || typeof row !== 'object') {
      const errRes: ApiError = {
        error: 'Bad Gateway',
        message: "Let's Church create speaker response was invalid.",
        statusCode: 502,
      };
      return NextResponse.json(errRes, { status: 502 });
    }

    const id =
      typeof (row as { id?: unknown }).id === 'string' ? (row as { id: string }).id.trim() : '';
    const createdName =
      typeof (row as { name?: unknown }).name === 'string'
        ? (row as { name: string }).name.trim()
        : name;
    if (!id) {
      const errRes: ApiError = {
        error: 'Bad Gateway',
        message: "Let's Church create speaker response was missing an id.",
        statusCode: 502,
      };
      return NextResponse.json(errRes, { status: 502 });
    }

    const option: LetsChurchSpeakerOption = {
      id,
      name: createdName || name,
      slug:
        typeof (row as { slug?: unknown }).slug === 'string'
          ? (row as { slug: string }).slug.trim()
          : '',
    };

    const res: ApiResponse<LetsChurchSpeakerOption> = { data: option };
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    console.error('[POST /api/platforms/lets-church/speakers] Unexpected error:', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: "Failed to create Let's Church speaker",
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }
}
