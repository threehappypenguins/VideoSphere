import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/api/auth';
import { startLetsChurchSpeakerAttributionRetry } from '@/lib/api/lets-church-speaker-attribution-retry';

/**
 * Allow long Let's Church transcriptReady polling inside `after()` on hosts that honor
 * route segment config (poll budget is ~3 hours).
 */
export const maxDuration = 10800;

/**
 * Retries Let's Church post-upload speaker attribution for a job whose LC row completed
 * but recorded a speaker-attribution failure (e.g. transcriptReady timeout).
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
    const result = await startLetsChurchSpeakerAttributionRetry({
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
        uploadId: result.uploadId,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error(
      '[POST /api/uploads/jobs/:id/retry-speaker-attribution] Unexpected error:',
      error
    );
    return NextResponse.json(
      { error: 'Failed to retry Let’s Church speaker attribution' },
      { status: 500 }
    );
  }
}
