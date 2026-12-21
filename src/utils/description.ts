import type { CollectionEntry } from 'astro:content'
import type { Language } from '@/i18n/config'
import MarkdownIt from 'markdown-it'
import { defaultLocale } from '@/config'

type ExcerptScene = 'list' | 'meta' | 'og' | 'feed'

const markdownParser = new MarkdownIt({ html: false })
const excerptLengths: Record<ExcerptScene, { cjk: number, other: number }> = {
  list: {
    cjk: 120,
    other: 240,
  },
  meta: {
    cjk: 120,
    other: 240,
  },
  og: {
    cjk: 70,
    other: 140,
  },
  feed: {
    cjk: 70,
    other: 140,
  },
}

const MAX_EXCERPT_LENGTH = 240
const CJK_LANGUAGES = new Set<Language>(['zh', 'zh-tw', 'ja', 'ko'])
const SENTENCE_END_MARKS = ['。', '！', '？', '.', '!', '?'] as const

const htmlEntityMap: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': '\'',
  '&nbsp;': ' ',
}

// Precompile entity decoding patterns once at module load (preserving order)
const HTML_ENTITY_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = Object.entries(htmlEntityMap).map(
  ([entity, char]) => [new RegExp(entity, 'g'), char] as const,
)

// Hoisted regexes for HTML/URL/text cleanup and excerpt truncation
const ADJACENT_LIST_ITEMS_RE = /<\/li>\s*<li[^>]*>/gi
const BR_TAG_RE = /<br\s*\/?>/gi
const HTML_TAG_RE = /<[^>]*>/g
const RECONSTRUCTED_HTML_TAG_RE = /<\/?[a-z!][^<>]*>/gi
const LEFTOVER_MD_IMAGE_RE = /!\[[^\]]*\]\([^)]*\)/g
const LEFTOVER_MD_REF_IMAGE_RE = /!\[[^\]]*\]\[[^\]]*\]/g
const LEFTOVER_MD_LINK_RE = /\[([^\]]+)\]\([^)]*\)/g
const HAS_HTTP_URL_RE = /https?:\/\//i
const ANGLE_URL_RE = /<https?:\/\/[^>]+>/gi
const PAREN_URL_RE = /\(\s*https?:\/\/[^)\s]+\s*\)/gi
const CJK_PAREN_URL_RE = /（\s*https?:\/\/[^）\s]+\s*）/gi
const BARE_URL_RE = /https?:\/\/[^\s<>()[\]"'）」。，、；：！？]+/gi
const EMPTY_PAREN_RE = /\(\s*\)/g
const EMPTY_CJK_PAREN_RE = /（\s*）/g
const WHITESPACE_RE = /\s+/g
const ORPHAN_SPACE_PUNCT_RE = /\s+([。？！，、；：.,!?])/g
const DANGLING_COLON_RE = /[:：]\s*$/
const CJK_PUNCTUATION_SPACE_RE = /([。？！："」』])\s+/g
const TRAILING_PUNCTUATION_RE = /\p{P}+$/u

// Hoisted regexes for temporal lead-in stripping
const PARAGRAPH_SPLIT_RE = /\n{2,}/
const BLOCKQUOTE_PREFIX_RE = /^>\s?/gm
const BOLD_WRAP_RE = /^\*\*|\*\*$/g
const TEMPORAL_LEADIN_PATTERNS: readonly RegExp[] = [
  /^(?:本文写于|本文寫於)/,
  /^This (?:article|post) was written/i,
  /^(?:本稿は|本記事は).{0,80}(?:年|に)/,
  /^(?:全文约|全文約)/,
  /阅读大约需要/,
  /^\*\*?Disclaimer\*\*?/i,
]
const CJK_OPENING_SENTENCE_RE = /^(?:本文写于|本文寫於)[^。！？\n]*[。！？]\s*/
const EN_OPENING_SENTENCE_RE = /^This (?:article|post) was written[^.!?\n]*[.!?]\s*/i

// Hoisted regexes for Markdown cleanup in getEntryDescription
const MORE_MARKER_RE = /<!--\s*more\s*-->/i
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g
const CODE_BLOCK_RE = /```[\s\S]*?```/g
const MARKDOWN_HEADING_RE = /^\s*#{1,6}\s+\S.*$/gm
const DIRECTIVE_CONTAINER_RE = /^\s*::.*$/gm
const GITHUB_ADMONITION_RE = /^\s*>\s*\[!.*\]$/gm
const REF_LINK_DEF_RE = /^\s*\[[^\]]+\]:\s*\S.*$/gm
const MULTIPLE_NEWLINES_RE = /\n{2,}/g

interface EntryCache {
  plainText?: string
  scenes: Partial<Record<ExcerptScene, string>>
}

interface WeakCacheRecord {
  body: string
  description: string
  lang: Language
  entryCache: EntryCache
}

const MAX_CONTENT_CACHE_ENTRIES = 2000
const weakEntryCache = new WeakMap<DescribableEntry, WeakCacheRecord>()
const contentEntryCache = new Map<string, EntryCache>()

function hashStringPair(str: string): string {
  let h1 = 0xDEADBEEF
  let h2 = 0x41C6CE57
  let h3 = 0xDEADBEEF ^ 0x9E3779B9
  let h4 = 0x41C6CE57 ^ 0x9E3779B9
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
    h3 = Math.imul(h3 ^ ch, 2246822519)
    h4 = Math.imul(h4 ^ ch, 3266489917)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  h3 = Math.imul(h3 ^ (h3 >>> 16), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909)
  h4 = Math.imul(h4 ^ (h4 >>> 16), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909)
  const p1 = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  const p2 = 4294967296 * (2097151 & h4) + (h3 >>> 0)
  return `${p1.toString(36)}:${p2.toString(36)}`
}

function getContentCacheKey(
  effectiveContent: string,
  hasMore: boolean,
  description: string,
  lang: Language,
): string {
  const bodyHash = hashStringPair(effectiveContent)
  const descHash = description ? hashStringPair(description) : '0'
  return `${lang}:${hasMore ? 1 : 0}:${effectiveContent.length}:${bodyHash}:${description.length}:${descHash}`
}

function getEntryCache(
  entry: DescribableEntry,
  rawBody: string,
  effectiveContent: string,
  hasMore: boolean,
  rawDescription: string,
  lang: Language,
): EntryCache {
  const weakRecord = weakEntryCache.get(entry)
  if (
    weakRecord
    && weakRecord.body === rawBody
    && weakRecord.description === rawDescription
    && weakRecord.lang === lang
  ) {
    return weakRecord.entryCache
  }

  const key = getContentCacheKey(effectiveContent, hasMore, rawDescription, lang)
  let entryCache = contentEntryCache.get(key)
  if (!entryCache) {
    if (contentEntryCache.size >= MAX_CONTENT_CACHE_ENTRIES) {
      const oldestKey = contentEntryCache.keys().next().value
      if (oldestKey !== undefined) {
        contentEntryCache.delete(oldestKey)
      }
    }
    entryCache = { scenes: {} }
    contentEntryCache.set(key, entryCache)
  }

  weakEntryCache.set(entry, {
    body: rawBody,
    description: rawDescription,
    lang,
    entryCache,
  })
  return entryCache
}

// Cleans text by removing HTML tags, bare URLs, leftover markdown link/image
// syntax, and normalizing whitespace.
// Before stripping tags, inserts a middle-dot separator between adjacent
// list items so excerpts of pre-`<!-- more -->` lists still read as a list
// once flattened to a single paragraph. Without this, `<li>A</li><li>B</li>`
// collapses into `AB` with no boundary between items.
function cleanTextContent(text: string): string {
  let cleanText = text
    // Adjacent list items → middle-dot separator
    .replace(ADJACENT_LIST_ITEMS_RE, '</li> · <li>')
    // <br /> behaves like a space
    .replace(BR_TAG_RE, ' ')
    // Remove HTML tags
    .replace(HTML_TAG_RE, '')

  // Decode HTML entities using precompiled regexes
  if (cleanText.includes('&')) {
    for (const [pattern, char] of HTML_ENTITY_REPLACEMENTS) {
      cleanText = cleanText.replace(pattern, char)
    }
  }

  // Strip leftover markdown image syntax and unwrap leftover markdown links
  cleanText = cleanText
    .replace(LEFTOVER_MD_IMAGE_RE, '')
    .replace(LEFTOVER_MD_REF_IMAGE_RE, '')
    .replace(LEFTOVER_MD_LINK_RE, '$1')

  // Strip angle-bracket autolinks, parenthesized URLs, and bare HTTP(S) URLs
  const hadUrl = HAS_HTTP_URL_RE.test(cleanText)
  if (hadUrl) {
    cleanText = cleanText
      .replace(ANGLE_URL_RE, '')
      .replace(PAREN_URL_RE, '')
      .replace(CJK_PAREN_URL_RE, '')
      .replace(BARE_URL_RE, '')
      .replace(EMPTY_PAREN_RE, '')
      .replace(EMPTY_CJK_PAREN_RE, '')
  }

  // Normalize whitespace
  cleanText = cleanText.replace(WHITESPACE_RE, ' ')

  // Clean orphaned spaces before punctuation and dangling colons left by stripped URLs
  cleanText = cleanText.replace(ORPHAN_SPACE_PUNCT_RE, '$1')
  if (hadUrl) {
    cleanText = cleanText.replace(DANGLING_COLON_RE, '')
  }

  // Normalize CJK punctuation spacing
  cleanText = cleanText.replace(CJK_PUNCTUATION_SPACE_RE, '$1')

  return cleanText.trim()
}

// Strips HTML tags reconstructed after entity decoding (e.g. `&lt;span&gt;` -> `<span>`)
// for feed excerpts without stripping non-tag angle brackets like `1 < 2 && 3 > 2`.
function stripReconstructedHtmlTags(text: string): string {
  if (!text.includes('<')) {
    return text
  }

  let cleaned = text
  let prev = ''
  while (cleaned !== prev) {
    prev = cleaned
    cleaned = cleaned.replace(RECONSTRUCTED_HTML_TAG_RE, '')
  }

  return cleaned
    .replace(WHITESPACE_RE, ' ')
    .replace(ORPHAN_SPACE_PUNCT_RE, '$1')
    .replace(CJK_PUNCTUATION_SPACE_RE, '$1')
    .trim()
}

// Truncates already-cleaned text to length limits by language and scene
function truncateCleanText(cleanText: string, lang: Language, scene: ExcerptScene): string {
  const length = CJK_LANGUAGES.has(lang)
    ? excerptLengths[scene].cjk
    : excerptLengths[scene].other

  const excerpt = cleanText.slice(0, length).trim()

  // Remove trailing punctuation and add ellipsis
  if (cleanText.length > length) {
    return `${cutAtBoundary(excerpt, length).replace(TRAILING_PUNCTUATION_RE, '')}...`
  }

  return excerpt
}

// Creates a clean text excerpt with length limits by language and scene
function getExcerpt(text: string, lang: Language, scene: ExcerptScene): string {
  return truncateCleanText(cleanTextContent(text), lang, scene)
}

// When an excerpt overflows, back up to the last list-item separator or
// sentence end inside the window (but not below half the budget) so the
// meta description stops at a whole thought instead of mid-word.
function cutAtBoundary(window: string, length: number): string {
  let end = window.lastIndexOf(' · ')
  for (const mark of SENTENCE_END_MARKS) {
    const idx = window.lastIndexOf(mark)
    if (idx !== -1 && idx + 1 > end) {
      end = idx + 1
    }
  }
  return end >= length / 2 ? window.slice(0, end).trim() : window
}

/** Drop leading disclaimers so meta/OG excerpts start at the thesis. */
function stripTemporalLeadins(markdown: string): string {
  const blocks = markdown.split(PARAGRAPH_SPLIT_RE)
  const isLeadin = (block: string) => {
    const text = block.replace(BLOCKQUOTE_PREFIX_RE, '').replace(BOLD_WRAP_RE, '').trim()
    if (!text) {
      return true
    }
    return TEMPORAL_LEADIN_PATTERNS.some(pattern => pattern.test(text))
  }

  while (blocks.length && isLeadin(blocks[0])) {
    blocks.shift()
  }

  if (blocks[0]) {
    const withoutOpeningSentence = blocks[0]
      .replace(CJK_OPENING_SENTENCE_RE, '')
      .replace(EN_OPENING_SENTENCE_RE, '')
    if (withoutOpeningSentence.trim()) {
      blocks[0] = withoutOpeningSentence
    }
  }

  return blocks.join('\n\n')
}

function cleanMarkdownContent(content: string): string {
  return content
    .replace(HTML_COMMENT_RE, '') // Remove remaining HTML comments
    .replace(CODE_BLOCK_RE, '') // Remove code blocks
    .replace(MARKDOWN_HEADING_RE, '') // Remove Markdown headings
    .replace(DIRECTIVE_CONTAINER_RE, '') // Remove directive containers
    .replace(GITHUB_ADMONITION_RE, '') // Remove GitHub admonition markers
    .replace(REF_LINK_DEF_RE, '') // Remove reference link definitions
    .replace(LEFTOVER_MD_IMAGE_RE, '') // Remove inline Markdown images
    .replace(LEFTOVER_MD_REF_IMAGE_RE, '') // Remove reference Markdown images
    .replace(ANGLE_URL_RE, '') // Remove angle-bracket autolinks
    .replace(MULTIPLE_NEWLINES_RE, '\n\n') // Normalize newlines
}

function hasRemainingProse(markdown: string): boolean {
  const stripped = cleanMarkdownContent(markdown)
    .replace(LEFTOVER_MD_LINK_RE, '$1')
    .replace(PAREN_URL_RE, '')
    .replace(CJK_PAREN_URL_RE, '')
    .replace(BARE_URL_RE, '')
    .replace(EMPTY_PAREN_RE, '')
    .replace(EMPTY_CJK_PAREN_RE, '')
  return stripped.trim().length > 0
}

function renderToCleanText(markdown: string): string {
  const renderedContent = markdownParser.render(cleanMarkdownContent(markdown))
  return cleanTextContent(renderedContent)
}

// Generates post description from existing description or content
export interface DescribableEntry {
  data: {
    description?: string
    lang?: string
  }
  body?: string
}

export function getEntryDescription(
  entry: DescribableEntry,
  scene: ExcerptScene,
): string {
  const lang = (entry.data.lang || defaultLocale) as Language
  const rawDescription = entry.data.description || ''

  if (rawDescription) {
    // Only truncate for og scene, return full description for other scenes
    if (scene !== 'og') {
      return rawDescription
    }
    const entryCache = getEntryCache(entry, '', '', false, rawDescription, lang)
    const cached = entryCache.scenes.og
    if (cached !== undefined) {
      return cached
    }
    const result = getExcerpt(rawDescription, lang, 'og')
    entryCache.scenes.og = result
    return result
  }

  const rawContent = entry.body || ''

  // Tier 1 fast path: O(1) lookup when the same entry object is reused unchanged
  const weakRecord = weakEntryCache.get(entry)
  let entryCache: EntryCache | undefined
  if (
    weakRecord
    && weakRecord.body === rawContent
    && weakRecord.description === ''
    && weakRecord.lang === lang
  ) {
    entryCache = weakRecord.entryCache
    const cachedScene = entryCache.scenes[scene]
    if (cachedScene !== undefined) {
      return cachedScene
    }
  }

  // Check for <!-- more --> marker (Hexo-style excerpt boundary)
  const moreMatch = rawContent.match(MORE_MARKER_RE)
  const moreIndex = moreMatch?.index
  const hasMore = moreMatch !== null && moreIndex !== undefined
  const baseContent = hasMore ? rawContent.substring(0, moreIndex) : rawContent
  const afterMoreContent = hasMore
    ? rawContent.substring(moreIndex + moreMatch[0].length)
    : ''

  let baseWithoutLeadins: string | undefined
  if (!entryCache) {
    // When <!-- more --> is present and the pre-marker content still has prose
    // after stripping lead-ins, URLs, and images, nothing after <!-- more -->
    // affects any scene. Hashing only baseContent avoids scanning huge bodies.
    if (hasMore) {
      baseWithoutLeadins = stripTemporalLeadins(baseContent)
    }
    const canHashBaseOnly = hasMore
      && hasRemainingProse(baseContent)
      && hasRemainingProse(baseWithoutLeadins ?? '')
    const effectiveContent = canHashBaseOnly ? baseContent : rawContent
    entryCache = getEntryCache(entry, rawContent, effectiveContent, hasMore, '', lang)

    const cachedScene = entryCache.scenes[scene]
    if (cachedScene !== undefined) {
      return cachedScene
    }
  }

  if (scene === 'list') {
    let listText = renderToCleanText(baseContent)
    if (!listText && afterMoreContent) {
      listText = renderToCleanText(afterMoreContent)
    }

    // Always normalize to clean plain-text excerpt (including 'list' with
    // <!-- more -->) so long Markdown lists, blockquotes, or code snippets
    // never break vertical rhythm across posts on the home feed.
    const result = truncateCleanText(listText, lang, 'list')
    entryCache.scenes.list = result
    return result
  }

  let plainText = entryCache.plainText
  if (plainText === undefined) {
    let contentToProcess = baseContent
    let usedAfterMore = false
    let withoutLeadins = baseWithoutLeadins ?? stripTemporalLeadins(baseContent)
    if (!withoutLeadins.trim() && afterMoreContent) {
      withoutLeadins = stripTemporalLeadins(afterMoreContent)
      usedAfterMore = true
    }
    if (withoutLeadins.trim()) {
      contentToProcess = withoutLeadins
    }

    let cleaned = renderToCleanText(contentToProcess)
    if (!cleaned && afterMoreContent && !usedAfterMore) {
      const fallbackSource = stripTemporalLeadins(afterMoreContent) || afterMoreContent
      cleaned = renderToCleanText(fallbackSource)
      usedAfterMore = true
    }

    // Keep only up to MAX_EXCERPT_LENGTH + 1 chars to bound memory while
    // preserving exact slice and overflow semantics across all scenes.
    plainText = cleaned.slice(0, MAX_EXCERPT_LENGTH + 1)
    entryCache.plainText = plainText

    // If stripTemporalLeadins left baseContent unchanged and we did not fall
    // back to post-more content, the rendered text is identical to what the
    // 'list' scene needs — cache it now to avoid a second markdown-it pass.
    if (!usedAfterMore && contentToProcess === baseContent && entryCache.scenes.list === undefined) {
      entryCache.scenes.list = truncateCleanText(plainText, lang, 'list')
    }
  }

  const textForScene = scene === 'feed'
    ? stripReconstructedHtmlTags(plainText)
    : plainText
  const result = truncateCleanText(textForScene, lang, scene)
  entryCache.scenes[scene] = result
  return result
}

export function getPostDescription(
  post: CollectionEntry<'posts'>,
  scene: ExcerptScene,
): string {
  return getEntryDescription(post, scene)
}

export function getNoteDescription(
  note: CollectionEntry<'notes'>,
  scene: ExcerptScene,
): string {
  return getEntryDescription(note, scene)
}

export function getJournalDescription(
  journal: CollectionEntry<'journals'>,
  scene: ExcerptScene,
): string {
  return getEntryDescription(journal, scene)
}
