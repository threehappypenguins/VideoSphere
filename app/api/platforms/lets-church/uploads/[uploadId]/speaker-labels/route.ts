import { NextRequest, NextResponse } from 'next/server';
import {
  requireLetsChurchConnection,
  resolveLetsChurchChannelIdForUpload,
} from '@/lib/platforms/lets-church-api';
import {
  getLetsChurchSpeakerLabels,
  putLetsChurchSpeakerLabels,
} from '@/lib/platforms/lets-church';
import type { ApiError, ApiResponse } from '@/types';

interface RouteContext {
  params: Promise<{ uploadId: string }>;
}

/**
 * Loads diarized speaker labels for a Let's Church upload.
 * Uses the channel snapshotted on the platform_upload row when present so reconnecting
 * to a different channel does not query the wrong channel.
 * @param req - Incoming GET request.
 * @param context - Route params with upload id.
 * @returns Speaker labels payload.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  const connection = await requireLetsChurchConnection(req);
  if (connection.ok === false) {
    return connection.response;
  }

  const { uploadId: rawUploadId } = await context.params;
  const uploadId = rawUploadId?.trim() ?? '';
  if (!uploadId) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'uploadId is required',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  try {
    const channelId = await resolveLetsChurchChannelIdForUpload(
      connection.userId,
      connection.channelId,
      uploadId
    );
    if (!channelId) {
      const errRes: ApiError = {
        error: 'Not Found',
        message: "Let's Church upload not found for this account",
        statusCode: 404,
      };
      return NextResponse.json(errRes, { status: 404 });
    }
    const data = await getLetsChurchSpeakerLabels({
      apiKey: connection.apiKey,
      channelId,
      uploadId,
    });
    const res: ApiResponse<typeof data & { channelId: string }> = {
      data: { ...data, channelId },
    };
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    console.error(
      '[GET /api/platforms/lets-church/uploads/[uploadId]/speaker-labels] Unexpected error:',
      err
    );
    const message =
      err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
        ? err.message
        : "Failed to load Let's Church speaker labels";
    const statusCode =
      err && typeof err === 'object' && 'statusCode' in err && typeof err.statusCode === 'number'
        ? err.statusCode
        : 500;
    const errRes: ApiError = {
      error: statusCode >= 500 ? 'Internal Server Error' : 'Bad Request',
      message,
      statusCode,
    };
    return NextResponse.json(errRes, { status: statusCode >= 400 ? statusCode : 500 });
  }
}

/**
 * Updates speaker-label mappings for a Let's Church upload.
 * @param req - Incoming PUT with `{ labels: [{ label, speakerId }] }`.
 * @param context - Route params with upload id.
 * @returns Updated speaker labels payload.
 */
export async function PUT(req: NextRequest, context: RouteContext) {
  const connection = await requireLetsChurchConnection(req);
  if (connection.ok === false) {
    return connection.response;
  }

  const { uploadId: rawUploadId } = await context.params;
  const uploadId = rawUploadId?.trim() ?? '';
  if (!uploadId) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'uploadId is required',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  let body: { labels?: unknown };
  try {
    body = (await req.json()) as { labels?: unknown };
  } catch {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'Request body must be valid JSON',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (!Array.isArray(body.labels) || body.labels.length === 0) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'labels must be a non-empty array',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  const labels: Array<{ label: string; speakerId: string | null }> = [];
  for (const row of body.labels) {
    if (!row || typeof row !== 'object') continue;
    const label =
      typeof (row as { label?: unknown }).label === 'string'
        ? (row as { label: string }).label.trim()
        : '';
    if (!label) continue;
    const speakerRaw = (row as { speakerId?: unknown }).speakerId;
    const speakerId =
      speakerRaw === null
        ? null
        : typeof speakerRaw === 'string' && speakerRaw.trim()
          ? speakerRaw.trim()
          : null;
    labels.push({ label, speakerId });
  }

  if (labels.length === 0) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'labels must include at least one valid label',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  try {
    const channelId = await resolveLetsChurchChannelIdForUpload(
      connection.userId,
      connection.channelId,
      uploadId
    );
    if (!channelId) {
      const errRes: ApiError = {
        error: 'Not Found',
        message: "Let's Church upload not found for this account",
        statusCode: 404,
      };
      return NextResponse.json(errRes, { status: 404 });
    }
    await putLetsChurchSpeakerLabels({
      apiKey: connection.apiKey,
      channelId,
      uploadId,
      labels,
    });
    const data = await getLetsChurchSpeakerLabels({
      apiKey: connection.apiKey,
      channelId,
      uploadId,
    });
    const res: ApiResponse<typeof data & { channelId: string }> = {
      data: { ...data, channelId },
    };
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    console.error(
      '[PUT /api/platforms/lets-church/uploads/[uploadId]/speaker-labels] Unexpected error:',
      err
    );
    const message =
      err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
        ? err.message
        : "Failed to update Let's Church speaker labels";
    const statusCode =
      err && typeof err === 'object' && 'statusCode' in err && typeof err.statusCode === 'number'
        ? err.statusCode
        : 500;
    const errRes: ApiError = {
      error: statusCode >= 500 ? 'Internal Server Error' : 'Bad Request',
      message,
      statusCode,
    };
    return NextResponse.json(errRes, { status: statusCode >= 400 ? statusCode : 500 });
  }
}
