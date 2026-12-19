const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;

export class ProxyPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProxyPathError';
  }
}

/**
 * Validates and encodes dynamic proxy path segments to prevent path traversal and SSRF.
 */
export function sanitizeProxySegments(segments: string[] | undefined): string {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new ProxyPathError('Invalid proxy path: at least one path segment is required');
  }

  const encoded: string[] = [];
  for (const segment of segments) {
    if (
      typeof segment !== 'string' ||
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      !SAFE_SEGMENT_PATTERN.test(segment)
    ) {
      throw new ProxyPathError('Invalid proxy path segment');
    }
    encoded.push(encodeURIComponent(segment));
  }

  return encoded.join('/');
}

/**
 * Builds and verifies a same-origin upstream URL confined to the given prefix.
 */
export function buildUpstreamUrl(
  serviceUrl: string,
  prefix: string,
  segments: string[],
  search?: string
): string {
  const normalizedPrefix = prefix.startsWith('/')
    ? prefix.replace(/\/+$/, '')
    : `/${prefix.replace(/\/+$/, '')}`;
  const safeRelative = sanitizeProxySegments(segments);

  let base: URL;
  let target: URL;
  try {
    base = new URL(serviceUrl);
    target = new URL(`${normalizedPrefix}/${safeRelative}`, base);
    if (search) {
      target.search = search.startsWith('?') ? search : `?${search}`;
    }
  } catch {
    throw new ProxyPathError('Invalid upstream proxy URL');
  }

  if (
    target.origin !== base.origin ||
    (target.pathname !== normalizedPrefix &&
      !target.pathname.startsWith(`${normalizedPrefix}/`))
  ) {
    throw new ProxyPathError('Upstream URL failed origin or prefix verification');
  }

  return target.toString();
}
