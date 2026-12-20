import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  getLanguageLabel,
  publicSiteUrl,
  sanitizeLlmsMarkdown,
  selectLlmsPosts,
} from '../src/utils/llms-helpers.ts'

interface MockPost {
  slug: string
  data: {
    published: Date
    draft?: boolean
  }
}

function makePost(slug: string, published: string, draft = false): MockPost {
  return {
    slug,
    data: {
      published: new Date(published),
      draft,
    },
  }
}

test('selectLlmsPosts keeps featured order, deduplicates, and appends recent non-featured posts sorted by date', () => {
  const posts: MockPost[] = [
    makePost('old-post', '2024-01-01T00:00:00Z'),
    makePost('featured-b', '2025-02-01T00:00:00Z'),
    makePost('newest-post', '2026-10-16T00:00:00Z'),
    makePost('featured-a', '2025-05-01T00:00:00Z'),
    makePost('second-newest', '2026-09-01T00:00:00Z'),
    makePost('draft-post', '2026-12-01T00:00:00Z', true),
  ]

  const result = selectLlmsPosts(posts, {
    featuredSlugs: ['featured-a', 'missing-slug', 'featured-b', 'featured-a'],
    recentCount: 2,
    getSlug: p => p.slug,
  })

  assert.deepEqual(result.featured.map(p => p.slug), ['featured-a', 'featured-b'])
  assert.deepEqual(result.recent.map(p => p.slug), ['newest-post', 'second-newest'])
  assert.deepEqual(result.all.map(p => p.slug), ['featured-a', 'featured-b', 'newest-post', 'second-newest'])
})

test('selectLlmsPosts handles empty featured list and respects recentCount = 0', () => {
  const posts: MockPost[] = [
    makePost('a', '2025-01-01T00:00:00Z'),
    makePost('b', '2026-01-01T00:00:00Z'),
    makePost('c', '2024-01-01T00:00:00Z'),
  ]

  const recentOnly = selectLlmsPosts(posts, {
    featuredSlugs: [],
    recentCount: 2,
    getSlug: p => p.slug,
  })
  assert.deepEqual(recentOnly.featured, [])
  assert.deepEqual(recentOnly.recent.map(p => p.slug), ['b', 'a'])
  assert.deepEqual(recentOnly.all.map(p => p.slug), ['b', 'a'])

  const zeroRecent = selectLlmsPosts(posts, {
    featuredSlugs: ['c'],
    recentCount: 0,
    getSlug: p => p.slug,
  })
  assert.deepEqual(zeroRecent.featured.map(p => p.slug), ['c'])
  assert.deepEqual(zeroRecent.recent, [])
})

test('sanitizeLlmsMarkdown strips HTML comments outside code fences while preserving HTML inside fences', () => {
  const input = [
    'Intro paragraph.',
    '',
    '<!-- more -->',
    '',
    '<!--',
    'multi-line hidden note',
    '-->',
    '',
    'Inline code `<!-- keep inline -->` stays intact.',
    '',
    '```html',
    '<!-- keep code fence comment -->',
    '<div>hello</div>',
    '```',
  ].join('\n')

  const output = sanitizeLlmsMarkdown(input)
  assert.ok(!output.includes('<!-- more -->'))
  assert.ok(!output.includes('multi-line hidden note'))
  assert.ok(output.includes('`<!-- keep inline -->`'))
  assert.ok(output.includes('<!-- keep code fence comment -->'))
})

test('sanitizeLlmsMarkdown demotes inner headings without touching shell comments in code fences', () => {
  const withH2 = [
    '## Section One',
    '',
    '### Subsection',
    '',
    '```bash',
    '# shell comment stays untouched',
    '## double hash comment stays untouched',
    'echo "hi"',
    '```',
    '',
    '~~~python',
    '# tilde fence comment stays untouched',
    '~~~',
  ].join('\n')

  const outH2 = sanitizeLlmsMarkdown(withH2)
  assert.match(outH2, /^### Section One$/m)
  assert.match(outH2, /^#### Subsection$/m)
  assert.doesNotMatch(outH2, /^## Section One$/m)
  assert.ok(outH2.includes('# shell comment stays untouched'))
  assert.ok(outH2.includes('## double hash comment stays untouched'))
  assert.ok(outH2.includes('# tilde fence comment stays untouched'))

  // Posts containing H1 (#) headings must shift by +2 so no ## headings remain in body.
  const withH1 = [
    '# Top Body Heading',
    '',
    '## ',
    '',
    '## Second Level Heading',
    '',
    '##### Deep Heading',
  ].join('\n')

  const outH1 = sanitizeLlmsMarkdown(withH1)
  assert.match(outH1, /^### Top Body Heading$/m)
  assert.match(outH1, /^#### Second Level Heading$/m)
  assert.match(outH1, /^###### Deep Heading$/m)
  assert.doesNotMatch(outH1, /^#{1,2}(?:\s|$)/m)
})

test('sanitizeLlmsMarkdown removes footnote markers outside code and preserves definitions as clean notes', () => {
  const input = [
    'Here is a claim[^paper] and an orphan marker[^missing].',
    '',
    'Code mention `[^inline]` stays untouched.',
    '',
    '```md',
    '[^fenced]: kept inside fence',
    '```',
    '',
    '[^paper]: Author, *Paper Title*, 2026.',
    '  Continuation line with https://example.com/paper',
  ].join('\n')

  const output = sanitizeLlmsMarkdown(input)
  assert.ok(!output.includes('[^paper]'))
  assert.ok(!output.includes('[^missing]'))
  assert.ok(output.includes('Here is a claim and an orphan marker.'))
  assert.ok(output.includes('`[^inline]`'))
  assert.ok(output.includes('[^fenced]: kept inside fence'))
  assert.match(output, /^### Notes$/m)
  assert.ok(output.includes('- Author, *Paper Title*, 2026. Continuation line with https://example.com/paper'))
})

test('publicSiteUrl resolves paths against site origin and handles missing site', () => {
  assert.equal(publicSiteUrl('/en/posts/hello', 'https://zhenjia.dev'), 'https://zhenjia.dev/en/posts/hello')
  assert.equal(publicSiteUrl('/ja/llms.txt', new URL('https://zhenjia.dev/')), 'https://zhenjia.dev/ja/llms.txt')
  assert.equal(publicSiteUrl('/posts/hello', undefined), '/posts/hello')
})

test('getLanguageLabel returns readable labels for supported locales', () => {
  assert.equal(getLanguageLabel('en'), 'English')
  assert.equal(getLanguageLabel('ja'), '日本語')
  assert.equal(getLanguageLabel('zh'), '中文')
})
