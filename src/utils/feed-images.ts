import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve as resolvePath } from 'node:path'
import MarkdownIt from 'markdown-it'
import { parse } from 'node-html-parser'
import yaml from 'yaml'

export const FEED_POST_LIMIT = 25

const SUPPORTED_IMAGE_EXT_RE = /\.(?:jpeg|jpg|png|gif|webp)$/i

const markdownParser = new MarkdownIt({ html: true })

export interface CollectFeedImagesOptions {
  /** Consumer project root (or theme root in standalone mode). */
  projectRoot: string
  allLocales: readonly string[]
  defaultLocale: string
  /** Maximum number of recent posts per locale (defaults to 25, matching feed.ts). */
  limit?: number
}

export interface FeedImageManifestEntry {
  /** Lookup key matching `/content/posts/...` used by `src/utils/feed.ts`. */
  key: string
  /** Absolute POSIX-normalized filesystem path to the image file. */
  filePath: string
}

interface PostEntry {
  baseId: string
  lang: string
  publishedMs: number
  body: string
  absPath: string
}

function splitFrontmatter(raw: string): { frontmatter: string, body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) {
    return { frontmatter: '', body: raw }
  }
  return {
    frontmatter: match[1] ?? '',
    body: raw.slice(match[0].length),
  }
}

/**
 * Parse a frontmatter date value the same way Astro's `z.coerce.date()` sees it,
 * normalizing bare space-separated timestamps (e.g. `2022-07-22 22:56:18`) as UTC.
 */
function toTimestampMs(value: unknown): number | undefined {
  if (!value) {
    return undefined
  }
  if (value instanceof Date) {
    const time = value.getTime()
    return Number.isNaN(time) ? undefined : time
  }

  const str = String(value).trim()
  if (!str) {
    return undefined
  }

  const bareTimestamp = str.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/)
  const normalized = bareTimestamp
    ? `${bareTimestamp[1]}T${bareTimestamp[2] ?? '00:00:00'}Z`
    : str

  const time = new Date(normalized).getTime()
  return Number.isNaN(time) ? undefined : time
}

function getBaseId(id: string, allLocales: readonly string[]): string {
  for (const lang of allLocales) {
    const suffix = `.${lang}`
    if (id.endsWith(suffix)) {
      return id.slice(0, -suffix.length)
    }
  }
  return id
}

function buildByLang(
  entries: PostEntry[],
  allLocales: readonly string[],
  defaultLocale: string,
): Partial<Record<string, PostEntry>> {
  const byLang: Partial<Record<string, PostEntry>> = {}
  const baseEntry = entries.find(entry => !entry.lang)

  for (const locale of allLocales) {
    byLang[locale] = entries.find(entry => entry.lang === locale)
  }

  if (baseEntry) {
    const zhEntry = byLang.zh
    const enEntry = byLang.en

    if (allLocales.includes('zh') && !zhEntry) {
      byLang.zh = baseEntry
    }
    if (allLocales.includes('en') && !enEntry && zhEntry) {
      byLang.en = baseEntry
    }
    if (!byLang[defaultLocale]) {
      byLang[defaultLocale] = baseEntry
    }
  }

  return byLang
}

function listMarkdownFiles(rootDir: string): string[] {
  const results: string[] = []
  const visitedDirs = new Set<string>()

  const walk = (currentDir: string) => {
    let realDir: string
    try {
      realDir = realpathSync(currentDir)
    }
    catch {
      return
    }
    if (visitedDirs.has(realDir)) {
      return
    }
    visitedDirs.add(realDir)

    let entries
    try {
      entries = readdirSync(currentDir, { withFileTypes: true })
    }
    catch {
      return
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue
      }
      const fullPath = resolvePath(currentDir, entry.name)
      let isDir = entry.isDirectory()
      let isFile = entry.isFile()
      if (entry.isSymbolicLink()) {
        try {
          const stats = statSync(fullPath)
          isDir = stats.isDirectory()
          isFile = stats.isFile()
        }
        catch {
          continue
        }
      }
      if (isDir) {
        walk(fullPath)
      }
      else if (isFile && /\.(?:md|mdx)$/i.test(entry.name)) {
        results.push(relative(rootDir, fullPath))
      }
    }
  }

  walk(rootDir)
  return results
}

function isInsideDir(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

function extractRelativeImageSources(markdownBody: string): string[] {
  const withoutComments = markdownBody.replace(/<!--[\s\S]*?-->/g, '')
  const html = markdownParser.render(withoutComments)
  const doc = parse(html)
  const sources: string[] = []

  for (const img of doc.getElementsByTagName('img')) {
    const src = img.getAttribute('src')?.trim()
    if (!src) {
      continue
    }
    if (src.startsWith('./') || src.startsWith('../') || src.startsWith('_images/')) {
      sources.push(src)
    }
  }

  return sources
}

function resolveReferencedImage(
  src: string,
  postsDir: string,
  postsRealDir: string,
): FeedImageManifestEntry | null {
  const prefixRemoved = src.replace(/^(?:\.\.\/)+|^\.\//, '')
  const cleanRel = prefixRemoved.split(/[?#]/, 1)[0] ?? ''
  if (!cleanRel) {
    return null
  }

  let decodedRel = cleanRel
  try {
    decodedRel = decodeURIComponent(cleanRel)
  }
  catch {
    decodedRel = cleanRel
  }

  // Try raw path first, then percent-decoded path (for filenames with spaces).
  const candidates = decodedRel === cleanRel ? [cleanRel] : [cleanRel, decodedRel]

  for (const relCandidate of candidates) {
    const resolvedPath = resolvePath(postsDir, relCandidate)
    if (!isInsideDir(postsDir, resolvedPath)) {
      continue
    }
    if (!SUPPORTED_IMAGE_EXT_RE.test(resolvedPath)) {
      continue
    }

    let realFile: string
    try {
      const stats = statSync(resolvedPath)
      if (!stats.isFile()) {
        continue
      }
      realFile = realpathSync(resolvedPath)
    }
    catch {
      continue
    }

    if (!isInsideDir(postsRealDir, realFile)) {
      continue
    }

    const normalizedRel = relative(postsDir, resolvedPath).replace(/\\/g, '/')
    return {
      key: `/content/posts/${normalizedRel}`,
      filePath: resolvedPath.replace(/\\/g, '/'),
    }
  }

  return null
}

/**
 * Scan `content/posts/` for the N most recent published posts per locale
 * (matching `src/utils/content.ts` and `src/utils/feed.ts`) and collect unique
 * local image files referenced by those posts.
 */
export function collectReferencedFeedImages(
  options: CollectFeedImagesOptions,
): FeedImageManifestEntry[] {
  const {
    projectRoot,
    allLocales,
    defaultLocale,
    limit = FEED_POST_LIMIT,
  } = options

  const postsDir = resolvePath(projectRoot, 'content/posts')
  let postsRealDir: string
  try {
    postsRealDir = realpathSync(postsDir)
  }
  catch {
    return []
  }

  const files = listMarkdownFiles(postsDir)
  if (files.length === 0) {
    return []
  }

  const fallbackNow = Date.now()
  const groups = new Map<string, PostEntry[]>()

  for (const file of files) {
    const absPath = resolvePath(postsDir, file)
    let raw: string
    try {
      raw = readFileSync(absPath, 'utf8')
    }
    catch {
      continue
    }

    const { frontmatter, body } = splitFrontmatter(raw)
    let data: Record<string, unknown> = {}
    try {
      data = (yaml.parse(frontmatter) ?? {}) as Record<string, unknown>
    }
    catch {
      continue
    }

    // Mirror content.config.ts draft transform: explicit draft or missing title.
    if (data.draft === true || !data.title) {
      continue
    }

    const relPath = relative(postsDir, absPath).replace(/\\/g, '/')
    const id = relPath.replace(/\.(?:md|mdx)$/i, '')
    const baseId = getBaseId(id, allLocales)
    const lang = typeof data.lang === 'string' ? data.lang : ''
    const publishedMs = toTimestampMs(data.published ?? data.date) ?? fallbackNow

    const entry: PostEntry = {
      baseId,
      lang,
      publishedMs,
      body,
      absPath,
    }

    const bucket = groups.get(baseId) ?? []
    bucket.push(entry)
    groups.set(baseId, bucket)
  }

  const postsByLocale = new Map<string, PostEntry[]>()
  for (const locale of allLocales) {
    postsByLocale.set(locale, [])
  }

  for (const groupEntries of groups.values()) {
    const byLang = buildByLang(groupEntries, allLocales, defaultLocale)
    for (const locale of allLocales) {
      const entry = byLang[locale]
      if (entry) {
        postsByLocale.get(locale)!.push(entry)
      }
    }
  }

  const recentPostFiles = new Map<string, PostEntry>()
  for (const locale of allLocales) {
    const localePosts = postsByLocale.get(locale) ?? []
    localePosts.sort((a, b) => b.publishedMs - a.publishedMs)
    for (const post of localePosts.slice(0, limit)) {
      recentPostFiles.set(post.absPath, post)
    }
  }

  const manifest = new Map<string, FeedImageManifestEntry>()
  for (const post of recentPostFiles.values()) {
    for (const src of extractRelativeImageSources(post.body)) {
      const resolved = resolveReferencedImage(src, postsDir, postsRealDir)
      if (resolved && !manifest.has(resolved.key)) {
        manifest.set(resolved.key, resolved)
      }
    }
  }

  return [...manifest.values()].sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * Generate the virtual module source code for `virtual:retypeset/feed-images`.
 */
export function generateFeedImagesVirtualModule(
  options: CollectFeedImagesOptions,
): string {
  const entries = collectReferencedFeedImages(options)
  if (entries.length === 0) {
    return `// Auto-generated by retypeset-odyssey integration. Do not edit.
export const feedImages = {}
`
  }

  const lines = entries.map(
    entry => `  ${JSON.stringify(entry.key)}: () => import(${JSON.stringify(entry.filePath)}),`,
  )
  return `// Auto-generated by retypeset-odyssey integration. Do not edit.
export const feedImages = {
${lines.join('\n')}
}
`
}
