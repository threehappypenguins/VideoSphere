import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { requireLetsChurchConnection } from '@/lib/platforms/lets-church-api';
import {
  LETS_CHURCH_API_BASE,
  letsChurchAuthHeaders,
  letsChurchJsonHeaders,
  letsChurchUpstreamResponseStatus,
  readLetsChurchApiErrorDetails,
} from '@/lib/platforms/lets-church-http';
import type { ApiError, ApiResponse } from '@/types';
import type { LetsChurchSeriesOption } from '@/lib/platforms/lets-church-options';

export type { LetsChurchSeriesOption };

/**
 * Lists Let's Church series for the connected channel.
 * @param req - Incoming GET request with optional `q` query.
 * @returns JSON list of series options.
 */
export async function GET(req: NextRequest) {
  const connection = await requireLetsChurchConnection(req);
  if (connection.ok === false) {
    return connection.response;
  }

  const q = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  const url = new URL(
    `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(connection.channelId)}/series`
  );
  if (q) {
    url.searchParams.set('q', q);
  }

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: letsChurchAuthHeaders(connection.apiKey),
      cache: 'no-store',
    });

    if (!response.ok) {
      const status = letsChurchUpstreamResponseStatus(response.status);
      const errRes: ApiError = {
        error: status >= 500 ? 'Bad Gateway' : 'Bad Request',
        message: "Failed to load Let's Church series.",
        statusCode: status,
      };
      return NextResponse.json(errRes, { status });
    }

    const payload = (await response.json().catch(() => ({}))) as { series?: unknown };
    const series: LetsChurchSeriesOption[] = [];
    if (Array.isArray(payload.series)) {
      for (const row of payload.series) {
        if (!row || typeof row !== 'object') continue;
        const id =
          typeof (row as { id?: unknown }).id === 'string'
            ? (row as { id: string }).id.trim()
            : '';
        const title =
          typeof (row as { title?: unknown }).title === 'string'
            ? (row as { title: string }).title.trim()
            : '';
        if (!id || !title) continue;
        series.push({
          id,
          title,
          visibility:
            typeof (row as { visibility?: unknown }).visibility === 'string'
              ? (row as { visibility: string }).visibility
              : 'PUBLIC',
          uploadCount:
            typeof (row as { uploadCount?: unknown }).uploadCount === 'number'
              ? (row as { uploadCount: number }).uploadCount
              : 0,
        });
      }
    }

    const res: ApiResponse<LetsChurchSeriesOption[]> = { data: series };
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    console.error('[GET /api/platforms/lets-church/series] Unexpected error:', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: "Failed to load Let's Church series",
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }
}

/**
 * Creates a Let's Church series on the connected channel.
 * @param req - Incoming POST with `{ title, visibility? }`.
 * @returns Created series option.
 */
export async function POST(req: NextRequest) {
  const connection = await requireLetsChurchConnection(req);
  if (connection.ok === false) {
    return connection.response;
  }

  let body: { title?: unknown; visibility?: unknown };
  try {
    body = (await req.json()) as { title?: unknown; visibility?: unknown };
  } catch {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'Request body must be valid JSON',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'title is required',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  const visibility =
    body.visibility === 'PUBLIC' || body.visibility === 'UNLISTED' ? body.visibility : undefined;

  try {
    const response = await fetch(
      `${LETS_CHURCH_API_BASE}/channels/${encodeURIComponent(connection.channelId)}/series`,
      {
        method: 'POST',
        headers: letsChurchJsonHeaders(connection.apiKey),
        body: JSON.stringify({
          title,
          ...(visibility ? { visibility } : {}),
          idempotencyKey: randomUUID(),
        }),
      }
    );

    if (!response.ok) {
      const details = await readLetsChurchApiErrorDetails(response);
      const status = letsChurchUpstreamResponseStatus(response.status);
      const errRes: ApiError = {
        error: status >= 500 ? 'Bad Gateway' : 'Bad Request',
        message: details || "Failed to create Let's Church series.",
        statusCode: status,
      };
      return NextResponse.json(errRes, { status });
    }

    const payload = (await response.json().catch(() => ({}))) as { series?: unknown };
    const row = payload.series;
    if (!row || typeof row !== 'object') {
      const errRes: ApiError = {
        error: 'Bad Gateway',
        message: "Let's Church create series response was invalid.",
        statusCode: 502,
      };
      return NextResponse.json(errRes, { status: 502 });
    }

    const id =
      typeof (row as { id?: unknown }).id === 'string' ? (row as { id: string }).id.trim() : '';
    const createdTitle =
      typeof (row as { title?: unknown }).title === 'string'
        ? (row as { title: string }).title.trim()
        : title;
    if (!id) {
      const errRes: ApiError = {
        error: 'Bad Gateway',
        message: "Let's Church create series response was missing an id.",
        statusCode: 502,
      };
      return NextResponse.json(errRes, { status: 502 });
    }

    const option: LetsChurchSeriesOption = {
      id,
      title: createdTitle || title,
      visibility:
        typeof (row as { visibility?: unknown }).visibility === 'string'
          ? (row as { visibility: string }).visibility
          : visibility ?? 'PUBLIC',
      uploadCount:
        typeof (row as { uploadCount?: unknown }).uploadCount === 'number'
          ? (row as { uploadCount: number }).uploadCount
          : 0,
    };

    const res: ApiResponse<LetsChurchSeriesOption> = { data: option };
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    console.error('[POST /api/platforms/lets-church/series] Unexpected error:', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: "Failed to create Let's Church series",
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }
}
