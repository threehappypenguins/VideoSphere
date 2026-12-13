import type { LetsChurchLicense } from '@/types';

/** Hardcoded license options from the Let's Church OpenAPI schema. */
export const LETS_CHURCH_LICENSES: readonly LetsChurchLicense[] = [
  'STANDARD',
  'PUBLIC_DOMAIN',
  'CC_BY',
  'CC_BY_SA',
  'CC_BY_NC',
  'CC_BY_NC_SA',
  'CC_BY_ND',
  'CC_BY_NC_ND',
  'CC0',
] as const;

/** Human-readable labels for Let's Church license select options. */
export const LETS_CHURCH_LICENSE_LABELS: Record<LetsChurchLicense, string> = {
  STANDARD: 'Standard',
  PUBLIC_DOMAIN: 'Public domain',
  CC_BY: 'CC BY',
  CC_BY_SA: 'CC BY-SA',
  CC_BY_NC: 'CC BY-NC',
  CC_BY_NC_SA: 'CC BY-NC-SA',
  CC_BY_ND: 'CC BY-ND',
  CC_BY_NC_ND: 'CC BY-NC-ND',
  CC0: 'CC0',
};

/**
 * Returns whether a string is a known Let's Church license value.
 * @param value - Candidate license string.
 * @returns True when the value is in {@link LETS_CHURCH_LICENSES}.
 */
export function isLetsChurchLicense(value: string): value is LetsChurchLicense {
  return (LETS_CHURCH_LICENSES as readonly string[]).includes(value);
}
