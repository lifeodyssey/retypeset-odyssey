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

const htmlEntityMap: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': '\'',
  '&nbsp;': ' ',
}

// Cleans text by removing HTML tags, bare URLs, leftover markdown link/image
// syntax, and normalizing whitespace.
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

  // Strip leftover markdown image syntax and unwrap leftover markdown links
  cleanText = cleanText
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')

  // Strip angle-bracket autolinks, parenthesized URLs, and bare HTTP(S) URLs
  const hadUrl = /https?:\/\//i.test(cleanText)
  cleanText = cleanText
    .replace(/<https?:\/\/[^>]+>/gi, '')
    .replace(/\(\s*https?:\/\/[^)\s]+\s*\)/gi, '')
    .replace(/（\s*https?:\/\/[^）\s]+\s*）/gi, '')
    .replace(/https?:\/\/[^\s<>()[\]"'）」。，、；：！？]+/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/（\s*）/g, '')

  // Normalize whitespace
  cleanText = cleanText.replace(/\s+/g, ' ')

  // Clean orphaned spaces before punctuation and dangling colons left by stripped URLs
  cleanText = cleanText.replace(/\s+([。？！，、；：.,!?])/g, '$1')
  if (hadUrl) {
    cleanText = cleanText.replace(/[:：]\s*$/, '')
  }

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

// Generates post description from existing description or content
export interface DescribableEntry {
  data: {
    description?: string
    lang?: string
  }
  body?: string
}

function renderCleanExcerpt(
  markdown: string,
  lang: Language,
  scene: ExcerptScene,
): string {
  const cleanContent = markdown
    .replace(/<!--[\s\S]*?-->/g, '') // Remove remaining HTML comments
    .replace(/```[\s\S]*?```/g, '') // Remove code blocks
    .replace(/^\s*#{1,6}\s+\S.*$/gm, '') // Remove Markdown headings
    .replace(/^\s*::.*$/gm, '') // Remove directive containers
    .replace(/^\s*>\s*\[!.*\]$/gm, '') // Remove GitHub admonition markers
    .replace(/^\s*\[[^\]]+\]:\s*\S.*$/gm, '') // Remove reference link definitions
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // Remove inline Markdown images
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, '') // Remove reference Markdown images
    .replace(/<https?:\/\/[^>]+>/gi, '') // Remove angle-bracket autolinks
    .replace(/\n{2,}/g, '\n\n') // Normalize newlines

  const renderedContent = markdownParser.render(cleanContent)

  // Always normalize to clean plain-text excerpt (including 'list' with
  // <!-- more -->) so long Markdown lists, blockquotes, or code snippets
  // never break vertical rhythm across posts on the home feed.
  return getExcerpt(renderedContent, lang, scene)
}

export function getEntryDescription(
  entry: DescribableEntry,
  scene: ExcerptScene,
): string {
  const lang = (entry.data.lang || defaultLocale) as Language

  if (entry.data.description) {
    // Only truncate for og scene, return full description for other scenes
    return scene === 'og'
      ? getExcerpt(entry.data.description, lang, scene)
      : entry.data.description
  }

  const rawContent = entry.body || ''

  // Check for <!-- more --> marker (Hexo-style excerpt boundary)
  const moreMarkerRegex = /<!--\s*more\s*-->/i
  const moreMatch = rawContent.match(moreMarkerRegex)
  const moreIndex = moreMatch?.index
  const afterMoreContent = moreMatch && moreIndex !== undefined
    ? rawContent.substring(moreIndex + moreMatch[0].length)
    : ''

  // Get content to process (before <!-- more --> if exists)
  let contentToProcess = moreMatch && moreIndex !== undefined
    ? rawContent.substring(0, moreIndex)
    : rawContent

  if (scene !== 'list') {
    let withoutLeadins = stripTemporalLeadins(contentToProcess)
    if (!withoutLeadins.trim() && afterMoreContent) {
      withoutLeadins = stripTemporalLeadins(afterMoreContent)
    }
    if (withoutLeadins.trim()) {
      contentToProcess = withoutLeadins
    }
  }

  const excerpt = renderCleanExcerpt(contentToProcess, lang, scene)
  if (!excerpt && afterMoreContent) {
    const fallbackSource = scene !== 'list'
      ? stripTemporalLeadins(afterMoreContent) || afterMoreContent
      : afterMoreContent
    return renderCleanExcerpt(fallbackSource, lang, scene)
  }

  return excerpt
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
