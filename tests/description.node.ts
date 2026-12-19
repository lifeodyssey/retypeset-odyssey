import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getEntryDescription, getEntryListDescription } from '../src/utils/description.ts'

test('frontmatter description is treated as plain text for list views and escaped in getEntryDescription', () => {
  const entry = {
    data: {
      description: 'Summary <span data-canary="desc-html">marker</span> & Array<T>',
      lang: 'en',
    },
    body: 'Body text that should not be used when description is set.',
  }

  const listDesc = getEntryListDescription(entry)
  assert.deepEqual(listDesc, {
    content: 'Summary <span data-canary="desc-html">marker</span> & Array<T>',
    isHtml: false,
  })

  const listHtml = getEntryDescription(entry, 'list')
  assert.equal(
    listHtml,
    '<p>Summary &lt;span data-canary=&quot;desc-html&quot;&gt;marker&lt;/span&gt; &amp; Array&lt;T&gt;</p>',
  )
  assert.doesNotMatch(listHtml, /<span\b/i)

  // meta and feed scenes keep unescaped plain text (no double-escaping)
  assert.equal(getEntryDescription(entry, 'meta'), entry.data.description)
  assert.equal(getEntryDescription(entry, 'feed'), entry.data.description)
})

test('pre-<!-- more --> excerpts preserve structured Markdown HTML while escaping raw HTML tags', () => {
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

  const listDesc = getEntryListDescription(entry)
  assert.equal(listDesc.isHtml, true)
  assert.match(listDesc.content, /<strong>bold<\/strong>/)
  assert.match(listDesc.content, /<blockquote>/)
  assert.match(listDesc.content, /<ul>/)
  assert.match(listDesc.content, /&lt;span data-canary=&quot;more-html&quot;&gt;marker&lt;\/span&gt;/)
  assert.doesNotMatch(listDesc.content, /<span\b/i)
  assert.doesNotMatch(listDesc.content, /Rest of the article/)

  // getEntryDescription(..., 'list') returns the same safe Markdown HTML
  assert.equal(getEntryDescription(entry, 'list'), listDesc.content)

  // Non-list scenes return plain text without HTML tags
  const metaDesc = getEntryDescription(entry, 'meta')
  assert.doesNotMatch(metaDesc, /<blockquote>|<ul>|<strong>/)
  assert.match(metaDesc, /Quoted insight/)
})

test('plain fallback excerpts without <!-- more --> are never treated as raw HTML', () => {
  const entry = {
    data: {
      lang: 'en',
    },
    body: 'Body text <span data-canary="body-html">marker</span> and `Array<T>` without a more marker.',
  }

  const listDesc = getEntryListDescription(entry)
  assert.equal(listDesc.isHtml, false)
  assert.match(listDesc.content, /<span data-canary="body-html">marker<\/span>/)
  assert.match(listDesc.content, /Array<T>/)

  const listHtml = getEntryDescription(entry, 'list')
  assert.match(listHtml, /^<p>.*<\/p>$/)
  assert.match(listHtml, /&lt;span data-canary=&quot;body-html&quot;&gt;marker&lt;\/span&gt;/)
  assert.match(listHtml, /Array&lt;T&gt;/)
  assert.doesNotMatch(listHtml, /<span\b/i)

  // meta, og, and feed scenes return unescaped plain text
  const metaDesc = getEntryDescription(entry, 'meta')
  assert.match(metaDesc, /<span data-canary="body-html">marker<\/span>/)
  const ogDesc = getEntryDescription(entry, 'og')
  assert.match(ogDesc, /<span data-canary="body-html">marker<\/span>/)
  const feedDesc = getEntryDescription(entry, 'feed')
  assert.match(feedDesc, /<span data-canary="body-html">marker<\/span>/)
})

test('empty description and empty body return empty string safely', () => {
  const entry = {
    data: { lang: 'en' },
    body: '',
  }

  assert.deepEqual(getEntryListDescription(entry), { content: '', isHtml: false })
  assert.equal(getEntryDescription(entry, 'list'), '')
  assert.equal(getEntryDescription(entry, 'meta'), '')
})
