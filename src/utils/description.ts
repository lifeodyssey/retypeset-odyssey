import type { CollectionEntry } from 'astro:content'
import type { Language } from '@/i18n/config'
import MarkdownIt from 'markdown-it'
import { defaultLocale } from '@/config'

type ExcerptScene = 'list' | 'meta' | 'og' | 'feed'

export interface ListDescription {
  content: string
  isHtml: boolean
}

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

const htmlEntityMap: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': '\'',
  '&nbsp;': ' ',
}

// Cleans text by removing HTML tags and normalizing whitespace.
// Before stripping tags, inserts a middle-dot separator between adjacent
// list items so excerpts of pre-`<!-- more -->` lists still read as a list
// once flattened to a single paragraph. Without this, `<li>A</li><li>B</li>`
// flattens to whitespace-joined `A B` and the excerpt loses its structure.
function cleanTextContent(text: string): string {
  let cleanText = text
    // Adjacent list items → middle-dot separator
    .replace(/<\/li>\s*<li[^>]*>/gi, '</li> · <li>')
    // <br /> behaves like a space
    .replace(/<br\s*\/?>/gi, ' ')
    // Remove HTML tags
    .replace(/<[^>]*>/g, '')

  // Decode HTML entities
  Object.entries(htmlEntityMap).forEach(([entity, char]) => {
    cleanText = cleanText.replace(new RegExp(entity, 'g'), char)
  })

  // Normalize whitespace
  cleanText = cleanText.replace(/\s+/g, ' ')

  // Normalize CJK punctuation spacing
  cleanText = cleanText.replace(/([。？！："」』])\s+/g, '$1')

  return cleanText.trim()
}

// Creates a clean text excerpt with length limits by language and scene
function getExcerpt(text: string, lang: Language, scene: ExcerptScene): string {
  const isCJK = (lang: Language) => ['zh', 'zh-tw', 'ja', 'ko'].includes(lang)
  const length = isCJK(lang)
    ? excerptLengths[scene].cjk
    : excerptLengths[scene].other

  const cleanText = cleanTextContent(text)
  const excerpt = cleanText.slice(0, length).trim()

  // Remove trailing punctuation and add ellipsis
  if (cleanText.length > length) {
    return `${cutAtBoundary(excerpt, length).replace(/\p{P}+$/u, '')}...`
  }

  return excerpt
}

// When an excerpt overflows, back up to the last list-item separator or
// sentence end inside the window (but not below half the budget) so the
// meta description stops at a whole thought instead of mid-word.
function cutAtBoundary(window: string, length: number): string {
  const ends = [
    window.lastIndexOf(' · '),
    ...['。', '！', '？', '.', '!', '?'].map((mark) => {
      const idx = window.lastIndexOf(mark)
      return idx === -1 ? -1 : idx + 1
    }),
  ]
  const end = Math.max(...ends)
  return end >= length / 2 ? window.slice(0, end).trim() : window
}

/** Drop leading disclaimers so meta/OG excerpts start at the thesis. */
function stripTemporalLeadins(markdown: string): string {
  const blocks = markdown.split(/\n{2,}/)
  const isLeadin = (block: string) => {
    const text = block.replace(/^>\s?/gm, '').replace(/^\*\*|\*\*$/g, '').trim()
    if (!text) {
      return true
    }
    return (
      /^(?:本文写于|本文寫於)/.test(text)
      || /^This (?:article|post) was written/i.test(text)
      || /^(?:本稿は|本記事は).{0,80}(?:年|に)/.test(text)
      || /^(?:全文约|全文約)/.test(text)
      || /阅读大约需要/.test(text)
      || /^\*\*?Disclaimer\*\*?/i.test(text)
    )
  }

  while (blocks.length && isLeadin(blocks[0])) {
    blocks.shift()
  }

  if (blocks[0]) {
    const withoutOpeningSentence = blocks[0]
      .replace(/^(?:本文写于|本文寫於)[^。！？\n]*[。！？]\s*/, '')
      .replace(/^This (?:article|post) was written[^.!?\n]*[.!?]\s*/i, '')
    if (withoutOpeningSentence.trim()) {
      blocks[0] = withoutOpeningSentence
    }
  }

  return blocks.join('\n\n')
}

const htmlEscapeMap: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => htmlEscapeMap[char])
}

// Generates post description from existing description or content
export interface DescribableEntry {
  data: {
    description?: string
    lang?: string
  }
  body?: string
}

const moreMarkerRegex = /<!--\s*more\s*-->/i

function renderMarkdownExcerptSource(markdown: string): string {
  const cleanContent = markdown
    .replace(/<!--[\s\S]*?-->/g, '') // Remove remaining HTML comments
    .replace(/```[\s\S]*?```/g, '') // Remove code blocks
    .replace(/^\s*#{1,6}\s+\S.*$/gm, '') // Remove Markdown headings
    .replace(/^\s*::.*$/gm, '') // Remove directive containers
    .replace(/^\s*>\s*\[!.*\]$/gm, '') // Remove GitHub admonition markers
    .replace(/\n{2,}/g, '\n\n') // Normalize newlines

  return markdownParser.render(cleanContent)
}

/**
 * Generates a list-view description that explicitly distinguishes safe
 * Markdown-rendered HTML (`<!-- more -->` excerpts produced with
 * `markdown-it` `{ html: false }`) from plain text (frontmatter
 * `description` or truncated fallback excerpts).
 */
export function getEntryListDescription(
  entry: DescribableEntry,
): ListDescription {
  const lang = (entry.data.lang || defaultLocale) as Language

  if (entry.data.description) {
    return {
      content: entry.data.description,
      isHtml: false,
    }
  }

  const rawContent = entry.body || ''
  const moreMatch = rawContent.match(moreMarkerRegex)
  const moreIndex = moreMatch?.index

  const contentToProcess = moreMatch && moreIndex !== undefined
    ? rawContent.substring(0, moreIndex)
    : rawContent

  const renderedContent = renderMarkdownExcerptSource(contentToProcess)

  if (moreIndex !== undefined) {
    return {
      content: renderedContent,
      isHtml: true,
    }
  }

  return {
    content: getExcerpt(renderedContent, lang, 'list'),
    isHtml: false,
  }
}

export function getEntryDescription(
  entry: DescribableEntry,
  scene: ExcerptScene,
): string {
  if (scene === 'list') {
    const { content, isHtml } = getEntryListDescription(entry)
    if (isHtml) {
      return content
    }
    return content ? `<p>${escapeHtml(content)}</p>` : ''
  }

  const lang = (entry.data.lang || defaultLocale) as Language

  if (entry.data.description) {
    // Only truncate for og scene, return full description for other scenes
    return scene === 'og'
      ? getExcerpt(entry.data.description, lang, scene)
      : entry.data.description
  }

  const rawContent = entry.body || ''

  // Check for <!-- more --> marker (Hexo-style excerpt boundary)
  const moreMatch = rawContent.match(moreMarkerRegex)
  const moreIndex = moreMatch?.index

  // Get content to process (before <!-- more --> if exists)
  let contentToProcess = rawContent
  if (moreMatch && moreIndex !== undefined) {
    contentToProcess = rawContent.substring(0, moreIndex)
  }

  let withoutLeadins = stripTemporalLeadins(contentToProcess)
  if (!withoutLeadins.trim() && moreMatch && moreIndex !== undefined) {
    withoutLeadins = stripTemporalLeadins(
      rawContent.substring(moreIndex + moreMatch[0].length),
    )
  }
  if (withoutLeadins.trim()) {
    contentToProcess = withoutLeadins
  }

  const renderedContent = renderMarkdownExcerptSource(contentToProcess)

  // Apply truncation for meta, og, and feed scenes
  return getExcerpt(renderedContent, lang, scene)
}

export function getPostListDescription(
  post: CollectionEntry<'posts'>,
): ListDescription {
  return getEntryListDescription(post)
}

export function getNoteListDescription(
  note: CollectionEntry<'notes'>,
): ListDescription {
  return getEntryListDescription(note)
}

export function getJournalListDescription(
  journal: CollectionEntry<'journals'>,
): ListDescription {
  return getEntryListDescription(journal)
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
