import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { Feed } from 'feed'
import { getEntryDescription } from '../src/utils/description.ts'
import {
  escapeFeedHtmlText,
  normalizeAtomEntryTitles,
  sanitizeFeedPlainTitle,
} from '../src/utils/feed-markdown.ts'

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

test('sanitizeFeedPlainTitle strips raw HTML tags without entity-encoding quotes or ampersands', () => {
  assert.equal(sanitizeFeedPlainTitle('HTML & CSS'), 'HTML & CSS')
  assert.equal(
    sanitizeFeedPlainTitle('Cracking the Hidden Link Between AWS Inspector and ECR: Solving Terraform\'s Mysterious Cycle'),
    'Cracking the Hidden Link Between AWS Inspector and ECR: Solving Terraform\'s Mysterious Cycle',
  )
  assert.equal(sanitizeFeedPlainTitle('Q&A & "Quotes"'), 'Q&A & "Quotes"')
  assert.equal(
    sanitizeFeedPlainTitle('Title <span data-title-probe="1">marker</span> & \'quotes\''),
    'Title marker & \'quotes\'',
  )
  assert.equal(
    sanitizeFeedPlainTitle('Hello <scr<script>ipt>world'),
    'Hello world',
  )
  assert.equal(
    sanitizeFeedPlainTitle('Check 1 < 2 && 3 > 2'),
    'Check 1 < 2 && 3 > 2',
  )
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

test('atom1() and rss2() sanitize titles without entity corruption in RSS CDATA / XSLT while escaping HTML descriptions', () => {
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
    title: sanitizeFeedPlainTitle(post1Title),
    id: 'https://example.com/posts/probe-1',
    link: 'https://example.com/posts/probe-1',
    description: escapeFeedHtmlText(post1Description),
    content: '<p>Body text</p>',
    date: new Date('2026-01-01T00:00:00Z'),
  })

  // Case 2: real-world ampersands, apostrophes, and quotes in titles (e.g. Blog-src titles) + entity-encoded body HTML
  const post2Description = getEntryDescription(
    {
      data: { lang: 'en' },
      body: '&lt;span data-body-probe="1"&gt;marker&lt;/span&gt;',
    },
    'feed',
  )

  feed.addItem({
    title: sanitizeFeedPlainTitle('HTML & CSS: Solving Terraform\'s "Mysterious" Cycle'),
    id: 'https://example.com/posts/probe-2',
    link: 'https://example.com/posts/probe-2',
    description: escapeFeedHtmlText(post2Description),
    content: '<p>Safe body</p>',
    date: new Date('2026-01-02T00:00:00Z'),
  })

  // Case 3: non-tag math comparisons in title
  feed.addItem({
    title: sanitizeFeedPlainTitle('Check 1 < 2 && 3 > 2'),
    id: 'https://example.com/posts/probe-3',
    link: 'https://example.com/posts/probe-3',
    description: escapeFeedHtmlText('Q&A & "Quotes"'),
    content: '<p>Safe body</p>',
    date: new Date('2026-01-03T00:00:00Z'),
  })

  const atomXml = normalizeAtomEntryTitles(feed.atom1())
  const rssXml = feed.rss2()

  for (const [format, xml] of [['atom1', atomXml], ['rss2', rssXml]] as const) {
    assert.ok(!xml.includes('<span data-title-probe="1">'), `${format} must not emit raw title probe HTML`)
    assert.ok(!xml.includes('<span data-feed-probe="1">'), `${format} must not emit raw description probe HTML`)
    assert.ok(!xml.includes('<span data-body-probe="1">'), `${format} must not emit raw body probe HTML`)
    assert.ok(xml.includes('&lt;span data-feed-probe=&quot;1&quot;&gt;marker&lt;/span&gt;'), `${format} must HTML-escape description probe`)
    assert.ok(!xml.includes('&amp;amp;'), `${format} must not double-escape ampersands`)
  }

  // Feed-level title and description are XML-escaped by feed/xml-js without double-escaping
  assert.ok(atomXml.includes('<title>Site Q&amp;A &lt;b&gt;Bold&lt;/b&gt; ]]&gt;</title>'))
  assert.ok(atomXml.includes('<subtitle>Subtitle &lt;i&gt;Italic&lt;/i&gt; &amp; "quotes" ]]&gt;</subtitle>'))
  assert.ok(rssXml.includes('<title>Site Q&amp;A &lt;b&gt;Bold&lt;/b&gt; ]]&gt;</title>'))
  assert.ok(rssXml.includes('<description>Subtitle &lt;i&gt;Italic&lt;/i&gt; &amp; "quotes" ]]&gt;</description>'))

  // RSS plain-text CDATA titles keep literal &, ', and " (never literal &amp; / &#39; / &quot;)
  // and split ]]> safely across CDATA boundaries.
  assert.ok(rssXml.includes('<title><![CDATA[HTML & CSS: Solving Terraform\'s "Mysterious" Cycle]]></title>'))
  assert.ok(rssXml.includes('<title><![CDATA[Title marker ]]]]><![CDATA[>]]></title>'))
  assert.ok(rssXml.includes('<title><![CDATA[Check 1 < 2 && 3 > 2]]></title>'))
  assert.ok(!rssXml.includes('<title><![CDATA[HTML &amp; CSS'))
  assert.ok(!rssXml.includes('Terraform&#39;s'))

  // Atom entry titles are RFC 4287 plain-text XML text nodes (no type="html", no CDATA),
  // so Atom readers and atom-style.xsl decode &, ', ", <, > cleanly without XSS or literal entities.
  assert.ok(!atomXml.includes('<title type="html">'), 'Atom entry titles must use plain-text XML nodes instead of type="html"')
  assert.ok(atomXml.includes('<title>HTML &amp; CSS: Solving Terraform\'s "Mysterious" Cycle</title>'))
  assert.ok(atomXml.includes('<title>Title marker ]]&gt;</title>'))
  assert.ok(atomXml.includes('<title>Check 1 &lt; 2 &amp;&amp; 3 &gt; 2</title>'))

  // HTML-interpreted descriptions remain escaped once inside CDATA
  assert.ok(atomXml.includes('<summary type="html"><![CDATA[Q&amp;A &amp; &quot;Quotes&quot;]]></summary>'))
  assert.ok(rssXml.includes('<description><![CDATA[Q&amp;A &amp; &quot;Quotes&quot;]]></description>'))
})

test('src/utils/feed.ts sanitizes item titles, escapes descriptions, and normalizes Atom entry titles', () => {
  const feedSource = readFileSync(path.resolve(process.cwd(), 'src/utils/feed.ts'), 'utf8')
  assert.match(feedSource, /title:\s*sanitizeFeedPlainTitle\(post\.data\.title\)/)
  assert.match(feedSource, /description:\s*escapeFeedHtmlText\(getPostDescription\(post,\s*'feed'\)\)/)
  assert.match(feedSource, /normalizeAtomEntryTitles\(feed\.atom1\(\)\)/)
})
