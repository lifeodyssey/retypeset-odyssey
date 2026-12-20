import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { getEntryDescription } from '../src/utils/description.ts'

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

test('getEntryDescription falls back to post-more content when pre-more only contains a bare URL or image', () => {
  const body = [
    'https://www.youtube.com/watch?v=AqGagBmFXgw',
    '',
    '![screenshot](https://img.zhenjia.dev/20250101.png)',
    '',
    '<!-- more -->',
    '',
    'Recursion breaks a problem into smaller subproblems with a base case.',
  ].join('\n')

  const excerpt = getEntryDescription({ data: { lang: 'en' }, body }, 'meta')
  assert.equal(excerpt, 'Recursion breaks a problem into smaller subproblems with a base case.')
  assert.doesNotMatch(excerpt, /https?:\/\//i)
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
