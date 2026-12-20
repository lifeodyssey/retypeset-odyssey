import { toString } from 'mdast-util-to-string'

const CJK_CHAR_REGEX = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]/g
const LATIN_WORD_REGEX = /[A-Z0-9]+(?:['’-][A-Z0-9]+)*/gi

const CJK_CHARS_PER_MINUTE = 450
const LATIN_WORDS_PER_MINUTE = 225

/**
 * Count total words (CJK characters + Latin words) for mixed CJK and Latin text.
 */
export function countWords(text) {
  if (!text || !text.trim()) {
    return 0
  }

  const cjkMatches = text.match(CJK_CHAR_REGEX)
  const cjkCount = cjkMatches ? cjkMatches.length : 0

  const withoutCjk = text.replace(CJK_CHAR_REGEX, ' ')
  const latinMatches = withoutCjk.match(LATIN_WORD_REGEX)
  const latinWordCount = latinMatches ? latinMatches.length : 0

  return cjkCount + latinWordCount
}

/**
 * Estimate reading time in minutes for mixed CJK and Latin text.
 * Uses ~450 CJK chars/min alongside ~225 Latin words/min so long Chinese/Japanese
 * posts do not produce inflated reading-time estimates.
 */
export function estimateReadingTime(text) {
  if (!text || !text.trim()) {
    return 1
  }

  const cjkMatches = text.match(CJK_CHAR_REGEX)
  const cjkCount = cjkMatches ? cjkMatches.length : 0

  const withoutCjk = text.replace(CJK_CHAR_REGEX, ' ')
  const latinMatches = withoutCjk.match(LATIN_WORD_REGEX)
  const latinWordCount = latinMatches ? latinMatches.length : 0

  const minutes = (cjkCount / CJK_CHARS_PER_MINUTE) + (latinWordCount / LATIN_WORDS_PER_MINUTE)
  return Math.max(1, Math.round(minutes))
}

export function remarkReadingTime() {
  return (tree, { data }) => {
    const textOnPage = toString(tree)
    data.astro.frontmatter.minutes = estimateReadingTime(textOnPage)
    data.astro.frontmatter.words = countWords(textOnPage)
  }
}
