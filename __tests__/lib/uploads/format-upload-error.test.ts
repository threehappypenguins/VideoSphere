import { describe, expect, it } from 'vitest';
import { formatUploadError } from '@/lib/uploads/format-upload-error';

describe('formatUploadError', () => {
  it('returns short messages unchanged with no details', () => {
    expect(formatUploadError('Upload failed')).toEqual({
      summary: 'Upload failed',
      details: null,
    });
  });

  it('splits a Cloudflare 504 JSON payload into summary and pretty details', () => {
    const message =
      'SERMONAUDIO_S3_SIGN_PART_FAILED: Failed to sign SermonAudio multipart part. (HTTP 504) Details: ' +
      '{"title":"Error 504: Gateway time-out","status":504,"retry_after":120}';
    const result = formatUploadError(message);
    expect(result.summary).toBe(
      'SERMONAUDIO_S3_SIGN_PART_FAILED: Failed to sign SermonAudio multipart part. (HTTP 504). Try again in about 2 minutes.'
    );
    expect(result.details).toContain('SERMONAUDIO_S3_SIGN_PART_FAILED');
    expect(result.details).toContain('"retry_after": 120');
  });

  it('keeps the raw text as details when the payload is not JSON', () => {
    const result = formatUploadError('Failed (HTTP 500) Details: upstream exploded');
    expect(result.summary).toBe('Failed (HTTP 500)');
    expect(result.details).toBe('Failed (HTTP 500) Details: upstream exploded');
  });

  it('truncates very long messages and keeps the full text in details', () => {
    const long = 'x'.repeat(500);
    const result = formatUploadError(long);
    expect(result.summary.length).toBeLessThan(long.length);
    expect(result.summary.endsWith('…')).toBe(true);
    expect(result.details).toBe(long);
  });
});
