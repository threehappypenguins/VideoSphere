import { describe, expect, it } from 'vitest';
import {
  LETS_CHURCH_API_BASE,
  letsChurchJsonHeaders,
  resolveLetsChurchApiUrl,
  resolveLetsChurchSignedPartUrl,
} from '@/lib/platforms/lets-church-http';

describe('lets-church-http', () => {
  it('builds bearer JSON headers', () => {
    expect(letsChurchJsonHeaders('lc_abc')).toEqual({
      Authorization: 'Bearer lc_abc',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
  });

  it('resolves relative API paths against the LC base URL', () => {
    expect(resolveLetsChurchApiUrl('/me')).toBe(`${LETS_CHURCH_API_BASE}/me`);
  });

  it('rejects untrusted API hosts', () => {
    expect(resolveLetsChurchApiUrl('https://evil.example/me')).toBeNull();
  });

  it('allows lets.church and common storage hosts for signed parts', () => {
    expect(resolveLetsChurchSignedPartUrl('https://ingest.lets.church/part')).toBe(
      'https://ingest.lets.church/part'
    );
    expect(resolveLetsChurchSignedPartUrl('https://bucket.r2.cloudflarestorage.com/part')).toBe(
      'https://bucket.r2.cloudflarestorage.com/part'
    );
    expect(
      resolveLetsChurchSignedPartUrl(
        'https://s3.us-east-1.idrivee2.com/bucket/key?X-Amz-Signature=1'
      )
    ).toBe('https://s3.us-east-1.idrivee2.com/bucket/key?X-Amz-Signature=1');
    expect(resolveLetsChurchSignedPartUrl('https://q9z7.va.idrivee2-12.com/bucket/key')).toBe(
      'https://q9z7.va.idrivee2-12.com/bucket/key'
    );
    expect(resolveLetsChurchSignedPartUrl('https://evil.example/part')).toBeNull();
    expect(resolveLetsChurchSignedPartUrl('https://evil.idrivee2.example/part')).toBeNull();
    expect(resolveLetsChurchSignedPartUrl('https://ingest.lets.church:8443/part')).toBeNull();
    expect(resolveLetsChurchSignedPartUrl('https://ingest.lets.church:443/part')).toBe(
      'https://ingest.lets.church/part'
    );
  });
});
