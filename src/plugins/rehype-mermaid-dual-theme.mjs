import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { isAbsolute, join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { visit } from 'unist-util-visit'
import { getMermaidConfig } from './mermaid-theme.mjs'

export const DEFAULT_MERMAID_CACHE_DIR = '.astro/mermaid-cache'
const MERMAID_CACHE_KEY_VERSION = 'v1'
const NON_WHITESPACE_RE = /\S/
const INLINE_EVENT_HANDLER_RE = /^on[a-z]/i
const JAVASCRIPT_PROTOCOL_RE = /^\s*javascript:/i
const MAX_CONCURRENT_RENDERS = 4

const SYSTEM_CHROMIUM_PATHS = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

const require = createRequire(import.meta.url)

// Bypass Vite's SSR ModuleRunner transform (closed after astro:config:setup)
// and tsx's CJS require transform (which strips import.meta.resolve in ESM deps).
// eslint-disable-next-line no-new-func
const nativeImport = new Function('specifier', 'return import(specifier)')

let cachedMermaidVersion = null
let cachedMermaidIsomorphicPromise = null
let cachedFromHtmlPromise = null

function getMermaidVersion() {
  if (cachedMermaidVersion !== null) {
    return cachedMermaidVersion
  }
  try {
    const pkgPath = require.resolve('mermaid/package.json')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    cachedMermaidVersion = typeof pkg.version === 'string' ? pkg.version : 'unknown'
  }
  catch {
    cachedMermaidVersion = 'unknown'
  }
  return cachedMermaidVersion
}

function getRehypeMermaidRequire() {
  return createRequire(require.resolve('rehype-mermaid'))
}

function loadMermaidIsomorphic() {
  if (!cachedMermaidIsomorphicPromise) {
    cachedMermaidIsomorphicPromise = nativeImport('mermaid-isomorphic').catch(() => {
      const rehypeMermaidRequire = getRehypeMermaidRequire()
      return nativeImport(pathToFileURL(rehypeMermaidRequire.resolve('mermaid-isomorphic')).href)
    })
  }
  return cachedMermaidIsomorphicPromise
}

function loadFromHtmlIsomorphic() {
  if (!cachedFromHtmlPromise) {
    cachedFromHtmlPromise = nativeImport('hast-util-from-html-isomorphic').catch(() => {
      const rehypeMermaidRequire = getRehypeMermaidRequire()
      return nativeImport(pathToFileURL(rehypeMermaidRequire.resolve('hast-util-from-html-isomorphic')).href)
    })
  }
  return cachedFromHtmlPromise
}

/**
 * Resolve the persistent Mermaid SVG cache directory.
 *
 * Precedence:
 * 1. `RETYPESET_MERMAID_CACHE_DIR` environment variable (`false` or `0` disables caching)
 * 2. `cacheDir` option (`false` disables caching)
 * 3. `<projectRoot>/.astro/mermaid-cache`
 *
 * @param {{ envDir?: string, optionDir?: string | false, projectRoot?: string }} [options]
 * @returns {string | false}
 */
export function resolveMermaidCacheDir({
  envDir = process.env.RETYPESET_MERMAID_CACHE_DIR,
  optionDir = undefined,
  projectRoot = process.cwd(),
} = {}) {
  const normalizedEnv = envDir?.trim()
  if (normalizedEnv) {
    const lowered = normalizedEnv.toLowerCase()
    if (lowered === 'false' || lowered === '0') {
      return false
    }
    return isAbsolute(normalizedEnv) ? normalizedEnv : resolve(projectRoot, normalizedEnv)
  }

  if (optionDir === false) {
    return false
  }

  if (typeof optionDir === 'string' && optionDir.trim() !== '') {
    const normalizedOption = optionDir.trim()
    return isAbsolute(normalizedOption) ? normalizedOption : resolve(projectRoot, normalizedOption)
  }

  return resolve(projectRoot, DEFAULT_MERMAID_CACHE_DIR)
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value && typeof value === 'object') {
    const sorted = {}
    for (const key of Object.keys(value).sort()) {
      const entry = value[key]
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry)
      }
    }
    return sorted
  }
  return value
}

export function computeMermaidCacheKey(diagram, lightConfig, darkConfig, mermaidVersion = getMermaidVersion()) {
  const payload = {
    version: MERMAID_CACHE_KEY_VERSION,
    mermaidVersion,
    diagram,
    lightConfig,
    darkConfig,
  }
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(payload)))
    .digest('hex')
}

async function readCachedSvgPair(cacheDir, hash) {
  if (!cacheDir) {
    return undefined
  }
  try {
    const raw = await readFile(join(cacheDir, `${hash}.json`), 'utf8')
    const parsed = JSON.parse(raw)
    if (
      parsed
      && typeof parsed.lightSvg === 'string'
      && typeof parsed.darkSvg === 'string'
      && typeof parsed.lightId === 'string'
      && typeof parsed.darkId === 'string'
    ) {
      return parsed
    }
    return undefined
  }
  catch {
    return undefined
  }
}

async function writeCachedSvgPair(cacheDir, hash, entry) {
  if (!cacheDir) {
    return false
  }
  const fileName = `${hash}.json`
  const targetPath = join(cacheDir, fileName)
  const tempPath = join(cacheDir, `.${fileName}.${process.pid}.${randomUUID()}.tmp`)
  try {
    await mkdir(cacheDir, { recursive: true })
    await writeFile(tempPath, JSON.stringify(entry), 'utf8')
    await rename(tempPath, targetPath)
    return true
  }
  catch {
    await unlink(tempPath).catch(() => undefined)
    return false
  }
}

function getClassList(node) {
  const className = node?.properties?.className
  if (Array.isArray(className)) {
    return className.map(String)
  }
  if (typeof className === 'string') {
    return className.trim().split(/\s+/).filter(Boolean)
  }
  return []
}

function isMermaidNode(node) {
  if (node?.type !== 'element') {
    return false
  }
  const classes = getClassList(node)
  if (node.tagName === 'code') {
    return classes.includes('language-mermaid')
  }
  if (node.tagName === 'pre') {
    return classes.includes('mermaid')
  }
  return false
}

function extractText(node) {
  if (!node) {
    return ''
  }
  if (node.type === 'text') {
    return node.value ?? ''
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractText).join('')
  }
  return ''
}

function collectMermaidInstances(tree) {
  const instances = []

  const walk = (node, parent) => {
    if (!node || !Array.isArray(node.children)) {
      return
    }
    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i]
      if (child.type !== 'element') {
        continue
      }

      if (child.tagName === 'pre') {
        const classes = getClassList(child)
        if (classes.includes('mermaid')) {
          instances.push({
            diagram: extractText(child).trim(),
            targetNode: child,
            parentNode: node,
          })
          continue
        }

        const codeChild = child.children?.find(c => c.type === 'element' && isMermaidNode(c))
        if (codeChild) {
          const hasExtraSiblings = child.children.some((c) => {
            if (c === codeChild) {
              return false
            }
            if (c.type === 'text') {
              return NON_WHITESPACE_RE.test(c.value ?? '')
            }
            return true
          })
          if (!hasExtraSiblings) {
            instances.push({
              diagram: extractText(codeChild).trim(),
              targetNode: child,
              parentNode: node,
            })
            continue
          }
        }
      }
      else if (child.tagName === 'code' && isMermaidNode(child) && parent?.tagName !== 'pre') {
        instances.push({
          diagram: extractText(child).trim(),
          targetNode: child,
          parentNode: node,
        })
        continue
      }

      walk(child, node)
    }
  }

  walk(tree, null)
  return instances
}

export function sanitizeSvgHast(svgNode) {
  visit(svgNode, 'element', (node, index, parent) => {
    if (node.tagName === 'script' && parent && typeof index === 'number') {
      parent.children.splice(index, 1)
      return index
    }
    if (!node.properties) {
      return
    }
    for (const key of Object.keys(node.properties)) {
      if (INLINE_EVENT_HANDLER_RE.test(key)) {
        delete node.properties[key]
        continue
      }
      if (key === 'href' || key === 'xlinkHref' || key === 'xlink:href') {
        const val = node.properties[key]
        if (typeof val === 'string' && JAVASCRIPT_PROTOCOL_RE.test(val)) {
          delete node.properties[key]
        }
      }
    }
  })
  return svgNode
}

function deduplicateSvgIds(svg, baseId, occurrence) {
  if (occurrence === 0 || !baseId) {
    return svg
  }
  return svg.replaceAll(baseId, `${baseId}-dup${occurrence}`)
}

export function buildMissingChromiumError(originalError) {
  const details = originalError instanceof Error ? originalError.message : String(originalError)
  return new Error(
    '[retypeset-odyssey] Failed to launch Chromium for build-time Mermaid SVG rendering.\n'
    + 'Install Playwright Chromium before building:\n'
    + '  pnpm exec playwright install chromium\n'
    + 'On Cloudflare Pages, set your build command to:\n'
    + '  pnpm exec playwright install chromium && pnpm build\n'
    + 'Or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to an existing Chromium/Chrome binary.\n'
    + `Original error: ${details}`,
  )
}

async function resolvePlaywrightLaunchOptions(userLaunchOptions = {}) {
  const merged = { ...userLaunchOptions }
  const extraArgs = ['--no-sandbox', '--disable-setuid-sandbox']
  const existingArgs = Array.isArray(merged.args) ? merged.args : []
  merged.args = [...new Set([...existingArgs, ...extraArgs])]

  if (merged.executablePath) {
    return merged
  }

  const envExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim()
  if (envExecutable) {
    merged.executablePath = envExecutable
    return merged
  }

  try {
    const { chromium } = require('playwright')
    const defaultExecutable = chromium.executablePath()
    if (defaultExecutable && existsSync(defaultExecutable)) {
      return merged
    }
  }
  catch {
    // Fall through to system binary detection; launch will surface a clear error if unavailable.
  }

  for (const candidate of SYSTEM_CHROMIUM_PATHS) {
    if (existsSync(candidate)) {
      merged.executablePath = candidate
      return merged
    }
  }

  return merged
}

function createSemaphore(maxConcurrent) {
  let active = 0
  const queue = []
  return async (fn) => {
    if (active >= maxConcurrent) {
      await new Promise(resolveQueue => queue.push(resolveQueue))
    }
    active += 1
    try {
      return await fn()
    }
    finally {
      active -= 1
      const next = queue.shift()
      if (next) {
        next()
      }
    }
  }
}

export function rehypeMermaidDualTheme(options = {}) {
  const cacheDir = resolveMermaidCacheDir({
    optionDir: options.cacheDir,
    projectRoot: options.projectRoot,
  })
  const lightConfig = options.lightConfig ?? getMermaidConfig(false)
  const darkConfig = options.darkConfig ?? getMermaidConfig(true)
  const memoryCache = new Map()
  const runLimited = createSemaphore(MAX_CONCURRENT_RENDERS)

  let rendererPromise = null
  const getRenderer = () => {
    if (typeof options.renderer === 'function') {
      return Promise.resolve(options.renderer)
    }
    if (!rendererPromise) {
      rendererPromise = (async () => {
        const [{ createMermaidRenderer }, launchOptions] = await Promise.all([
          loadMermaidIsomorphic(),
          resolvePlaywrightLaunchOptions(options.launchOptions),
        ])
        return createMermaidRenderer({ launchOptions })
      })()
    }
    return rendererPromise
  }

  async function renderPairWithBrowser(diagram, hash) {
    const prefixBase = `mermaid-${hash.slice(0, 12)}`
    const renderDiagrams = await getRenderer()

    let lightResults
    let darkResults
    try {
      ;[lightResults, darkResults] = await Promise.all([
        renderDiagrams([diagram], {
          mermaidConfig: lightConfig,
          prefix: `${prefixBase}-light`,
        }),
        renderDiagrams([diagram], {
          mermaidConfig: darkConfig,
          prefix: `${prefixBase}-dark`,
        }),
      ])
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/executable doesn't exist|failed to launch|browsertype\.launch|chromium/i.test(message)) {
        throw buildMissingChromiumError(error)
      }
      throw error
    }

    const lightResult = lightResults?.[0]
    const darkResult = darkResults?.[0]

    if (!lightResult || lightResult.status === 'rejected') {
      throw lightResult?.reason ?? new Error('[retypeset-odyssey] Mermaid light SVG rendering failed')
    }
    if (!darkResult || darkResult.status === 'rejected') {
      throw darkResult?.reason ?? new Error('[retypeset-odyssey] Mermaid dark SVG rendering failed')
    }

    return {
      lightId: lightResult.value.id ?? `${prefixBase}-light-0`,
      darkId: darkResult.value.id ?? `${prefixBase}-dark-0`,
      lightSvg: lightResult.value.svg,
      darkSvg: darkResult.value.svg,
    }
  }

  async function getOrRenderPair(diagram, hash) {
    const existing = memoryCache.get(hash)
    if (existing) {
      return existing
    }

    const pending = (async () => {
      const diskHit = await readCachedSvgPair(cacheDir, hash)
      if (diskHit) {
        return diskHit
      }
      const rendered = await runLimited(() => renderPairWithBrowser(diagram, hash))
      await writeCachedSvgPair(cacheDir, hash, rendered)
      return rendered
    })()

    memoryCache.set(hash, pending)
    try {
      return await pending
    }
    catch (error) {
      memoryCache.delete(hash)
      throw error
    }
  }

  return async (tree) => {
    const instances = collectMermaidInstances(tree)
    if (instances.length === 0) {
      return
    }

    const { fromHtmlIsomorphic } = await loadFromHtmlIsomorphic()

    const resolvedPairs = await Promise.all(
      instances.map(async (instance) => {
        const hash = computeMermaidCacheKey(instance.diagram, lightConfig, darkConfig)
        const pair = await getOrRenderPair(instance.diagram, hash)
        return { instance, hash, pair }
      }),
    )

    const seenHashCounts = new Map()
    for (const { instance, hash, pair } of resolvedPairs) {
      const occurrence = seenHashCounts.get(hash) ?? 0
      seenHashCounts.set(hash, occurrence + 1)

      const lightSvgStr = deduplicateSvgIds(pair.lightSvg, pair.lightId, occurrence)
      const darkSvgStr = deduplicateSvgIds(pair.darkSvg, pair.darkId, occurrence)

      const lightNode = fromHtmlIsomorphic(lightSvgStr, { fragment: true }).children[0]
      const darkNode = fromHtmlIsomorphic(darkSvgStr, { fragment: true }).children[0]

      if (lightNode) {
        sanitizeSvgHast(lightNode)
      }
      if (darkNode) {
        sanitizeSvgHast(darkNode)
      }

      const wrapper = {
        type: 'element',
        tagName: 'div',
        properties: {
          'className': ['mermaid-diagram'],
          'role': 'region',
          'aria-label': 'Mermaid diagram',
          'tabIndex': 0,
        },
        children: [
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['mermaid-light'] },
            children: lightNode ? [lightNode] : [],
          },
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['mermaid-dark'] },
            children: darkNode ? [darkNode] : [],
          },
        ],
      }

      const idx = instance.parentNode.children.indexOf(instance.targetNode)
      if (idx !== -1) {
        instance.parentNode.children[idx] = wrapper
      }
    }
  }
}
