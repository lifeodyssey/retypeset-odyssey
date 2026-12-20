import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { getEntryDescription } from '../src/utils/description.ts'

test('frontmatter description is returned as plain text across all scenes without double-escaping', () => {
  const entry = {
    data: {
      description: 'Summary <span data-canary="desc-html">marker</span> & Array<T>',
      lang: 'en',
    },
    body: 'Body text that should not be used when description is set.',
  }

  assert.equal(getEntryDescription(entry, 'list'), entry.data.description)
  assert.equal(getEntryDescription(entry, 'meta'), entry.data.description)
  assert.equal(getEntryDescription(entry, 'feed'), entry.data.description)
  assert.equal(
    getEntryDescription(entry, 'og'),
    'Summary marker & Array',
  )
})

test('pre-<!-- more --> excerpts normalize to plain text without raw HTML wrappers', () => {
  const entry = {
    data: {
      lang: 'en',
    },
    body: [
      'Intro with **bold** and <span data-canary="more-html">marker</span>.',
      '',
      '> Quoted insight',
      '',
      '- First item',
      '- Second item',
      '',
      '<!-- more -->',
      '',
      'Rest of the article should not appear in the list excerpt.',
    ].join('\n'),
  }

  const listDesc = getEntryDescription(entry, 'list')
  assert.doesNotMatch(listDesc, /<blockquote>|<ul>|<li>|<strong>|<p>/i)
  assert.match(listDesc, /Intro with bold/)
  assert.match(listDesc, /Quoted insight/)
  assert.match(listDesc, /First item · Second item/)
  assert.match(listDesc, /<span data-canary="more-html">marker<\/span>/)
  assert.doesNotMatch(listDesc, /Rest of the article/)

  // Non-list scenes also return plain text without HTML tags
  const metaDesc = getEntryDescription(entry, 'meta')
  assert.doesNotMatch(metaDesc, /<blockquote>|<ul>|<strong>/)
  assert.match(metaDesc, /Quoted insight/)
})

test('plain fallback excerpts without <!-- more --> return plain text preserving angle brackets', () => {
  const entry = {
    data: {
      lang: 'en',
    },
    body: 'Body text <span data-canary="body-html">marker</span> and `Array<T>` without a more marker.',
  }

  for (const scene of ['list', 'meta', 'og', 'feed'] as const) {
    const desc = getEntryDescription(entry, scene)
    assert.doesNotMatch(desc, /^<p>.*<\/p>$/)
    assert.match(desc, /<span data-canary="body-html">marker<\/span>/)
    assert.match(desc, /Array<T>/)
  }
})

test('empty description and empty body return empty string safely', () => {
  const entry = {
    data: { lang: 'en' },
    body: '',
  }

  assert.equal(getEntryDescription(entry, 'list'), '')
  assert.equal(getEntryDescription(entry, 'meta'), '')
  assert.equal(getEntryDescription(entry, 'og'), '')
  assert.equal(getEntryDescription(entry, 'feed'), '')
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
