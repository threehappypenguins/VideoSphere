/** Let's Church REST API origin. */
export const LETS_CHURCH_API_BASE = 'https://lets.church/api/v1';

const LETS_CHURCH_API_HOSTNAME = new URL(LETS_CHURCH_API_BASE).hostname;

/**
 * Builds JSON request headers for Let's Church API calls.
 * @param apiKey - Bearer API key (`lc_…`).
 * @returns Headers object for `fetch`.
 */
export function letsChurchJsonHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

/**
 * Builds Authorization-only headers (no Content-Type) for Let's Church GET calls.
 * @param apiKey - Bearer API key (`lc_…`).
 * @returns Headers object for `fetch`.
 */
export function letsChurchAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
}

function isLetsChurchHostname(hostname: string): boolean {
  return hostname === 'lets.church' || hostname.endsWith('.lets.church');
}

function isCloudflareR2Hostname(hostname: string): boolean {
  return hostname === 'r2.cloudflarestorage.com' || hostname.endsWith('.r2.cloudflarestorage.com');
}

function isAmazonAwsHostname(hostname: string): boolean {
  return hostname === 'amazonaws.com' || hostname.endsWith('.amazonaws.com');
}

/**
 * IDrive e2 S3-compatible hosts used by Let's Church ingest in production.
 * Covers regional endpoints (`s3.us-east-1.idrivee2.com`) and account-scoped
 * hosts (`….va.idrivee2-12.com`).
 * @param hostname - Hostname from a signed part URL.
 * @returns Whether the host is an IDrive e2 upload destination.
 */
function isIDriveE2Hostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'idrivee2.com' || lower.endsWith('.idrivee2.com')) {
    return true;
  }
  // Account/region endpoints documented as `*.idrivee2-<n>.com`.
  return /^([a-z0-9-]+\.)*idrivee2-\d+\.com$/.test(lower);
}

/**
 * Hostnames Let's Church may return on signed multipart part URLs.
 * Production ingest uses IDrive e2; R2/AWS remain allowed for self-hosted LC.
 * @param hostname - Hostname from a signed part URL.
 * @returns Whether the host is a trusted Let's Church upload destination.
 */
function isLetsChurchSignedPartHostname(hostname: string): boolean {
  return (
    isLetsChurchHostname(hostname) ||
    isCloudflareR2Hostname(hostname) ||
    isAmazonAwsHostname(hostname) ||
    isIDriveE2Hostname(hostname)
  );
}

/**
 * Resolves a Let's Church API path or URL for server-side `fetch`.
 * @param pathOrUrl - Relative API path or absolute Let's Church API URL.
 * @returns Resolved HTTPS URL, or `null` when the input is invalid or untrusted.
 */
export function resolveLetsChurchApiUrl(pathOrUrl: string): string | null {
  const trimmed = pathOrUrl.trim();
  if (trimmed === '') {
    return null;
  }

  let resolved: URL;
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      resolved = new URL(trimmed);
    } else if (trimmed.startsWith('/')) {
      // Join onto the API base path (`/api/v1`), not the site origin.
      const base = LETS_CHURCH_API_BASE.endsWith('/')
        ? LETS_CHURCH_API_BASE
        : `${LETS_CHURCH_API_BASE}/`;
      resolved = new URL(trimmed.replace(/^\//, ''), base);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (resolved.hostname !== LETS_CHURCH_API_HOSTNAME) {
    return null;
  }

  if (resolved.username !== '' || resolved.password !== '') {
    return null;
  }

  if (resolved.protocol !== 'https:') {
    return null;
  }

  const port = resolved.port;
  if (port !== '' && port !== '443') {
    return null;
  }

  resolved.port = '';
  return resolved.toString();
}

/**
 * Validates a presigned multipart part URL before PUT.
 * Rejects embedded credentials and non-default HTTPS ports; normalizes port 443 away.
 * @param rawUrl - Presigned part URL from Let's Church.
 * @returns Normalized HTTPS URL, or `null` when untrusted.
 */
export function resolveLetsChurchSignedPartUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed === '') {
    return null;
  }

  let resolved: URL;
  try {
    resolved = new URL(trimmed);
  } catch {
    return null;
  }

  if (resolved.protocol !== 'https:') {
    return null;
  }

  if (!isLetsChurchSignedPartHostname(resolved.hostname)) {
    return null;
  }

  if (resolved.username !== '' || resolved.password !== '') {
    return null;
  }

  const port = resolved.port;
  if (port !== '' && port !== '443') {
    return null;
  }

  resolved.port = '';
  return resolved.toString();
}

/**
 * Reads a human-readable error detail string from a Let's Church API response body.
 * @param response - Failed `fetch` response.
 * @returns Detail string, or `undefined` when the body cannot be read.
 */
export async function readLetsChurchApiErrorDetails(
  response: Response
): Promise<string | undefined> {
  const text = await response.text().catch(() => '');
  if (!text.trim()) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(text) as {
      code?: unknown;
      message?: unknown;
      issues?: unknown;
    };
    const parts: string[] = [];
    if (typeof parsed.code === 'string' && parsed.code.trim()) {
      parts.push(parsed.code.trim());
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      parts.push(parsed.message.trim());
    }
    if (Array.isArray(parsed.issues) && parsed.issues.length > 0) {
      parts.push(JSON.stringify(parsed.issues));
    }
    if (parts.length > 0) {
      return parts.join(': ');
    }
  } catch {
    // fall through to raw text
  }

  return text.slice(0, 2000);
}

/**
 * Maps Let's Church upstream HTTP status to a safer status for our API responses.
 * @param status - Upstream status code.
 * @returns Status suitable for VideoSphere API responses.
 */
export function letsChurchUpstreamResponseStatus(status: number): number {
  if (status === 401 || status === 403) return status;
  if (status === 404) return 404;
  if (status === 429) return 429;
  if (status >= 400 && status < 500) return 400;
  return 502;
}
