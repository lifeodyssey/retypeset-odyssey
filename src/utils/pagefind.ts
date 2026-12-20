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

export function mountPagefindUI(
  container: HTMLElement,
  options: MountPagefindOptions,
): boolean {
  if (container.childElementCount > 0) {
    applyPagefindInputAttributes(container, options)
    return true
  }

  const PagefindUI = (window as PagefindWindow).PagefindUI
  if (typeof PagefindUI === 'undefined') {
    return false
  }

  // eslint-disable-next-line no-new
  new PagefindUI({
    element: options.element,
    showImages: options.showImages ?? false,
    showSubResults: options.showSubResults ?? true,
  })

  if (applyPagefindInputAttributes(container, options)) {
    return true
  }

  let timeoutId: number | null = null
  const observer = new MutationObserver(() => {
    if (applyPagefindInputAttributes(container, options)) {
      observer.disconnect()
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
        timeoutId = null
      }
    }
  })

  observer.observe(container, { childList: true, subtree: true })
  timeoutId = window.setTimeout(() => {
    observer.disconnect()
    timeoutId = null
  }, 3000)

  requestAnimationFrame(() => {
    if (applyPagefindInputAttributes(container, options)) {
      observer.disconnect()
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
        timeoutId = null
      }
    }
  })

  return true
}
