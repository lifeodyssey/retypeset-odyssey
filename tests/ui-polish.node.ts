import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimateReadingTime } from '../src/plugins/remark-reading-time.mjs'
import { getEntryDescription } from '../src/utils/description.ts'

test('estimateReadingTime handles empty and short text with a 1 min floor', () => {
  assert.equal(estimateReadingTime(''), 1)
  assert.equal(estimateReadingTime('   \n\t '), 1)
  assert.equal(estimateReadingTime('Hello world'), 1)
  assert.equal(estimateReadingTime('简短的中文句子。'), 1)
})

test('estimateReadingTime uses ~450 CJK chars/min without inflating long Chinese posts', () => {
  // 2,250 CJK chars -> 5 min
  const chinese2250 = '测'.repeat(2250)
  assert.equal(estimateReadingTime(chinese2250), 5)

  // 9,000 CJK chars -> 20 min (rather than inflated ~45-100+ min)
  const chinese9000 = '字'.repeat(9000)
  assert.equal(estimateReadingTime(chinese9000), 20)
})

test('estimateReadingTime uses ~225 Latin words/min for English posts', () => {
  const english900 = Array.from({ length: 900 }).fill('word').join(' ')
  assert.equal(estimateReadingTime(english900), 4)
})

test('estimateReadingTime combines CJK characters and Latin words accurately', () => {
  // 900 CJK chars (2 min) + 450 English words (2 min) = 4 min
  const mixed = `${'中'.repeat(900)} ${Array.from({ length: 450 }).fill('token').join(' ')}`
  assert.equal(estimateReadingTime(mixed), 4)
})

test('getEntryDescription normalizes list excerpts with <!-- more --> to plain text', () => {
  const body = [
    '这是一段用于测试首页摘要规范化的导语。',
    '',
    '- 列表项一：前缀缓存',
    '- 列表项二：分层显存管理',
    '',
    '```ts',
    'const ignored = true',
    '```',
    '',
    '<!-- more -->',
    '',
    '正文后续内容不应出现在摘要中。',
  ].join('\n')

  const excerpt = getEntryDescription({ data: { lang: 'zh' }, body }, 'list')
  assert.ok(!excerpt.includes('<ul>'), 'list excerpt must not contain raw HTML <ul> tags')
  assert.ok(!excerpt.includes('<li>'), 'list excerpt must not contain raw HTML <li> tags')
  assert.ok(!excerpt.includes('const ignored'), 'list excerpt must strip fenced code blocks')
  assert.ok(excerpt.includes('前缀缓存'), 'list excerpt should retain pre-more text')
  assert.ok(!excerpt.includes('正文后续内容'), 'list excerpt must stop before <!-- more -->')
})
