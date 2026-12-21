export interface PagefindInputOptions {
  searchLabel?: string
  placeholder?: string
}

export interface MountPagefindOptions extends PagefindInputOptions {
  element: string
  showImages?: boolean
  showSubResults?: boolean
}

type PagefindWindow = Window & {
  PagefindUI?: new (config: {
    element: string
    showImages: boolean
    showSubResults: boolean
  }) => unknown
}

const STATUS_DEBOUNCE_MS = 250
const STATUS_REGION_ATTR = 'data-pagefind-status'
const TRANSIENT_LOADING_PATTERNS = [
  /^(?:searching\b|loading\b|正在搜索|正在搜尋|検索中)/i,
  /を検索しています$/u,
]

interface PagefindController {
  cleanup: () => void
  statusRegion: HTMLElement
}

const mountedControllers = new WeakMap<HTMLElement, PagefindController>()
const activeCleanups = new Set<() => void>()
let beforeSwapListenerBound = false

function cleanupAllPagefindControllers() {
  for (const cleanup of Array.from(activeCleanups)) {
    cleanup()
  }
}

function bindBeforeSwapCleanup() {
  if (beforeSwapListenerBound || typeof document === 'undefined') {
    return
  }
  beforeSwapListenerBound = true
  document.addEventListener('astro:before-swap', cleanupAllPagefindControllers)
}

function ensureStatusRegion(container: HTMLElement): HTMLElement {
  const existing = container.parentElement?.querySelector<HTMLElement>(`:scope > [${STATUS_REGION_ATTR}]`)
    ?? container.querySelector<HTMLElement>(`:scope > [${STATUS_REGION_ATTR}]`)
  if (existing) {
    existing.classList.add('sr-only')
    existing.setAttribute('role', 'status')
    existing.setAttribute('aria-live', 'polite')
    existing.setAttribute('aria-atomic', 'true')
    return existing
  }

  const statusRegion = document.createElement('div')
  statusRegion.className = 'sr-only'
  statusRegion.setAttribute('role', 'status')
  statusRegion.setAttribute('aria-live', 'polite')
  statusRegion.setAttribute('aria-atomic', 'true')
  statusRegion.setAttribute(STATUS_REGION_ATTR, '')

  if (container.parentElement) {
    container.insertAdjacentElement('afterend', statusRegion)
  }
  else {
    container.appendChild(statusRegion)
  }

  return statusRegion
}

function nodeTouchesMessage(node: Node | null): boolean {
  if (!node) {
    return false
  }
  if (node instanceof Element) {
    return node.matches('.pagefind-ui__message')
      || Boolean(node.closest('.pagefind-ui__message'))
      || Boolean(node.querySelector('.pagefind-ui__message'))
  }
  return Boolean(node.parentElement?.closest('.pagefind-ui__message'))
}

function hasMessageMutation(records: MutationRecord[]): boolean {
  for (const record of records) {
    if (nodeTouchesMessage(record.target)) {
      return true
    }
    for (const node of Array.from(record.addedNodes)) {
      if (nodeTouchesMessage(node)) {
        return true
      }
    }
    for (const node of Array.from(record.removedNodes)) {
      if (nodeTouchesMessage(node)) {
        return true
      }
    }
  }
  return false
}

export function isTransientPagefindMessage(messageEl: Element | null, text: string): boolean {
  const normalized = text.trim()
  if (!normalized) {
    return true
  }

  if (messageEl) {
    if (messageEl.classList.contains('pagefind-ui__loading')) {
      return true
    }
    const resultsArea = messageEl.closest('.pagefind-ui__results-area')
    if (resultsArea && !resultsArea.querySelector('.pagefind-ui__results')) {
      return true
    }
  }

  return TRANSIENT_LOADING_PATTERNS.some(pattern => pattern.test(normalized))
}

export function applyPagefindInputAttributes(
  container: HTMLElement,
  options: PagefindInputOptions,
): HTMLInputElement | null {
  const input = container.querySelector<HTMLInputElement>('.pagefind-ui__search-input')
  if (!input) {
    return null
  }

  const label = options.searchLabel?.trim() || 'Search'
  input.setAttribute('aria-label', label)
  if (options.placeholder) {
    input.placeholder = options.placeholder
  }

  return input
}

function attachPagefindController(
  container: HTMLElement,
  options: MountPagefindOptions,
  statusRegion: HTMLElement,
): PagefindController {
  bindBeforeSwapCleanup()

  let inputConfigured = Boolean(applyPagefindInputAttributes(container, options))
  let debounceTimerId: number | null = null
  let announceRafId: number | null = null
  let inputRafId: number | null = null
  let disposed = false

  function clearPendingAnnouncement() {
    if (debounceTimerId !== null) {
      window.clearTimeout(debounceTimerId)
      debounceTimerId = null
    }
    if (announceRafId !== null) {
      window.cancelAnimationFrame(announceRafId)
      announceRafId = null
    }
  }

  function announceStatus(message: string) {
    if (announceRafId !== null) {
      window.cancelAnimationFrame(announceRafId)
      announceRafId = null
    }

    statusRegion.textContent = ''

    announceRafId = window.requestAnimationFrame(() => {
      if (!disposed && statusRegion.isConnected) {
        statusRegion.textContent = message
      }
      announceRafId = null
    })
  }

  function scheduleStatusAnnouncement() {
    clearPendingAnnouncement()

    debounceTimerId = window.setTimeout(() => {
      debounceTimerId = null
      if (disposed || !container.isConnected || !statusRegion.isConnected) {
        cleanup()
        return
      }

      const messageEl = container.querySelector('.pagefind-ui__message')
      if (!messageEl) {
        statusRegion.textContent = ''
        return
      }

      const text = messageEl.textContent?.trim() ?? ''
      if (isTransientPagefindMessage(messageEl, text)) {
        return
      }

      announceStatus(text)
    }, STATUS_DEBOUNCE_MS)
  }

  const contentObserver = new MutationObserver((records) => {
    if (disposed || !container.isConnected) {
      cleanup()
      return
    }

    if (!inputConfigured && applyPagefindInputAttributes(container, options)) {
      inputConfigured = true
    }

    if (hasMessageMutation(records)) {
      scheduleStatusAnnouncement()
    }
  })

  contentObserver.observe(container, {
    childList: true,
    subtree: true,
    characterData: true,
  })

  const parentElement = container.parentElement
  const removalObserver = parentElement
    ? new MutationObserver(() => {
        if (!container.isConnected) {
          cleanup()
        }
      })
    : null

  if (removalObserver && parentElement) {
    removalObserver.observe(parentElement, { childList: true })
  }

  if (!inputConfigured) {
    inputRafId = window.requestAnimationFrame(() => {
      inputRafId = null
      if (!disposed && container.isConnected && applyPagefindInputAttributes(container, options)) {
        inputConfigured = true
      }
    })
  }

  function cleanup() {
    if (disposed) {
      return
    }
    disposed = true
    contentObserver.disconnect()
    removalObserver?.disconnect()
    clearPendingAnnouncement()
    if (inputRafId !== null) {
      window.cancelAnimationFrame(inputRafId)
      inputRafId = null
    }
    mountedControllers.delete(container)
    activeCleanups.delete(cleanup)
  }

  const controller: PagefindController = {
    cleanup,
    statusRegion,
  }
  mountedControllers.set(container, controller)
  activeCleanups.add(cleanup)
  return controller
}

export function mountPagefindUI(
  container: HTMLElement,
  options: MountPagefindOptions,
): boolean {
  const existingController = mountedControllers.get(container)
  if (existingController) {
    applyPagefindInputAttributes(container, options)
    return true
  }

  if (container.childElementCount > 0) {
    const statusRegion = ensureStatusRegion(container)
    attachPagefindController(container, options, statusRegion)
    return true
  }

  const PagefindUI = (window as PagefindWindow).PagefindUI
  if (typeof PagefindUI === 'undefined') {
    return false
  }

  const statusRegion = ensureStatusRegion(container)
  attachPagefindController(container, options, statusRegion)

  // eslint-disable-next-line no-new
  new PagefindUI({
    element: options.element,
    showImages: options.showImages ?? false,
    showSubResults: options.showSubResults ?? true,
  })

  applyPagefindInputAttributes(container, options)

  return true
}
