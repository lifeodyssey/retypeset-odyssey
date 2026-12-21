import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { Feed } from 'feed'
import { getEntryDescription } from '../src/utils/description.ts'
import { escapeFeedHtmlText } from '../src/utils/feed-markdown.ts'

test('escapeFeedHtmlText escapes HTML metacharacters and neutralizes CDATA breakout sequences', () => {
  assert.equal(
    escapeFeedHtmlText('Title <span data-title-probe="1">marker</span> & \'quotes\' ]]> end'),
    'Title &lt;span data-title-probe=&quot;1&quot;&gt;marker&lt;/span&gt; &amp; &#39;quotes&#39; ]]&gt; end',
  )
  assert.equal(escapeFeedHtmlText('Q&A'), 'Q&amp;A')
  assert.equal(escapeFeedHtmlText('Plain title without entities'), 'Plain title without entities')
  assert.equal(escapeFeedHtmlText(''), '')
  assert.ok(!escapeFeedHtmlText('a ]]> b').includes(']]>'))
})

test('getEntryDescription strips reconstructed HTML tags for feed scene while preserving non-feed scenes', () => {
  const probeBody = '&lt;span data-body-probe="1"&gt;marker&lt;/span&gt;'
  const feedExcerpt = getEntryDescription({ data: { lang: 'en' }, body: probeBody }, 'feed')
  const metaExcerpt = getEntryDescription({ data: { lang: 'en' }, body: probeBody }, 'meta')
  const listExcerpt = getEntryDescription({ data: { lang: 'en' }, body: probeBody }, 'list')
  const ogExcerpt = getEntryDescription({ data: { lang: 'en' }, body: probeBody }, 'og')

  assert.equal(feedExcerpt, 'marker')
  assert.ok(!feedExcerpt.includes('<span'))
  // Non-feed scenes keep existing plain-text behavior
  assert.equal(metaExcerpt, '<span data-body-probe="1">marker</span>')
  assert.equal(listExcerpt, '<span data-body-probe="1">marker</span>')
  assert.equal(ogExcerpt, '<span data-body-probe="1">marker</span>')

  // Nested/obfuscated entity-encoded tags are stripped iteratively
  const nestedBody = 'Hello &lt;scr&lt;script&gt;ipt&gt;world'
  const nestedFeed = getEntryDescription({ data: { lang: 'en' }, body: nestedBody }, 'feed')
  assert.equal(nestedFeed, 'Hello world')

  // Non-tag angle brackets (e.g. math comparisons) are preserved as plain text and escaped by escapeFeedHtmlText
  const mathBody = 'Check 1 &lt; 2 &amp;&amp; 3 &gt; 2 in feed.'
  const mathFeed = getEntryDescription({ data: { lang: 'en' }, body: mathBody }, 'feed')
  assert.equal(mathFeed, 'Check 1 < 2 && 3 > 2 in feed.')
  assert.equal(escapeFeedHtmlText(mathFeed), 'Check 1 &lt; 2 &amp;&amp; 3 &gt; 2 in feed.')
})

test('atom1() and rss2() escape item title, frontmatter description, and entity-encoded body excerpts', () => {
  const feed = new Feed({
    title: 'Site Q&A <b>Bold</b> ]]>',
    description: 'Subtitle <i>Italic</i> & "quotes" ]]>',
    id: 'https://example.com/',
    link: 'https://example.com/',
    updated: new Date('2026-01-01T00:00:00Z'),
    copyright: 'Copyright 2026',
  })

  // Case 1: frontmatter title and frontmatter description with raw HTML probes and CDATA terminator
  const post1Title = 'Title <span data-title-probe="1">marker</span> ]]>'
  const post1Description = getEntryDescription(
    {
      data: {
        lang: 'en',
        description: 'Feed test <span data-feed-probe="1">marker</span> ]]>',
      },
      body: 'Body text',
    },
    'feed',
  )

  feed.addItem({
    title: escapeFeedHtmlText(post1Title),
    id: 'https://example.com/posts/probe-1',
    link: 'https://example.com/posts/probe-1',
    description: escapeFeedHtmlText(post1Description),
    content: '<p>Body text</p>',
    date: new Date('2026-01-01T00:00:00Z'),
  })

  // Case 2: omitted description, entity-encoded HTML tag in body
  const post2Description = getEntryDescription(
    {
      data: { lang: 'en' },
      body: '&lt;span data-body-probe="1"&gt;marker&lt;/span&gt;',
    },
    'feed',
  )

  feed.addItem({
    title: escapeFeedHtmlText('Q&A & "Quotes"'),
    id: 'https://example.com/posts/probe-2',
    link: 'https://example.com/posts/probe-2',
    description: escapeFeedHtmlText(post2Description),
    content: '<p>Safe body</p>',
    date: new Date('2026-01-02T00:00:00Z'),
  })

  const atomXml = feed.atom1()
  const rssXml = feed.rss2()

  for (const [format, xml] of [['atom1', atomXml], ['rss2', rssXml]] as const) {
    assert.ok(!xml.includes('<span data-title-probe="1">'), `${format} must not emit raw title probe HTML`)
    assert.ok(!xml.includes('<span data-feed-probe="1">'), `${format} must not emit raw description probe HTML`)
    assert.ok(!xml.includes('<span data-body-probe="1">'), `${format} must not emit raw body probe HTML`)
    assert.ok(xml.includes('&lt;span data-title-probe=&quot;1&quot;&gt;marker&lt;/span&gt;'), `${format} must HTML-escape title probe`)
    assert.ok(xml.includes('&lt;span data-feed-probe=&quot;1&quot;&gt;marker&lt;/span&gt;'), `${format} must HTML-escape description probe`)
    assert.ok(xml.includes(']]&gt;'), `${format} must neutralize ]]> in escaped item fields`)
    assert.ok(!xml.includes('&amp;amp;'), `${format} must not double-escape ampersands`)
  }

  // Feed-level title and description are XML-escaped by feed/xml-js without double-escaping
  assert.ok(atomXml.includes('<title>Site Q&amp;A &lt;b&gt;Bold&lt;/b&gt; ]]&gt;</title>'))
  assert.ok(atomXml.includes('<subtitle>Subtitle &lt;i&gt;Italic&lt;/i&gt; &amp; "quotes" ]]&gt;</subtitle>'))
  assert.ok(rssXml.includes('<title>Site Q&amp;A &lt;b&gt;Bold&lt;/b&gt; ]]&gt;</title>'))
  assert.ok(rssXml.includes('<description>Subtitle &lt;i&gt;Italic&lt;/i&gt; &amp; "quotes" ]]&gt;</description>'))

  // Normal punctuation in item title is escaped once (not double-escaped)
  assert.ok(atomXml.includes('<title type="html"><![CDATA[Q&amp;A &amp; &quot;Quotes&quot;]]></title>'))
  assert.ok(rssXml.includes('<title><![CDATA[Q&amp;A &amp; &quot;Quotes&quot;]]></title>'))
})

test('src/utils/feed.ts escapes item title and description with escapeFeedHtmlText', () => {
  const feedSource = readFileSync(path.resolve(process.cwd(), 'src/utils/feed.ts'), 'utf8')
  assert.match(feedSource, /title:\s*escapeFeedHtmlText\(post\.data\.title\)/)
  assert.match(feedSource, /description:\s*escapeFeedHtmlText\(getPostDescription\(post,\s*'feed'\)\)/)
})
