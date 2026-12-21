import type Token from 'markdown-it/lib/token.mjs'
import MarkdownIt from 'markdown-it'
import { estimateReadingTime } from '../plugins/remark-reading-time.mjs'

const markdownParser = new MarkdownIt({ html: true })

function collectPlainText(tokens: Token[], parts: string[]): void {
  for (const token of tokens) {
    if (token.children && token.children.length > 0) {
      collectPlainText(token.children, parts)
    }
    else if (
      token.type === 'text'
      || token.type === 'code_inline'
      || token.type === 'fence'
      || token.type === 'code_block'
      || token.type === 'html_inline'
      || token.type === 'html_block'
    ) {
      parts.push(token.content)
    }
    else if (token.type === 'softbreak' || token.type === 'hardbreak') {
      parts.push('\n')
    }
  }
}

/**
 * Normalize raw Markdown into plain text matching mdast-util-to-string semantics
 * without invoking rehype, KaTeX, Mermaid, or Shiki.
 */
export function markdownToPlainText(markdown?: string | null): string {
  if (!markdown || !markdown.trim()) {
    return ''
  }

  const tokens = markdownParser.parse(markdown, {})
  const parts: string[] = []
  collectPlainText(tokens, parts)
  return parts.join('')
}

/**
 * Synchronously estimate reading time in minutes directly from a raw Markdown body.
 * Preserves the exact CJK/Latin rates and 1-minute floor from remark-reading-time.mjs.
 */
export function estimateReadingTimeFromMarkdown(markdown?: string | null): number {
  if (!markdown || !markdown.trim()) {
    return 1
  }

  return estimateReadingTime(markdownToPlainText(markdown))
}
