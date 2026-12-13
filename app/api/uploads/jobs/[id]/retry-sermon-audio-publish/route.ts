import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import { startSermonAudioPublishRetry } from '@/lib/api/sermon-audio-publish-retry';

/**
 * Allow long SermonAudio processing polls inside `after()` on hosts that honor
 * route segment config (poll budget is ~3 hours).
 */
export const maxDuration = 10800;

/**
 * Retries SermonAudio processing + publish for a job whose SA row already has a
 * remote sermon id but failed during post-upload processing/auto-publish.
 * Does not require the temporary R2 upload object.
 * @param request - Incoming POST request.
 * @param props - Route params with upload job id.
 * @returns 202 when retry was queued; 4xx/5xx on validation or server errors.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized: Please log in' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const result = await startSermonAudioPublishRetry({
      userId,
      jobId: id,
    });
    if (result.ok === false) {
      return NextResponse.json({ error: result.message }, { status: result.status });
    }

    return NextResponse.json(
      {
        jobId: id,
        platformUploadId: result.platformUploadId,
        sermonId: result.sermonId,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error(
      '[POST /api/uploads/jobs/:id/retry-sermon-audio-publish] Unexpected error:',
      error
    );
    return NextResponse.json(
      { error: 'Failed to retry SermonAudio publish' },
      { status: 500 }
    );
  }
}
