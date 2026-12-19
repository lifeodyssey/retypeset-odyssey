/**
 * Normalize a configured site base path for safe prefix concatenation.
 *
 * Root `'/'` (and empty/whitespace/slash-only values) normalize to `''` so
 * joining with a leading-slash path like `'/sitemap-index.xml'` never produces
 * a protocol-relative `'//sitemap-index.xml'` URL.
 */
export function normalizeBase(base: string): string {
  const normalized = base.trim().replace(/\/+$/, '')
  return normalized === '/' ? '' : normalized
}

/**
 * Join a site-relative path with a configured base path without ever producing
 * protocol-relative `'//'` URLs.
 */
export function withBase(path: string, base: string = ''): string {
  const normalizedBase = normalizeBase(base)
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${normalizedBase}${normalizedPath}`
}
