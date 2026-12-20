export interface LlmsPostLike {
  data: {
    published?: Date | string
    draft?: boolean
  }
}

export interface SelectLlmsPostsOptions<T extends LlmsPostLike> {
  featuredSlugs?: readonly string[]
  recentCount?: number
  getSlug: (post: T) => string
}

export interface LlmsPostSelection<T> {
  featured: T[]
  recent: T[]
  all: T[]
}

const LANGUAGE_LABELS: Record<string, string> = {
  'de': 'Deutsch',
  'en': 'English',
  'es': 'Español',
  'fr': 'Français',
  'ja': '日本語',
  'ko': '한국어',
  'pl': 'Polski',
  'pt': 'Português',
  'ru': 'Русский',
  'zh': '中文',
  'zh-tw': '繁體中文',
}

export function getLanguageLabel(lang: string): string {
  return LANGUAGE_LABELS[lang] ?? lang.toUpperCase()
}

function getPublishedTimestamp(post: LlmsPostLike): number {
  const value = post.data.published
  if (!value) {
    return 0
  }
  const date = value instanceof Date ? value : new Date(value)
  const time = date.valueOf()
  return Number.isNaN(time) ? 0 : time
}

/**
 * Select featured posts (in configured order, deduplicated) followed by recent
 * non-featured posts sorted by publication date descending.
 */
export function selectLlmsPosts<T extends LlmsPostLike>(
  posts: readonly T[],
  options: SelectLlmsPostsOptions<T>,
): LlmsPostSelection<T> {
  const { featuredSlugs = [], recentCount = 10, getSlug } = options
  const publishedPosts = posts.filter(post => !post.data.draft)

  const bySlug = new Map<string, T>()
  for (const post of publishedPosts) {
    const slug = getSlug(post)
    if (!bySlug.has(slug)) {
      bySlug.set(slug, post)
    }
  }

  const featured: T[] = []
  const featuredSet = new Set<string>()
  for (const slug of featuredSlugs) {
    if (featuredSet.has(slug)) {
      continue
    }
    const post = bySlug.get(slug)
    if (post) {
      featured.push(post)
      featuredSet.add(slug)
    }
  }

  const limit = Math.max(0, recentCount)
  const recent = publishedPosts
    .filter(post => !featuredSet.has(getSlug(post)))
    .sort((a, b) => getPublishedTimestamp(b) - getPublishedTimestamp(a))
    .slice(0, limit)

  return {
    featured,
    recent,
    all: [...featured, ...recent],
  }
}

export function publicSiteUrl(
  path: string,
  site: URL | string | undefined,
): string {
  if (!site) {
    return path
  }

  const origin = typeof site === 'string' ? site : site.href
  const baseOrigin = origin.endsWith('/') ? origin : `${origin}/`

  return new URL(path.replace(/^\//, ''), baseOrigin).href
}

interface MarkdownSegment {
  type: 'code' | 'text'
  content: string
}

function splitMarkdownByFences(markdown: string): MarkdownSegment[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const segments: MarkdownSegment[] = []
  let buffer: string[] = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  const flush = (type: 'code' | 'text') => {
    if (buffer.length > 0) {
      segments.push({ type, content: buffer.join('\n') })
      buffer = []
    }
  }

  for (const line of lines) {
    if (!inFence) {
      const openMatch = line.match(/^\s*(`{3,}|~{3,})/)
      if (openMatch) {
        flush('text')
        inFence = true
        fenceChar = openMatch[1][0]
        fenceLen = openMatch[1].length
        buffer.push(line)
      }
      else {
        buffer.push(line)
      }
    }
    else {
      buffer.push(line)
      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/)
      if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
        flush('code')
        inFence = false
        fenceChar = ''
        fenceLen = 0
      }
    }
  }

  flush(inFence ? 'code' : 'text')
  return segments
}

function protectInlineCode(text: string): { masked: string, restore: (value: string) => string } {
  const spans: string[] = []
  const masked = text.replace(/(`+)([\s\S]*?)\1/g, (match) => {
    const token = `@@LLMS_INLINE_CODE_${spans.length}@@`
    spans.push(match)
    return token
  })
  return {
    masked,
    restore: (value: string) => value.replace(/@@LLMS_INLINE_CODE_(\d+)@@/g, (_m, idx) => spans[Number(idx)] ?? ''),
  }
}

/**
 * Clean post Markdown for `llms-full.txt` while keeping fenced code blocks
 * untouched:
 * 1. Strips HTML comments (including `<!-- more -->`) outside code fences.
 * 2. Extracts `[^id]: ...` footnote definitions and strips inline `[^id]`
 *    markers outside code fences and inline code spans, appending definitions
 *    as a clean `### Notes` list when present.
 * 3. Demotes ATX headings outside code fences so body headings start at `###`
 *    (zero `#` or `##` collisions with each post's `## <Title>` heading).
 */
export function sanitizeLlmsMarkdown(markdown: string): string {
  if (!markdown.trim()) {
    return ''
  }

  const segments = splitMarkdownByFences(markdown)
  const footnotes: string[] = []

  // Pass 1: strip HTML comments and footnote definitions/markers outside code fences.
  const cleanedSegments: MarkdownSegment[] = segments.map((segment) => {
    if (segment.type === 'code') {
      return segment
    }

    const { masked, restore } = protectInlineCode(segment.content)
    const withoutComments = masked.replace(/<!--[\s\S]*?-->/g, '')

    const lines = withoutComments.split('\n')
    const keptLines: string[] = []
    let activeFootnoteIndex = -1

    for (const line of lines) {
      const defMatch = line.match(/^\[\^([^\]]+)\]:(.*)$/)
      if (defMatch) {
        const noteText = defMatch[2].trim()
        footnotes.push(noteText)
        activeFootnoteIndex = footnotes.length - 1
        continue
      }

      if (activeFootnoteIndex !== -1) {
        if (/^(?: {2,}|\t)\S/.test(line)) {
          const continuation = line.trim()
          footnotes[activeFootnoteIndex] = footnotes[activeFootnoteIndex]
            ? `${footnotes[activeFootnoteIndex]} ${continuation}`
            : continuation
          continue
        }
        if (line.trim() === '') {
          activeFootnoteIndex = -1
          keptLines.push(line)
          continue
        }
        activeFootnoteIndex = -1
      }

      // Strip inline footnote markers like [^1] or [^cordis-paper]
      keptLines.push(line.replace(/\[\^[^\]]+\]/g, ''))
    }

    return {
      type: 'text',
      content: restore(keptLines.join('\n')),
    }
  })

  // Pass 2: find the minimum ATX heading level across all text segments so
  // headings are demoted uniformly and always start at level 3 (###) or deeper.
  let minHeadingLevel = Infinity
  for (const segment of cleanedSegments) {
    if (segment.type !== 'text') {
      continue
    }
    for (const line of segment.content.split('\n')) {
      const headingMatch = line.match(/^(#{1,6})[ \t\u3000]+\S/)
      if (headingMatch) {
        minHeadingLevel = Math.min(minHeadingLevel, headingMatch[1].length)
      }
    }
  }

  const headingShift = minHeadingLevel < 3 ? 3 - minHeadingLevel : 0

  // Pass 3: demote headings and collapse excess blank lines outside code fences.
  const finalSegments = cleanedSegments.map((segment) => {
    if (segment.type === 'code') {
      return segment.content
    }

    const demoted = segment.content
      .split('\n')
      .map((line) => {
        if (/^#{1,6}[ \t\u3000]*$/.test(line)) {
          return ''
        }
        if (headingShift > 0) {
          return line.replace(/^(#{1,6})([ \t\u3000]+\S.*)$/, (_m, hashes: string, rest: string) => {
            const nextLevel = Math.min(6, hashes.length + headingShift)
            return `${'#'.repeat(nextLevel)}${rest}`
          })
        }
        return line
      })
      .join('\n')

    return demoted.replace(/\n{3,}/g, '\n\n')
  })

  // Collapse multiple blank lines only at text boundaries, never inside code fences.
  const normalizedSegments = finalSegments.map((content, index) => {
    if (cleanedSegments[index].type === 'code') {
      return content
    }
    return content.replace(/\n{3,}/g, '\n\n')
  })

  let result = normalizedSegments.join('\n').trim()

  const nonEmptyFootnotes = footnotes
    .map(note => note.replace(/\[\^[^\]]+\]/g, '').trim())
    .filter(Boolean)

  if (nonEmptyFootnotes.length > 0) {
    const notesBlock = [
      '### Notes',
      '',
      ...nonEmptyFootnotes.map(note => `- ${note}`),
    ].join('\n')
    result = result ? `${result}\n\n${notesBlock}` : notesBlock
  }

  return result
}
