import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'

const REPO_ROOT = new URL('..', import.meta.url)

async function readRepoFile(relativePath: string): Promise<string> {
  return readFile(new URL(relativePath, REPO_ROOT), 'utf8')
}

function extractHeadInlineScript(headSource: string): string {
  const marker = '<!-- Theme Toggle -->'
  const markerIndex = headSource.indexOf(marker)
  assert.ok(markerIndex !== -1, 'Head.astro must contain <!-- Theme Toggle --> marker')

  const afterMarker = headSource.slice(markerIndex)
  const match = afterMarker.match(/<script\b[^>]*>([\s\S]*?)<\/script>/)
  assert.ok(match?.[1], 'Head.astro must contain an inline script after <!-- Theme Toggle -->')
  return match[1]
}

interface MockListener {
  handler: (event: any) => void
  once: boolean
}

class MockEventTarget {
  listeners = new Map<string, MockListener[]>()

  addEventListener(type: string, handler: (event: any) => void, options?: { once?: boolean }): void {
    const list = this.listeners.get(type) ?? []
    list.push({ handler, once: Boolean(options?.once) })
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, handler: (event: any) => void): void {
    const list = this.listeners.get(type)
    if (!list) {
      return
    }
    this.listeners.set(type, list.filter(entry => entry.handler !== handler))
  }

  dispatch(type: string, event: any = {}): void {
    const list = [...(this.listeners.get(type) ?? [])]
    for (const entry of list) {
      if (entry.once) {
        this.removeEventListener(type, entry.handler)
      }
      entry.handler(event)
    }
  }
}

class MockElement extends MockEventTarget {
  classes = new Set<string>()
  attributes = new Map<string, string>()
  children: MockElement[] = []

  classList = {
    toggle: (token: string, force?: boolean) => {
      const shouldAdd = force === undefined ? !this.classes.has(token) : Boolean(force)
      if (shouldAdd) {
        this.classes.add(token)
      }
      else {
        this.classes.delete(token)
      }
      return shouldAdd
    },
    contains: (token: string) => this.classes.has(token),
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }
}

function createMockDocument(options: { supportsViewTransitions?: boolean, postContentChildCount?: number | null } = {}) {
  const { supportsViewTransitions = true, postContentChildCount = null } = options
  const docTarget = new MockEventTarget()
  const documentElement = new MockElement()
  const metaThemeColor = new MockElement()
  let postContent: MockElement | null = null

  if (postContentChildCount !== null) {
    postContent = new MockElement()
    for (let i = 0; i < postContentChildCount; i++) {
      postContent.children.push(new MockElement())
    }
  }

  const doc: Record<string, any> = {
    documentElement,
    head: {
      querySelector: (selector: string) => (selector === 'meta[name="theme-color"]' ? metaThemeColor : null),
    },
    querySelectorAll: () => [],
    getElementById: (id: string) => (id === 'post-content' ? postContent : null),
    setPostContentChildren(count: number | null) {
      if (count === null) {
        postContent = null
        return
      }
      postContent = new MockElement()
      for (let i = 0; i < count; i++) {
        postContent.children.push(new MockElement())
      }
    },
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget),
    dispatch: docTarget.dispatch.bind(docTarget),
  }

  if (supportsViewTransitions) {
    doc.startViewTransition = () => ({})
  }

  return doc
}

function runHeadScriptHarness(
  scriptSource: string,
  options: {
    reduceMotion?: boolean
    prefersReducedMotion?: boolean
    supportsViewTransitions?: boolean
    postContentChildCount?: number | null
  } = {},
) {
  const {
    reduceMotion = false,
    prefersReducedMotion = false,
    supportsViewTransitions = true,
    postContentChildCount = 10,
  } = options

  const doc = createMockDocument({ supportsViewTransitions, postContentChildCount })
  const timers = new Map<number, { fn: () => void, ms: number }>()
  let nextTimerId = 1

  const win: Record<string, any> = {
    matchMedia: (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? prefersReducedMotion : false,
    }),
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextTimerId++
      timers.set(id, { fn, ms })
      return id
    },
    clearTimeout: (id: number) => {
      timers.delete(id)
    },
  }

  const context = vm.createContext({
    window: win,
    document: doc,
    localStorage: {
      getItem: () => null,
    },
    defaultMode: 'light',
    lightMode: '#ffffff',
    darkMode: '#111111',
    reduceMotion,
  })

  vm.runInContext(scriptSource, context)

  return {
    doc,
    win,
    timers,
    flushTimers() {
      const pending = [...timers.entries()]
      timers.clear()
      for (const [, timer] of pending) {
        timer.fn()
      }
    },
  }
}

test('transition.css scopes #post-content fadeInUp to soft navigations and caps uniformly at 7 blocks', async () => {
  const css = await readRepoFile('src/styles/transition.css')

  // Must not have an unscoped #post-content > * rule
  assert.ok(
    !/(?:^|\n)\s*#post-content\s*>\s*\*\s*\{/.test(css),
    'transition.css must not apply unscoped #post-content > * opacity/animation rules on cold loads',
  )

  // Must gate the base fadeInUp rule to soft-nav documents when reduce-motion and data-theme-changing are absent, capped at 7 children
  assert.match(
    css,
    /html\[data-soft-nav\]:not\(\.reduce-motion\):not\(\[data-theme-changing\]\)\s+#post-content\s*>\s*\*:nth-child\(-n\+7\)\s*\{[^}]*opacity:\s*0;[^}]*animation:\s*fadeInUp\b/,
    'transition.css must scope #post-content fadeInUp to html[data-soft-nav]:not(.reduce-motion):not([data-theme-changing]) and cap to :nth-child(-n+7)',
  )

  // Must have scoped delay rules for children 1..7 only
  const expectedDelays = ['0.15s', '0.2s', '0.25s', '0.3s', '0.35s', '0.4s', '0.45s']
  for (let i = 1; i <= 7; i++) {
    const delay = expectedDelays[i - 1].replace('.', '\\.')
    const pattern = new RegExp(
      `html\\[data-soft-nav\\]:not\\(\\.reduce-motion\\):not\\(\\[data-theme-changing\\]\\)\\s+#post-content\\s*>\\s*\\*:nth-child\\(${i}\\)\\s*\\{\\s*animation-delay:\\s*${delay};\\s*\\}`,
    )
    assert.match(css, pattern, `transition.css must define scoped animation-delay for child ${i}`)
  }

  // Must remove nth-child(8)..nth-child(n+16) and mobile-only cap
  assert.ok(
    !/#post-content\s*>\s*\*:nth-child\((?:8|9|10|11|12|13|14|15|n\+16|n\+8)\)/.test(css),
    'transition.css must remove #post-content delay rules beyond child 7 and the mobile-only nth-child(n+8) cap',
  )
  assert.ok(
    !/@media\s*\(max-width:\s*767px\)/.test(css),
    'transition.css must remove the mobile-only @media (max-width: 767px) cap',
  )

  // Must preserve reduce-motion fallback and non-body animations
  assert.match(css, /html\.reduce-motion\s*\{[\s\S]*#post-content\s*>\s*\*,[\s\S]*opacity:\s*1;[\s\S]*animation:\s*none;/)
  assert.match(css, /#toc-container\s*\{/)
  assert.match(css, /#post-date\s*\{/)
  assert.match(css, /#back-button\s*\{/)
})

test('Head.astro omits data-soft-nav on cold loads and sets it on astro:before-swap only when motion is enabled', async () => {
  const headSource = await readRepoFile('src/layouts/Head.astro')
  const scriptSource = extractHeadInlineScript(headSource)

  // 1. Cold load with motion enabled: no data-soft-nav
  const normal = runHeadScriptHarness(scriptSource, {
    reduceMotion: false,
    prefersReducedMotion: false,
    supportsViewTransitions: true,
  })
  assert.equal(normal.doc.documentElement.hasAttribute('data-soft-nav'), false, 'Cold load must omit data-soft-nav')
  assert.equal(normal.doc.documentElement.classList.contains('reduce-motion'), false)

  // Soft navigation when motion is enabled -> sets data-soft-nav on newDocument
  const incomingNormal = createMockDocument({ supportsViewTransitions: true })
  normal.doc.dispatch('astro:before-swap', { newDocument: incomingNormal })
  assert.equal(incomingNormal.documentElement.hasAttribute('data-soft-nav'), true, 'astro:before-swap must set data-soft-nav when reduce-motion is false')

  // Soft navigation while theme is changing -> omits/removes data-soft-nav
  normal.doc.documentElement.setAttribute('data-theme-changing', '')
  const incomingDuringTheme = createMockDocument({ supportsViewTransitions: true })
  incomingDuringTheme.documentElement.setAttribute('data-soft-nav', '')
  normal.doc.dispatch('astro:before-swap', { newDocument: incomingDuringTheme })
  assert.equal(incomingDuringTheme.documentElement.hasAttribute('data-soft-nav'), false, 'Theme switching must not enable data-soft-nav')
  normal.doc.documentElement.removeAttribute('data-theme-changing')

  // 2. Theme config reduceMotion = true -> never sets data-soft-nav
  const configReduced = runHeadScriptHarness(scriptSource, { reduceMotion: true })
  const incomingConfigReduced = createMockDocument({ supportsViewTransitions: true })
  configReduced.doc.dispatch('astro:before-swap', { newDocument: incomingConfigReduced })
  assert.equal(incomingConfigReduced.documentElement.classList.contains('reduce-motion'), true)
  assert.equal(incomingConfigReduced.documentElement.hasAttribute('data-soft-nav'), false)

  // 3. OS prefers-reduced-motion: reduce -> never sets data-soft-nav
  const osReduced = runHeadScriptHarness(scriptSource, { prefersReducedMotion: true })
  const incomingOsReduced = createMockDocument({ supportsViewTransitions: true })
  osReduced.doc.dispatch('astro:before-swap', { newDocument: incomingOsReduced })
  assert.equal(incomingOsReduced.documentElement.classList.contains('reduce-motion'), true)
  assert.equal(incomingOsReduced.documentElement.hasAttribute('data-soft-nav'), false)

  // 4. Browser without startViewTransition -> never sets data-soft-nav
  const noVt = runHeadScriptHarness(scriptSource, { supportsViewTransitions: false })
  const incomingNoVt = createMockDocument({ supportsViewTransitions: false })
  noVt.doc.dispatch('astro:before-swap', { newDocument: incomingNoVt })
  assert.equal(incomingNoVt.documentElement.classList.contains('reduce-motion'), true)
  assert.equal(incomingNoVt.documentElement.hasAttribute('data-soft-nav'), false)
})

test('Head.astro clears data-soft-nav when capped animation completes, aborts, or falls back', async () => {
  const headSource = await readRepoFile('src/layouts/Head.astro')
  const scriptSource = extractHeadInlineScript(headSource)
  const harness = runHeadScriptHarness(scriptSource, { postContentChildCount: 12 })

  // Case A: 12 children -> waits for 7th child fadeInUp animationend
  const incomingA = createMockDocument({ supportsViewTransitions: true })
  harness.doc.dispatch('astro:before-swap', { newDocument: incomingA })
  assert.equal(incomingA.documentElement.hasAttribute('data-soft-nav'), true)
  // Simulate Astro copying root attribute onto document
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  harness.doc.setPostContentChildren(12)
  harness.doc.dispatch('astro:after-swap')

  const postContentA = harness.doc.getElementById('post-content')!
  const seventhChild = postContentA.children[6]

  // Unrelated animationName on 7th child must not clear early
  seventhChild.dispatch('animationend', { target: seventhChild, animationName: 'otherAnim' })
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), true)

  // fadeInUp animationend on 7th child clears data-soft-nav
  seventhChild.dispatch('animationend', { target: seventhChild, animationName: 'fadeInUp' })
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)
  assert.equal(harness.timers.size, 0, 'Fallback timer must be cleared when animationend fires')

  // Case B: 3 children -> waits for 3rd child, clears on animationcancel
  const incomingB = createMockDocument({ supportsViewTransitions: true })
  harness.doc.dispatch('astro:before-swap', { newDocument: incomingB })
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  harness.doc.setPostContentChildren(3)
  harness.doc.dispatch('astro:after-swap')

  const thirdChild = harness.doc.getElementById('post-content')!.children[2]
  thirdChild.dispatch('animationcancel', { target: thirdChild, animationName: 'fadeInUp' })
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)

  // Case C: Non-article page without #post-content -> clears immediately on astro:after-swap
  const incomingC = createMockDocument({ supportsViewTransitions: true })
  harness.doc.dispatch('astro:before-swap', { newDocument: incomingC })
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  harness.doc.setPostContentChildren(null)
  harness.doc.dispatch('astro:after-swap')
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)

  // Case D: Fallback timer clears data-soft-nav if animationend never fires
  const incomingD = createMockDocument({ supportsViewTransitions: true })
  harness.doc.dispatch('astro:before-swap', { newDocument: incomingD })
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  harness.doc.setPostContentChildren(10)
  harness.doc.dispatch('astro:after-swap')
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), true)
  assert.equal(harness.timers.size, 1)
  harness.flushTimers()
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)

  // Case E: Aborted preparation clears stale data-soft-nav
  const abortTarget = new MockEventTarget()
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  harness.doc.dispatch('astro:before-preparation', { signal: abortTarget })
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  abortTarget.dispatch('abort')
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)

  // Case F: Rejected viewTransition.ready clears data-soft-nav
  const incomingF = createMockDocument({ supportsViewTransitions: true })
  let rejectReady!: (reason?: unknown) => void
  const ready = new Promise<void>((_, reject) => {
    rejectReady = reject
  })
  harness.doc.dispatch('astro:before-swap', { newDocument: incomingF, viewTransition: { ready } })
  harness.doc.documentElement.setAttribute('data-soft-nav', '')
  rejectReady(new Error('skipped'))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(harness.doc.documentElement.hasAttribute('data-soft-nav'), false)
})

test('built dist output omits data-soft-nav on cold HTML and ships capped soft-nav CSS', async (t) => {
  const distDir = new URL('dist/', REPO_ROOT)
  if (!existsSync(distDir)) {
    t.skip('dist/ has not been built yet')
    return
  }

  const indexHtml = await readFile(new URL('index.html', distDir), 'utf8')
  assert.ok(!indexHtml.includes('data-soft-nav='), 'Built cold HTML must not set data-soft-nav')

  const astroDir = path.join(distDir.pathname, '_astro')
  if (!existsSync(astroDir)) {
    t.skip('dist/_astro/ does not exist')
    return
  }

  const cssFiles = (await readdir(astroDir)).filter(file => file.endsWith('.css'))
  assert.ok(cssFiles.length > 0, 'Expected built CSS files in dist/_astro/')

  const allCss = (await Promise.all(cssFiles.map(file => readFile(path.join(astroDir, file), 'utf8')))).join('\n')
  assert.match(
    allCss,
    /html\[data-soft-nav\]:not\(\.reduce-motion\):not\(\[data-theme-changing\]\)\s+#post-content\s*>\s*\*?:nth-child\(-n\+7\)/,
    'Built CSS must contain the soft-nav gated 7-block cap selector',
  )
  assert.ok(
    !/#post-content\s*>\s*\*?:nth-child\((?:8|9|10|11|12|13|14|15|n\+16|n\+8)\)/.test(allCss),
    'Built CSS must not contain delay rules beyond child 7 or mobile-only nth-child(n+8) cap',
  )
  assert.ok(
    !/(?:^|[},])\s*#post-content\s*>\s*\*\s*\{[^}]*opacity:\s*0/.test(allCss),
    'Built CSS must not contain an unscoped #post-content > * opacity: 0 rule',
  )
})
