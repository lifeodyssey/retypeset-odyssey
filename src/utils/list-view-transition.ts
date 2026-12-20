import type {
  TransitionBeforePreparationEvent,
  TransitionBeforeSwapEvent,
} from 'astro:transitions/client'

interface PendingPreparation {
  to: URL
  from: URL
  sourceElement?: Element
  token: number
}

interface MediaMatcher {
  (query: string): { matches: boolean }
}

declare global {
  interface Window {
    __retypesetListVtInitialized?: boolean
  }
}

const ITEM_SELECTOR = '[data-vt-item]'
const LINK_SELECTOR = 'a[data-vt-name]'
const TARGET_SELECTOR = '[data-vt-name]'
const ACTIVE_SELECTOR = '[data-vt-active]'

export function normalizePathname(pathname: string): string {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  }
  catch {
    // Keep original pathname if percent-encoding is malformed
  }

  const withoutHtml = decoded.endsWith('.html')
    ? decoded.slice(0, -'.html'.length)
    : decoded
  const trimmed = withoutHtml.replace(/\/+$/, '')
  return trimmed || '/'
}

export function resolveAnchorPathname(anchor: Element, baseHref: string): string | null {
  const href = anchor.getAttribute('href')
  if (!href) {
    return null
  }

  try {
    return normalizePathname(new URL(href, baseHref).pathname)
  }
  catch {
    return null
  }
}

export function findMatchingListItem(
  doc: ParentNode,
  targetUrl: URL,
  baseHref: string,
  sourceElement?: Element,
): Element | null {
  const targetPath = normalizePathname(targetUrl.pathname)

  if (sourceElement) {
    const clickedItem = sourceElement.closest(ITEM_SELECTOR)
    if (clickedItem) {
      const clickedLink = clickedItem.querySelector(LINK_SELECTOR)
      if (clickedLink && resolveAnchorPathname(clickedLink, baseHref) === targetPath) {
        return clickedItem
      }
    }
  }

  const links = Array.from(doc.querySelectorAll(LINK_SELECTOR))
  for (const link of links) {
    if (resolveAnchorPathname(link, baseHref) === targetPath) {
      return link.closest(ITEM_SELECTOR)
    }
  }

  return null
}

export function isTransitionTargetVisible(
  el: HTMLElement,
  matchMediaFn?: MediaMatcher,
): boolean {
  const hiddenMedia = el.dataset.vtHiddenMedia
  if (hiddenMedia && matchMediaFn?.(hiddenMedia).matches) {
    return false
  }

  if (typeof window !== 'undefined' && el.isConnected && el.ownerDocument === document) {
    const computed = window.getComputedStyle(el)
    if (computed.display === 'none' || computed.visibility === 'hidden') {
      return false
    }
    if (el.getClientRects().length === 0) {
      return false
    }
  }

  return true
}

export function clearActiveTransitionNames(doc: ParentNode = document): void {
  const activeElements = Array.from(doc.querySelectorAll<HTMLElement>(ACTIVE_SELECTOR))
  for (const el of activeElements) {
    el.style.removeProperty('view-transition-name')
    delete el.dataset.vtActive
  }
}

export function applyItemTransitionNames(
  item: Element,
  doc: ParentNode,
  matchMediaFn?: MediaMatcher,
): string[] {
  clearActiveTransitionNames(doc)

  const usedNames = new Set<string>()
  const assigned: string[] = []
  const targets = Array.from(item.querySelectorAll<HTMLElement>(TARGET_SELECTOR))

  for (const el of targets) {
    const name = el.dataset.vtName?.trim()
    if (!name || usedNames.has(name)) {
      continue
    }
    if (!isTransitionTargetVisible(el, matchMediaFn)) {
      continue
    }

    el.style.setProperty('view-transition-name', name)
    el.dataset.vtActive = ''
    usedNames.add(name)
    assigned.push(name)
  }

  return assigned
}

export function shouldUseViewTransitions(
  doc: Document = document,
  matchMediaFn: MediaMatcher = query => window.matchMedia(query),
): boolean {
  if (typeof document === 'undefined' || !('startViewTransition' in document)) {
    return false
  }
  if (matchMediaFn('(prefers-reduced-motion: reduce)').matches) {
    return false
  }
  if (document.documentElement.classList.contains('reduce-motion')) {
    return false
  }
  if (document.documentElement.hasAttribute('data-theme-changing')) {
    return false
  }
  if (doc !== document && doc.documentElement.classList.contains('reduce-motion')) {
    return false
  }
  return true
}

export function initListViewTransitions(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return
  }
  if (window.__retypesetListVtInitialized) {
    return
  }
  window.__retypesetListVtInitialized = true

  let activeToken = 0
  let pendingPreparation: PendingPreparation | null = null
  const matchMediaFn: MediaMatcher = query => window.matchMedia(query)

  document.addEventListener('astro:before-preparation', (rawEvent) => {
    const event = rawEvent as TransitionBeforePreparationEvent
    const token = ++activeToken
    pendingPreparation = null
    clearActiveTransitionNames(document)

    if (!shouldUseViewTransitions(document, matchMediaFn)) {
      return
    }

    pendingPreparation = {
      to: event.to,
      from: event.from,
      sourceElement: event.sourceElement,
      token,
    }

    event.signal.addEventListener('abort', () => {
      if (token === activeToken) {
        pendingPreparation = null
        clearActiveTransitionNames(document)
      }
    }, { once: true })
  })

  document.addEventListener('astro:after-preparation', () => {
    const current = pendingPreparation
    pendingPreparation = null

    if (!current || current.token !== activeToken) {
      return
    }
    if (!shouldUseViewTransitions(document, matchMediaFn)) {
      clearActiveTransitionNames(document)
      return
    }

    const item = findMatchingListItem(
      document,
      current.to,
      current.from.href,
      current.sourceElement,
    )
    if (item) {
      applyItemTransitionNames(item, document, matchMediaFn)
    }
  })

  document.addEventListener('astro:before-swap', (rawEvent) => {
    const event = rawEvent as TransitionBeforeSwapEvent
    pendingPreparation = null
    const swapToken = ++activeToken

    clearActiveTransitionNames(event.newDocument)

    if (shouldUseViewTransitions(event.newDocument, matchMediaFn)) {
      const item = findMatchingListItem(
        event.newDocument,
        event.from,
        event.to.href,
      )
      if (item) {
        applyItemTransitionNames(item, event.newDocument, matchMediaFn)
      }
    }

    const cleanup = () => {
      if (swapToken === activeToken) {
        clearActiveTransitionNames(document)
      }
    }

    if (event.viewTransition?.finished) {
      event.viewTransition.finished.finally(cleanup)
    }
    else {
      cleanup()
    }
  })
}
