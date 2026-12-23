import type { Language } from '../src/i18n/config.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { satteri } from '@astrojs/markdown-satteri'
import MarkdownIt from 'markdown-it'
import { estimateReadingTime } from '../src/plugins/remark-reading-time.mjs'
import { satteriContainerDirectives } from '../src/plugins/satteri-container-directives.mjs'
import { satteriHasMath } from '../src/plugins/satteri-has-math.mjs'
import { satteriLeafDirectives } from '../src/plugins/satteri-leaf-directives.mjs'
import { satteriReadingTime } from '../src/plugins/satteri-reading-time.mjs'
import { estimateReadingTimeFromMarkdown, markdownToPlainText } from '../src/utils/reading-time.ts'

interface MockEntry {
  id: string
  collection: string
  body?: string
  data: {
    title: string
    published: Date
    updated?: Date
    draft?: boolean
    lang: string
    tags?: string[]
  }
}

interface ReadingTimeTestHarness {
  allLocales: Language[]
  defaultLocale: Language
  collections: Record<string, MockEntry[]>
  renderCalls: string[]
}

declare global {
  // eslint-disable-next-line vars-on-top
  var __readingTimeTestHarness: ReadingTimeTestHarness | undefined
}

const cacheModuleUrl = new URL('../src/utils/cache.ts', import.meta.url).href
const readingTimeModuleUrl = new URL('../src/utils/reading-time.ts', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'astro:content') {
      return { url: 'mock:rt-astro-content', shortCircuit: true }
    }
    if (specifier === '@/config') {
      return { url: 'mock:rt-config', shortCircuit: true }
    }
    if (specifier === '@/utils/cache') {
      return { url: cacheModuleUrl, shortCircuit: true }
    }
    if (specifier === '@/utils/reading-time') {
      return { url: readingTimeModuleUrl, shortCircuit: true }
    }
    if (specifier === '@/i18n/path') {
      return { url: 'mock:rt-i18n-path', shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === 'mock:rt-astro-content') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export async function getCollection(collection, filter) {
  const harness = globalThis.__readingTimeTestHarness
  const entries = harness.collections[collection] ?? []
  return typeof filter === 'function' ? entries.filter(filter) : [...entries]
}

export async function render(entry) {
  const harness = globalThis.__readingTimeTestHarness
  harness.renderCalls.push(entry.id)
  throw new Error('render() must not be invoked by collection listing helpers')
}
`,
      }
    }

    if (url === 'mock:rt-config') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
const harness = globalThis.__readingTimeTestHarness
export const allLocales = harness.allLocales
export const defaultLocale = harness.defaultLocale
`,
      }
    }

    if (url === 'mock:rt-i18n-path') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export const getPostPath = (slug, lang) => \`/\${lang}/posts/\${slug}\`
export const getNotePath = (slug, lang) => \`/\${lang}/notes/\${slug}\`
export const getJournalPath = (slug, lang) => \`/\${lang}/journals/\${slug}\`
`,
      }
    }

    const result = nextLoad(url, context)
    if (url.includes('/src/utils/content.ts') && typeof result.source === 'string') {
      return {
        ...result,
        source: result.source.replaceAll('import.meta.env.DEV', 'false'),
      }
    }
    return result
  },
})

type ContentModule = typeof import('../src/utils/content.ts')
type DynamicModule = typeof import('../src/utils/dynamic-collections.ts')

let caseCounter = 0

async function loadModules(collections: Record<string, MockEntry[]>) {
  const harness: ReadingTimeTestHarness = {
    allLocales: ['zh', 'en', 'ja'],
    defaultLocale: 'zh',
    collections,
    renderCalls: [],
  }
  globalThis.__readingTimeTestHarness = harness
  const caseId = ++caseCounter
  const contentUrl = new URL(`../src/utils/content.ts?rt=${caseId}`, import.meta.url).href
  const dynamicUrl = new URL(`../src/utils/dynamic-collections.ts?rt=${caseId}`, import.meta.url).href
  const [contentMod, dynamicMod] = await Promise.all([
    import(contentUrl) as Promise<ContentModule>,
    import(dynamicUrl) as Promise<DynamicModule>,
  ])
  return { contentMod, dynamicMod, harness }
}

function makeEntry(
  collection: string,
  id: string,
  body: string | undefined,
  lang = 'zh',
): MockEntry {
  return {
    id,
    collection,
    body,
    data: {
      title: id,
      published: new Date('2026-01-15T00:00:00Z'),
      draft: false,
      lang,
      tags: [],
    },
  }
}

test('estimateReadingTimeFromMarkdown safely returns 1 minute for empty, whitespace, or missing bodies', () => {
  assert.equal(estimateReadingTimeFromMarkdown(undefined), 1)
  assert.equal(estimateReadingTimeFromMarkdown(null), 1)
  assert.equal(estimateReadingTimeFromMarkdown(''), 1)
  assert.equal(estimateReadingTimeFromMarkdown('   \n\t  '), 1)
  assert.equal(markdownToPlainText(undefined), '')
  assert.equal(markdownToPlainText('   '), '')
})

test('estimateReadingTimeFromMarkdown accurately estimates mixed CJK and Latin Markdown without URL inflation', () => {
  // 900 CJK chars (2 min at 450/min) + 450 Latin words (2 min at 225/min) = 4 min
  const cjkBlock = '中'.repeat(900)
  const latinBlock = Array.from({ length: 450 }).fill('token').join(' ')
  const longUrls = Array.from({ length: 40 }, (_, i) =>
    `[link](https://example.com/very/long/path/segment-${i}/alpha/beta/gamma/delta?query=value)`).join(' ')
  const refDefs = Array.from({ length: 20 }, (_, i) =>
    `[ref-${i}]: https://example.org/reference/doc/section-${i}/extra/words/here`).join('\n')

  const markdown = [
    '# Heading',
    '',
    `**${cjkBlock}**`,
    '',
    latinBlock,
    '',
    '![diagram](https://img.example.com/assets/deep/nested/diagram-2026.png)',
    '',
    longUrls,
    '',
    refDefs,
  ].join('\n')

  // 900 CJK (2.0 min) + ~492 Latin words including heading/alt/link labels (~2.18 min) -> 4 min
  // Without URL stripping, the 60 long URLs would add ~500+ extra words and inflate to 6-7 min.
  assert.equal(estimateReadingTimeFromMarkdown(markdown), 4)
  assert.equal(
    estimateReadingTimeFromMarkdown(markdown),
    estimateReadingTime(markdownToPlainText(markdown)),
  )
})

test('estimateReadingTimeFromMarkdown matches satteriReadingTime pipeline across CJK, Latin, and mixed Markdown', async () => {
  const factory = satteri({
    features: { directive: true, math: true },
    mdastPlugins: [
      satteriHasMath(),
      satteriContainerDirectives(),
      satteriLeafDirectives(),
      satteriReadingTime(),
    ],
  })
  const processor = await factory.createRenderer({
    syntaxHighlight: false,
  })

  const samples = [
    // Pure CJK (~5 min)
    `# 标题\n\n${'中文阅读时间测试内容。'.repeat(225)}\n\n- [参考链接](https://example.com/long/url/that/should/not/count)`,
    // Pure Latin (~4 min)
    `## Overview\n\n${Array.from({ length: 900 }).fill('reading').join(' ')}\n\n\`\`\`ts\nconst x = 1\n\`\`\``,
    // Mixed CJK + Latin (~4 min)
    `# 混合文档\n\n${'字'.repeat(900)}\n\n${Array.from({ length: 450 }).fill('word').join(' ')}\n\n> 引用段落`,
    // Short note (1 min floor)
    'Short note with **bold** and `inlineCode`.',
  ]

  for (const sample of samples) {
    const rendered = await processor.render(sample, { frontmatter: {} })
    const remarkMinutes = rendered.metadata.frontmatter.minutes
    const fastMinutes = estimateReadingTimeFromMarkdown(sample)
    assert.equal(fastMinutes, remarkMinutes)
  }
})

test('content.ts and dynamic-collections.ts never import or invoke render()', async () => {
  for (const relPath of ['src/utils/content.ts', 'src/utils/dynamic-collections.ts']) {
    const source = readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
    assert.doesNotMatch(
      source,
      /\bimport\s*\{[^}]*\brender\b[^}]*\}\s*from\s*['"]astro:content['"]/,
      `${relPath} must not import render from astro:content`,
    )
    assert.doesNotMatch(
      source,
      /\brender\s*\(/,
      `${relPath} must not call render()`,
    )
  }

  const cjkBody = '测'.repeat(2250) // 5 min
  const latinBody = Array.from({ length: 900 }).fill('word').join(' ') // 4 min
  const { contentMod, dynamicMod, harness } = await loadModules({
    posts: [makeEntry('posts', 'p1.zh', cjkBody, 'zh')],
    notes: [makeEntry('notes', 'n1.zh', latinBody, 'zh')],
    journals: [makeEntry('journals', 'j1.zh', undefined, 'zh')],
    books: [makeEntry('books', 'b1.zh', cjkBody, 'zh')],
  })

  const [posts, notes, journals, books] = await Promise.all([
    contentMod.getPosts('zh'),
    contentMod.getNotes('zh'),
    contentMod.getJournals('zh'),
    dynamicMod.getDynamicEntries('books', 'zh'),
  ])

  assert.deepEqual(harness.renderCalls, [])
  assert.equal(posts[0].remarkPluginFrontmatter.minutes, 5)
  assert.equal(notes[0].remarkPluginFrontmatter.minutes, 4)
  assert.equal(journals[0].remarkPluginFrontmatter.minutes, 1)
  assert.equal(books[0].remarkPluginFrontmatter.minutes, 5)
})

test('dynamic-collections.ts caches computed minutes per collection, entry ID, and language', async () => {
  const shortBody = 'Short intro.' // 1 min
  const longBody = '字'.repeat(2250) // 5 min

  const { dynamicMod } = await loadModules({
    books: [makeEntry('books', 'shared-id.zh', longBody, 'zh')],
    projects: [makeEntry('projects', 'shared-id.zh', shortBody, 'zh')],
  })

  const origParse = MarkdownIt.prototype.parse
  let parseCalls = 0
  MarkdownIt.prototype.parse = function (this: MarkdownIt, ...args: Parameters<MarkdownIt['parse']>) {
    parseCalls += 1
    return origParse.apply(this, args)
  }

  try {
    const firstBooks = await dynamicMod.getDynamicEntries('books', 'zh')
    const secondBooks = await dynamicMod.getDynamicEntries('books', 'zh')
    const firstProjects = await dynamicMod.getDynamicEntries('projects', 'zh')
    const secondProjects = await dynamicMod.getDynamicEntries('projects', 'zh')

    assert.equal(firstBooks[0].remarkPluginFrontmatter.minutes, 5)
    assert.equal(secondBooks[0].remarkPluginFrontmatter.minutes, 5)
    assert.strictEqual(
      firstBooks[0].remarkPluginFrontmatter,
      secondBooks[0].remarkPluginFrontmatter,
      'repeated getDynamicEntries calls should reuse cached metadata object',
    )

    assert.equal(firstProjects[0].remarkPluginFrontmatter.minutes, 1)
    assert.strictEqual(
      firstProjects[0].remarkPluginFrontmatter,
      secondProjects[0].remarkPluginFrontmatter,
      'different collections with the same entry ID must have isolated caches',
    )

    // Exactly 2 parses total: one for books:shared-id.zh and one for projects:shared-id.zh
    assert.equal(parseCalls, 2)
  }
  finally {
    MarkdownIt.prototype.parse = origParse
  }
})
