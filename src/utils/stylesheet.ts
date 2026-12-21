/**
 * Ensure a same-origin stylesheet is present and loaded in `<head>`.
 *
 * Re-attaches the link when Astro View Transitions replace the document head,
 * and removes failed links so a later call can retry.
 * Resolves to `true` once the stylesheet is available, `false` on load error.
 */
export function ensureStylesheet(href: string, id?: string): Promise<boolean> {
  const existing = (id ? document.getElementById(id) : null)
    ?? Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
      .find(link => link.getAttribute('href') === href)

  if (existing instanceof HTMLLinkElement) {
    if (existing.dataset.loaded === 'true' || existing.sheet) {
      existing.dataset.loaded = 'true'
      return Promise.resolve(true)
    }

    if (existing.dataset.failed === 'true') {
      existing.remove()
    }
    else {
      const { promise, resolve } = Promise.withResolvers<boolean>()
      existing.addEventListener('load', () => {
        existing.dataset.loaded = 'true'
        resolve(true)
      }, { once: true })
      existing.addEventListener('error', () => {
        existing.remove()
        resolve(false)
      }, { once: true })
      return promise
    }
  }

  const { promise, resolve } = Promise.withResolvers<boolean>()
  const link = document.createElement('link')
  if (id) {
    link.id = id
  }
  link.rel = 'stylesheet'
  link.href = href
  link.addEventListener('load', () => {
    link.dataset.loaded = 'true'
    resolve(true)
  }, { once: true })
  link.addEventListener('error', () => {
    link.remove()
    resolve(false)
  }, { once: true })
  document.head.appendChild(link)
  return promise
}
