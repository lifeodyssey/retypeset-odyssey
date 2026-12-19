import type { CollectionEntry } from 'astro:content'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import MarkdownIt from 'markdown-it'
import {
  getEntryDescription,
  getJournalDescription,
  getNoteDescription,
  getPostDescription,
} from '../src/utils/description.ts'

type PostEntry = CollectionEntry<'posts'>
type NoteEntry = CollectionEntry<'notes'>
type JournalEntry = CollectionEntry<'journals'>

function makeEntry<T extends PostEntry | NoteEntry | JournalEntry>(
  body: string | undefined,
  data: { description?: string, lang?: string } = {},
): T {
  return { data, body } as unknown as T
}

test('getEntryDescription strips bare URLs from Binary-search.en.md excerpt across meta, og, and feed scenes', () => {
  const body = [
    'Binary search, examples, templates, notes https://www.youtube.com/watch?v=v57lNF2mb_s',
    '',
    '<!-- more -->',
    '',
    '# Binary Search',
    '',
    'The original form of this problem is: given an array, find whether a number exists.',
  ].join('\n')

  for (const scene of ['meta', 'og', 'feed', 'list'] as const) {
    const excerpt = getEntryDescription({ data: { lang: 'en' }, body }, scene)
    assert.equal(excerpt, 'Binary search, examples, templates, notes')
    assert.doesNotMatch(excerpt, /https?:\/\//i)
  }
})

test('getEntryDescription strips angle-bracket autolinks, parenthesized URLs, and reference definitions', () => {
  const body = [
    'See <https://example.com/guide> and (https://example.com/ref) for details.',
    '',
    '[docs]: https://example.com/docs',
  ].join('\n')

  for (const scene of ['meta', 'og', 'feed'] as const) {
    const excerpt = getEntryDescription({ data: { lang: 'en' }, body }, scene)
    assert.equal(excerpt, 'See and for details.')
    assert.doesNotMatch(excerpt, /https?:\/\//i)
    assert.doesNotMatch(excerpt, /[<>()]/)
  }
})

test('getEntryDescription keeps inline markdown link labels while stripping URLs and images', () => {
  const body = [
    'Read the [Prompt Caching guide](https://developers.openai.com/api/docs/guides/prompt-caching) and [https://raw-label.example.com](https://raw-label.example.com).',
    '',
    '![Architecture diagram](https://img.zhenjia.dev/diagram.png)',
  ].join('\n')

  const excerpt = getEntryDescription({ data: { lang: 'en' }, body }, 'meta')
  assert.ok(excerpt.includes('Prompt Caching guide'))
  assert.doesNotMatch(excerpt, /https?:\/\//i)
  assert.doesNotMatch(excerpt, /!\[|\]\(/)
})

test('getEntryDescription handles CJK punctuation adjacent to bare URLs cleanly', () => {
  const body = [
    '二分查找，例题，模板，笔记https://www.youtube.com/watch?v=v57lNF2mb_s',
    '',
    '代码地址见https://github.com/lifeodyssey/AMF。',
    '',
    '讲座地址：https://www.bilibili.com/video/av94346515',
  ].join('\n')

  const excerpt = getEntryDescription({ data: { lang: 'zh' }, body }, 'meta')
  assert.doesNotMatch(excerpt, /https?:\/\//i)
  assert.ok(excerpt.includes('二分查找，例题，模板，笔记'))
  assert.ok(excerpt.includes('代码地址见。'))
  assert.ok(!excerpt.endsWith('：'))
})

test('getEntryDescription falls back to post-more content when pre-more only contains a bare URL or image without cache collisions', () => {
  const bodyA = [
    'https://www.youtube.com/watch?v=AqGagBmFXgw',
    '',
    '![screenshot](https://img.zhenjia.dev/20250101.png)',
    '',
    '<!-- more -->',
    '',
    'Recursion breaks a problem into smaller subproblems with a base case.',
  ].join('\n')

  const bodyB = [
    'https://www.youtube.com/watch?v=AqGagBmFXgw',
    '',
    '![screenshot](https://img.zhenjia.dev/20250101.png)',
    '',
    '<!-- more -->',
    '',
    'Dynamic programming caches overlapping subproblem results.',
  ].join('\n')

  const excerptA = getEntryDescription({ data: { lang: 'en' }, body: bodyA }, 'meta')
  const excerptB = getEntryDescription({ data: { lang: 'en' }, body: bodyB }, 'meta')
  assert.equal(excerptA, 'Recursion breaks a problem into smaller subproblems with a base case.')
  assert.equal(excerptB, 'Dynamic programming caches overlapping subproblem results.')
  assert.doesNotMatch(excerptA, /https?:\/\//i)
  assert.doesNotMatch(excerptB, /https?:\/\//i)
})

test('getEntryDescription respects explicit frontmatter description and only truncates og scene', () => {
  const longDesc = 'A'.repeat(200)
  const metaExcerpt = getEntryDescription({ data: { lang: 'en', description: longDesc }, body: 'ignored' }, 'meta')
  const ogExcerpt = getEntryDescription({ data: { lang: 'en', description: longDesc }, body: 'ignored' }, 'og')

  assert.equal(metaExcerpt, longDesc)
  assert.ok(ogExcerpt.length < longDesc.length)
  assert.ok(ogExcerpt.endsWith('...'))
})

test('listing components never inject excerpts with set:html', () => {
  const listComponents = [
    'src/components/PostList.astro',
    'src/components/NoteList.astro',
    'src/components/JournalList.astro',
  ]

  for (const relPath of listComponents) {
    const source = readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
    assert.doesNotMatch(
      source,
      /\bset:html\b/,
      `${relPath} must not use set:html for list excerpts`,
    )
  }
})

test('excerpt generation runs zero new RegExp allocations', () => {
  const entry = makeEntry<PostEntry>(
    'First item &lt;tag&gt; &amp; &quot;quoted&quot; &apos;single&apos; &nbsp; https://example.com/a end.\n\n<!-- more -->\n\nRest of body.',
    { lang: 'en' },
  )
  const descEntry = makeEntry<PostEntry>('', {
    lang: 'en',
    description: 'Explicit &lt;b&gt;desc&lt;/b&gt; &amp; &quot;quotes&quot; &apos;a&apos; &nbsp; end.',
  })

  const OrigRegExp = globalThis.RegExp
  let regexAllocations = 0
  globalThis.RegExp = new Proxy(OrigRegExp, {
    construct(target, args, newTarget) {
      regexAllocations++
      return Reflect.construct(target, args, newTarget)
    },
  })

  try {
    getPostDescription(entry, 'og')
    getPostDescription(entry, 'meta')
    getPostDescription(entry, 'feed')
    getPostDescription(entry, 'list')
    getPostDescription(descEntry, 'og')
    getPostDescription(descEntry, 'meta')
  }
  finally {
    globalThis.RegExp = OrigRegExp
  }

  assert.equal(regexAllocations, 0, 'cleanTextContent and excerpt helpers must not allocate RegExp objects at call time')
})

test('getPostDescription invokes markdownParser.render only once across og, meta, feed, and repeated meta', () => {
  const post = makeEntry<PostEntry>(
    'A fresh unique post about memoizing Astro excerpts so repeated route templates do not re-parse Markdown. It has enough prose to exceed seventy characters and test truncation across multiple scenes cleanly.\n\n<!-- more -->\n\nDetailed body content below the fold.',
    { lang: 'en' },
  )

  const origRender = MarkdownIt.prototype.render
  let renderCalls = 0
  MarkdownIt.prototype.render = function (this: MarkdownIt, ...args: Parameters<MarkdownIt['render']>) {
    renderCalls++
    return origRender.apply(this, args)
  }

  try {
    const og = getPostDescription(post, 'og')
    const meta1 = getPostDescription(post, 'meta')
    const feed = getPostDescription(post, 'feed')
    const meta2 = getPostDescription(post, 'meta')
    // Also verify cloned entry objects with identical content hit the content cache
    const clonedPost = makeEntry<PostEntry>(post.body, { ...post.data })
    const metaFromClone = getPostDescription(clonedPost, 'meta')
    const listFromClone = getPostDescription(clonedPost, 'list')

    assert.equal(renderCalls, 1, 'markdownParser.render should run only once across og, meta, feed, repeated meta, and non-leadin list')
    assert.equal(meta1, meta2)
    assert.equal(meta1, metaFromClone)
    assert.equal(og, feed)
    assert.equal(listFromClone, meta1, 'list scene with <!-- more --> and no lead-in must return normalized plain-text excerpt matching meta')
    assert.ok(!listFromClone.includes('<p>'), 'list scene with <!-- more --> must not return raw HTML')
  }
  finally {
    MarkdownIt.prototype.render = origRender
  }
})

test('entries with temporal lead-ins render at most once for plain-text scenes and once for list', () => {
  const post = makeEntry<PostEntry>(
    '本文写于 2024 年夏天。\n\n真正的文章核心观点从这里开始，讨论静态站点构建时的性能优化策略。\n\n<!-- more -->\n\n正文其余部分。',
    { lang: 'zh' },
  )

  const origRender = MarkdownIt.prototype.render
  let renderCalls = 0
  MarkdownIt.prototype.render = function (this: MarkdownIt, ...args: Parameters<MarkdownIt['render']>) {
    renderCalls++
    return origRender.apply(this, args)
  }

  try {
    const og = getPostDescription(post, 'og')
    const meta = getPostDescription(post, 'meta')
    const feed = getPostDescription(post, 'feed')
    const metaRepeat = getPostDescription(post, 'meta')
    assert.equal(renderCalls, 1, 'og, meta, feed, and repeated meta must share one plain-text render')
    assert.equal(og, '真正的文章核心观点从这里开始，讨论静态站点构建时的性能优化策略。')
    assert.equal(meta, og)
    assert.equal(feed, og)
    assert.equal(metaRepeat, meta)

    const list1 = getPostDescription(post, 'list')
    const list2 = getPostDescription(post, 'list')
    assert.equal(renderCalls, 2, 'list scene with temporal lead-in should render once and memoize')
    assert.equal(list1, list2)
    assert.ok(list1.includes('本文写于 2024 年夏天。'), 'list scene must preserve leading disclaimer')
    assert.ok(!list1.includes('<p>'), 'list scene with <!-- more --> must return normalized plain text')
  }
  finally {
    MarkdownIt.prototype.render = origRender
  }
})

test('regression: posts, notes, and journals preserve exact formatting, entities, lead-ins, and frontmatter descriptions', () => {
  const listNote = makeEntry<NoteEntry>(
    '- Alpha &amp; Beta\n- Gamma &lt;Delta&gt;\n- &quot;Epsilon&quot; &apos;Zeta&apos;&nbsp;Eta\n\n<!-- more -->\n\nHidden body',
    { lang: 'en' },
  )
  assert.equal(
    getNoteDescription(listNote, 'meta'),
    'Alpha & Beta · Gamma <Delta> · "Epsilon"\'Zeta\' Eta',
  )
  assert.equal(
    getNoteDescription(listNote, 'list'),
    'Alpha & Beta · Gamma <Delta> · "Epsilon"\'Zeta\' Eta',
  )

  const longJournal = makeEntry<JournalEntry>(
    '# Heading to strip\n\n```ts\nconst ignored = 1\n```\n\n::directive\n> [!NOTE]\n\nFirst sentence ends cleanly here. Second sentence is deliberately quite long so that the seventy-character or one-hundred-forty-character OG scene budget overflows and backs up to the sentence boundary nicely without cutting mid-word.',
    { lang: 'en' },
  )
  const ogExcerpt = getJournalDescription(longJournal, 'og')
  const metaExcerpt = getJournalDescription(longJournal, 'meta')
  const listExcerpt = getJournalDescription(longJournal, 'list')
  assert.ok(ogExcerpt.endsWith('...'))
  assert.ok(ogExcerpt.length <= 143)
  assert.equal(listExcerpt, metaExcerpt, 'without <!-- more --> and without lead-ins, list and meta share the same 240-char limit')
  assert.ok(!metaExcerpt.includes('Heading to strip'))
  assert.ok(!metaExcerpt.includes('const ignored'))

  const leadinOnlyPost = makeEntry<PostEntry>(
    '> This article was written in 2021.\n\n<!-- more -->\n\nActual thesis paragraph after the fold.',
    { lang: 'en' },
  )
  assert.equal(getPostDescription(leadinOnlyPost, 'meta'), 'Actual thesis paragraph after the fold.')
  assert.ok(getPostDescription(leadinOnlyPost, 'list').includes('This article was written in 2021.'))

  const longDesc = 'A'.repeat(160)
  const explicitDescPost = makeEntry<PostEntry>('Ignored body content', {
    lang: 'en',
    description: longDesc,
  })
  assert.equal(getPostDescription(explicitDescPost, 'meta'), longDesc)
  assert.equal(getPostDescription(explicitDescPost, 'feed'), longDesc)
  assert.equal(getPostDescription(explicitDescPost, 'list'), longDesc)
  assert.equal(getPostDescription(explicitDescPost, 'og'), `${'A'.repeat(140)}...`)

  const emptyPost = makeEntry<PostEntry>(undefined, { lang: 'zh' })
  assert.equal(getPostDescription(emptyPost, 'og'), '')
  assert.equal(getPostDescription(emptyPost, 'meta'), '')
  assert.equal(getPostDescription(emptyPost, 'list'), '')
})

test('dev-reload: modifying entry.body, entry.data.description, or entry.data.lang invalidates cache', () => {
  const post = makeEntry<PostEntry>('Initial body paragraph.\n\n<!-- more -->\n\nTail.', {
    lang: 'en',
  })

  assert.equal(getPostDescription(post, 'meta'), 'Initial body paragraph.')
  assert.equal(getPostDescription(post, 'list'), 'Initial body paragraph.')

  post.body = 'Updated body paragraph.\n\n<!-- more -->\n\nTail.'
  assert.equal(getPostDescription(post, 'meta'), 'Updated body paragraph.')
  assert.equal(getPostDescription(post, 'list'), 'Updated body paragraph.')

  post.body = 'Plain text without more marker.'
  assert.equal(getPostDescription(post, 'list'), 'Plain text without more marker.')

  post.data.description = 'Frontmatter summary v1'
  assert.equal(getPostDescription(post, 'meta'), 'Frontmatter summary v1')
  assert.equal(getPostDescription(post, 'og'), 'Frontmatter summary v1')

  post.data.description = 'Frontmatter summary v2'
  assert.equal(getPostDescription(post, 'meta'), 'Frontmatter summary v2')
  assert.equal(getPostDescription(post, 'og'), 'Frontmatter summary v2')

  post.data.description = ''
  post.body = 'word '.repeat(30).trim()
  post.data.lang = 'zh'
  const zhOg = getPostDescription(post, 'og')
  post.data.lang = 'en'
  const enOg = getPostDescription(post, 'og')
  assert.ok(zhOg.length < enOg.length, 'changing entry.data.lang from zh to en must recompute with non-CJK length limit')
})
