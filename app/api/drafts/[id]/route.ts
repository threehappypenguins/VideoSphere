// =============================================================================
// GET    /api/drafts/[id]  — fetch a specific draft
// PATCH  /api/drafts/[id]  — partial update of a draft (only supplied fields changed)
// DELETE /api/drafts/[id]  — delete a specific draft
// =============================================================================
// Auth: reads the httpOnly session cookie and verifies the authenticated user id.
// Returns 401 if no valid session exists, 404 if the draft doesn't exist or
// is not owned by the authenticated user.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import { draftPlatformsWithThumbnailPreviewOverrides } from '@/lib/draft-thumbnail-previews';
import { getObjectUrl, deleteObject, isDraftThumbnailFinalKeyForUser } from '@/lib/r2';
import { getDraftById, updateDraft, deleteDraft } from '@/lib/repositories/drafts';
import {
  DraftDocumentTooLargeError,
  isPlatformUploadVisibility,
  MAX_DRAFT_TITLE_LENGTH,
  mergeDraftPlatformsPatch,
  parseBackupNamingFromRequestBody,
  parseDraftPlatformsPatchBody,
  parseDraftTargetsFromRequestBody,
  parseRecordedDateFromRequestBody,
  parseTagsFromRequestBody,
  resolveDraftTitleForStorage,
} from '@/lib/draft-upload-metadata';
import { parseDraftLabelsFromRequestBody } from '@/lib/draft-labels';
import { upsertDraftLabelsInLibrary } from '@/lib/repositories/users';
import type { ApiResponse, ApiError, Draft } from '@/types';

/**
 * Only presign thumbnail preview URLs for keys under this user/draft prefix (same check as
 * DELETE thumbnail cleanup). Used for both GET and PATCH responses.
 * - Key absent: return draft as-is (no thumbnail fields, no preview).
 * - Key fails prefix check: strip thumbnailR2Key/thumbnailContentType and omit preview.
 * - Key valid but presign fails (transient R2 error): retain thumbnail fields, omit preview URL.
 */
async function draftResponseWithThumbnailPreview(
  draft: Draft,
  userId: string,
  draftId: string
): Promise<Draft & { thumbnailPreviewUrl?: string }> {
  const platforms = await draftPlatformsWithThumbnailPreviewOverrides(
    draft.platforms,
    userId,
    draftId
  );
  const key = draft.thumbnailR2Key;
  if (!key) {
    return { ...draft, platforms };
  }
  if (!isDraftThumbnailFinalKeyForUser(key, userId, draftId)) {
    return {
      ...draft,
      platforms,
      thumbnailR2Key: undefined,
      thumbnailContentType: undefined,
    };
  }

  let thumbnailPreviewUrl: string | undefined;
  try {
    thumbnailPreviewUrl = await getObjectUrl(key);
  } catch {
    thumbnailPreviewUrl = undefined;
  }

  return {
    ...draft,
    platforms,
    ...(thumbnailPreviewUrl ? { thumbnailPreviewUrl } : {}),
  };
}

// ---------------------------------------------------------------------------
// GET /api/drafts/[id]
// ---------------------------------------------------------------------------

/**
 * Handles GET requests for this route.
 * @param req - The incoming request object.
 * @param props - Component props.
 * @returns A response describing the request result.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    const errRes: ApiError = {
      error: 'Unauthorized',
      message: 'Not authenticated',
      statusCode: 401,
    };
    return NextResponse.json(errRes, { status: 401 });
  }

  const { id } = await params;

  try {
    const draft = await getDraftById(id);
    if (!draft || draft.userId !== userId) {
      const errRes: ApiError = { error: 'Not Found', message: 'Draft not found', statusCode: 404 };
      return NextResponse.json(errRes, { status: 404 });
    }

    const data = await draftResponseWithThumbnailPreview(draft, userId, id);
    const response: ApiResponse<Draft> = { data };
    return NextResponse.json(response);
  } catch (err) {
    console.error('[GET /api/drafts/:id]', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: 'Failed to fetch draft',
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// PATCH /api/drafts/[id]  — partial update (only supplied fields are changed)
// ---------------------------------------------------------------------------

/**
 * Handles PATCH requests for this route.
 * @param req - The incoming request object.
 * @param props - Component props.
 * @returns A response describing the request result.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    const errRes: ApiError = {
      error: 'Unauthorized',
      message: 'Not authenticated',
      statusCode: 401,
    };
    return NextResponse.json(errRes, { status: 401 });
  }

  const { id } = await params;

  // Verify ownership before updating
  let existing: Draft | null;
  try {
    existing = await getDraftById(id);
  } catch (err) {
    console.error('[PATCH /api/drafts/:id] getDraftById', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: 'Failed to fetch draft',
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }

  if (!existing || existing.userId !== userId) {
    const errRes: ApiError = { error: 'Not Found', message: 'Draft not found', statusCode: 404 };
    return NextResponse.json(errRes, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'Invalid JSON body',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'Request body must be a JSON object',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  const {
    title,
    description,
    visibility,
    targets,
    platforms,
    tags,
    labels,
    recordedDate,
    speakerName,
    seriesName,
    backupNaming,
  } = body as Record<string, unknown>;

  // At least one field must be provided
  if (
    title === undefined &&
    description === undefined &&
    visibility === undefined &&
    targets === undefined &&
    platforms === undefined &&
    tags === undefined &&
    labels === undefined &&
    recordedDate === undefined &&
    speakerName === undefined &&
    seriesName === undefined &&
    backupNaming === undefined
  ) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message:
        'At least one field (title, description, visibility, targets, tags, labels, recordedDate, speakerName, seriesName, platforms, backupNaming) must be provided',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (title !== undefined && typeof title !== 'string') {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'title must be a string',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (
    title !== undefined &&
    typeof title === 'string' &&
    title.trim().length > MAX_DRAFT_TITLE_LENGTH
  ) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: `title must be at most ${MAX_DRAFT_TITLE_LENGTH} characters (YouTube limit)`,
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (description !== undefined && typeof description !== 'string') {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'description must be a string',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (visibility !== undefined && !isPlatformUploadVisibility(visibility)) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'visibility must be one of: public, unlisted, private',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  let parsedTargets: ReturnType<typeof parseDraftTargetsFromRequestBody> | undefined;
  if (targets !== undefined) {
    parsedTargets = parseDraftTargetsFromRequestBody(targets);
    if (parsedTargets.ok === false) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: parsedTargets.error,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  let parsedTags: ReturnType<typeof parseTagsFromRequestBody> | undefined;
  if (tags !== undefined) {
    parsedTags = parseTagsFromRequestBody(tags);
    if (parsedTags.ok === false) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: parsedTags.error,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  let parsedLabels: ReturnType<typeof parseDraftLabelsFromRequestBody> | undefined;
  if (labels !== undefined) {
    parsedLabels = parseDraftLabelsFromRequestBody(labels);
    if (parsedLabels.ok === false) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: parsedLabels.error,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  let platformsPatchParse: ReturnType<typeof parseDraftPlatformsPatchBody> | undefined;
  if (platforms !== undefined) {
    platformsPatchParse = parseDraftPlatformsPatchBody(platforms);
    if (platformsPatchParse.ok === false) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: platformsPatchParse.error,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  let backupNamingParse: ReturnType<typeof parseBackupNamingFromRequestBody> | undefined;
  if (backupNaming !== undefined) {
    backupNamingParse = parseBackupNamingFromRequestBody(backupNaming);
    if (backupNamingParse.ok === false) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: backupNamingParse.error,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  let recordedDateParse: ReturnType<typeof parseRecordedDateFromRequestBody> | undefined;
  if (recordedDate !== undefined) {
    recordedDateParse = parseRecordedDateFromRequestBody(recordedDate);
    if (recordedDateParse.ok === false) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: recordedDateParse.error,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  if (
    speakerName !== undefined &&
    speakerName !== null &&
    typeof speakerName !== 'string'
  ) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'speakerName must be a string, null, or omitted',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (
    seriesName !== undefined &&
    seriesName !== null &&
    typeof seriesName !== 'string'
  ) {
    const errRes: ApiError = {
      error: 'Bad Request',
      message: 'seriesName must be a string, null, or omitted',
      statusCode: 400,
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  if (title !== undefined || targets !== undefined || platforms !== undefined) {
    const mergedPlatforms =
      platformsPatchParse?.ok === true
        ? mergeDraftPlatformsPatch(existing.platforms, platformsPatchParse.value)
        : existing.platforms;
    const mergedTitle =
      title !== undefined && typeof title === 'string' ? title.trim() : existing.title;
    const mergedTargets = parsedTargets?.ok === true ? parsedTargets.value : [...existing.targets];

    const resolvedTitle = resolveDraftTitleForStorage({
      title: mergedTitle,
      targets: mergedTargets,
      platforms: mergedPlatforms,
    });

    if (resolvedTitle.length > MAX_DRAFT_TITLE_LENGTH) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: `title must be at most ${MAX_DRAFT_TITLE_LENGTH} characters (YouTube limit)`,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
  }

  try {
    const updated = await updateDraft(id, {
      ...(title !== undefined && { title: (title as string).trim() }),
      ...(description !== undefined && { description: description as string }),
      ...(isPlatformUploadVisibility(visibility) ? { visibility } : {}),
      ...(parsedTargets?.ok === true ? { targets: parsedTargets.value } : {}),
      ...(parsedTags?.ok === true ? { tags: parsedTags.value } : {}),
      ...(recordedDateParse?.ok === true
        ? {
            recordedDate:
              typeof recordedDateParse.value === 'string' ? recordedDateParse.value : null,
          }
        : {}),
      ...(speakerName === null
        ? { speakerName: null }
        : typeof speakerName === 'string'
          ? { speakerName }
          : {}),
      ...(seriesName === null
        ? { seriesName: null }
        : typeof seriesName === 'string'
          ? { seriesName }
          : {}),
      ...(parsedLabels?.ok === true ? { labels: parsedLabels.value } : {}),
      ...(platformsPatchParse?.ok === true ? { platformsPatch: platformsPatchParse.value } : {}),
      ...(backupNamingParse?.ok === true ? { backupNaming: backupNamingParse.value } : {}),
    });

    if (!updated) {
      const errRes: ApiError = { error: 'Not Found', message: 'Draft not found', statusCode: 404 };
      return NextResponse.json(errRes, { status: 404 });
    }

    if (parsedLabels?.ok === true && parsedLabels.value.length > 0) {
      try {
        await upsertDraftLabelsInLibrary(userId, parsedLabels.value);
      } catch (libraryErr) {
        // Best-effort: draft is already updated; avoid 500 misleading the client about PATCH success.
        console.error(
          '[PATCH /api/drafts/:id] Failed to upsert draft labels in library',
          libraryErr
        );
      }
    }

    // Presign only if updated.thumbnailR2Key passes isDraftThumbnailFinalKeyForUser (see helper).
    const data = await draftResponseWithThumbnailPreview(updated, userId, id);
    const response: ApiResponse<Draft> = {
      data,
      message: 'Draft updated',
    };
    return NextResponse.json(response);
  } catch (err) {
    if (err instanceof DraftDocumentTooLargeError) {
      const errRes: ApiError = {
        error: 'Bad Request',
        message: err.message,
        statusCode: 400,
      };
      return NextResponse.json(errRes, { status: 400 });
    }
    console.error('[PATCH /api/drafts/:id]', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: 'Failed to update draft',
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/drafts/[id]
// ---------------------------------------------------------------------------

/**
 * Handles DELETE requests for this route.
 * @param req - The incoming request object.
 * @param props - Component props.
 * @returns A response describing the request result.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    const errRes: ApiError = {
      error: 'Unauthorized',
      message: 'Not authenticated',
      statusCode: 401,
    };
    return NextResponse.json(errRes, { status: 401 });
  }

  const { id } = await params;

  // Verify ownership before deleting
  let existing: Draft | null;
  try {
    existing = await getDraftById(id);
  } catch (err) {
    console.error('[DELETE /api/drafts/:id] getDraftById', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: 'Failed to fetch draft',
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }

  if (!existing || existing.userId !== userId) {
    const errRes: ApiError = { error: 'Not Found', message: 'Draft not found', statusCode: 404 };
    return NextResponse.json(errRes, { status: 404 });
  }

  const thumbKey = existing.thumbnailR2Key;

  try {
    await deleteDraft(id);
  } catch (err) {
    console.error('[DELETE /api/drafts/:id]', err);
    const errRes: ApiError = {
      error: 'Internal Server Error',
      message: 'Failed to delete draft',
      statusCode: 500,
    };
    return NextResponse.json(errRes, { status: 500 });
  }

  // Best-effort R2 cleanup after confirmed DB delete. A failed deleteObject leaves an
  // orphaned object (storage cost only); doing it before deleteDraft risks a deleted
  // thumbnail on a still-existing draft if deleteDraft throws.
  if (thumbKey && isDraftThumbnailFinalKeyForUser(thumbKey, userId, id)) {
    await deleteObject(thumbKey).catch((e) => {
      console.error('[DELETE /api/drafts/:id] thumbnail cleanup', e);
    });
  }

  return NextResponse.json({ data: null, message: 'Draft deleted' }, { status: 200 });
}
