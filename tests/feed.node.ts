import type { APIContext } from 'astro'
import type { Language } from '../src/i18n/config.ts'
import type { FeedPostLike } from '../src/utils/feed-helpers.ts'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { getLatestFeedDate, injectAtomXmlLang } from '../src/utils/feed-helpers.ts'

interface MockFeedPost {
  id: string
  slug: string
  body?: string
  data: {
    title: string
    published: Date
    updated?: Date
    description?: string
  }
}

interface FeedTestHarness {
  postsByLang: Record<string, MockFeedPost[]>
  getPostsCalls: Array<Language | undefined>
  failOnceForLang: Set<string>
  imageDelaysMs: Record<string, number>
  activeImageResolutions: number
  maxConcurrentImageResolutions: number
  imageResolutionOrder: string[]
}

declare global {
  // eslint-disable-next-line vars-on-top
  var __feedTestHarness: FeedTestHarness | undefined
}

const cacheModuleUrl = new URL('../src/utils/cache.ts', import.meta.url).href
const feedHelpersModuleUrl = new URL('../src/utils/feed-helpers.ts', import.meta.url).href
const feedMarkdownModuleUrl = new URL('../src/utils/feed-markdown.ts', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'astro:assets') {
      return { url: 'mock:astro-assets', shortCircuit: true }
    }
    if (specifier === 'virtual:retypeset/feed-images') {
      return { url: 'mock:feed-images', shortCircuit: true }
    }
    if (specifier === '@/config') {
      return { url: 'mock:feed-config', shortCircuit: true }
    }
    if (specifier === '@/i18n/path') {
      return { url: 'mock:feed-i18n-path', shortCircuit: true }
    }
    if (specifier === '@/i18n/ui') {
      return { url: 'mock:feed-i18n-ui', shortCircuit: true }
    }
    if (specifier === '@/utils/cache') {
      return { url: cacheModuleUrl, shortCircuit: true }
    }
    if (specifier === '@/utils/content') {
      return { url: 'mock:feed-content', shortCircuit: true }
    }
    if (specifier === '@/utils/description') {
      return { url: 'mock:feed-description', shortCircuit: true }
    }
    if (specifier === '@/utils/feed-helpers') {
      return { url: feedHelpersModuleUrl, shortCircuit: true }
    }
    if (specifier === '@/utils/feed-markdown') {
      return { url: feedMarkdownModuleUrl, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === 'mock:astro-assets') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export async function getImage({ src }) {
  const harness = globalThis.__feedTestHarness
  const delay = harness?.imageDelaysMs[src.path] ?? 0
  if (harness) {
    harness.activeImageResolutions += 1
    harness.maxConcurrentImageResolutions = Math.max(
      harness.maxConcurrentImageResolutions,
      harness.activeImageResolutions,
    )
  }
  try {
    if (delay > 0) {
      await new Promise(resolve => setTimeout(resolve, delay))
    }
    harness?.imageResolutionOrder.push(src.path)
    return { src: \`/_astro/\${src.path.split('/').pop()}\` }
  }
  finally {
    if (harness) {
      harness.activeImageResolutions -= 1
    }
  }
}
`,
      }
    }

    if (url === 'mock:feed-config') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export const base = ''
export const defaultLocale = 'zh'
export const themeConfig = {
  site: {
    title: 'Test Blog',
    description: 'Test Description',
    i18nTitle: false,
    url: 'https://example.com',
    author: 'Tester',
  },
  global: {
    locale: 'zh',
  },
  seo: {},
}
`,
      }
    }

    if (url === 'mock:feed-i18n-path') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export function getPostPath(slug, lang) {
  return lang === 'zh' ? \`/posts/\${slug}/\` : \`/\${lang}/posts/\${slug}/\`
}
`,
      }
    }

    if (url === 'mock:feed-i18n-ui') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export const ui = {
  zh: { title: '中文标题', description: '中文描述' },
  en: { title: 'English Title', description: 'English Description' },
  ja: { title: '日本語タイトル', description: '日本語説明' },
}
`,
      }
    }

    if (url === 'mock:feed-content') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export async function getPosts(lang) {
  const harness = globalThis.__feedTestHarness
  harness.getPostsCalls.push(lang)
  const key = lang ?? 'default'
  if (harness.failOnceForLang.has(key)) {
    harness.failOnceForLang.delete(key)
    throw new Error(\`Transient failure for \${key}\`)
  }
  return harness.postsByLang[key] ?? []
}

export function getPostSlug(post) {
  return post.slug
}
`,
      }
    }

    if (url === 'mock:feed-description') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export function getPostDescription(post) {
  return post.data.description ?? post.data.title
}
`,
      }
    }

    if (url === 'mock:feed-images') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export const feedImages = new Proxy({}, {
  get(_target, prop) {
    if (typeof prop !== 'string') return undefined
    const harness = globalThis.__feedTestHarness
    if (!harness || !(prop in harness.imageDelaysMs)) return undefined
    return async () => ({ default: { path: prop } })
  },
})
`,
      }
    }

    return nextLoad(url, context)
  },
})

type FeedModule = typeof import('../src/utils/feed.ts')

let moduleCaseCounter = 0

async function loadFeedModule(
  options: {
    postsByLang?: Record<string, MockFeedPost[]>
    failOnceForLang?: string[]
    imageDelaysMs?: Record<string, number>
  } = {},
): Promise<{ mod: FeedModule, harness: FeedTestHarness }> {
  const harness: FeedTestHarness = {
    postsByLang: options.postsByLang ?? {},
    getPostsCalls: [],
    failOnceForLang: new Set(options.failOnceForLang ?? []),
    imageDelaysMs: options.imageDelaysMs ?? {},
    activeImageResolutions: 0,
    maxConcurrentImageResolutions: 0,
    imageResolutionOrder: [],
  }
  globalThis.__feedTestHarness = harness
  const moduleUrl = new URL(`../src/utils/feed.ts?case=${++moduleCaseCounter}`, import.meta.url).href
  const mod = await import(moduleUrl) as FeedModule
  return { mod, harness }
}

function makePost(slug: string, title: string, published: string, body = `Body for ${title}`): MockFeedPost {
  return {
    id: slug,
    slug,
    body,
    data: {
      title,
      published: new Date(published),
      description: `Summary for ${title}`,
    },
  }
}

function makeContext(lang?: Language): APIContext {
  return {
    params: lang ? { lang } : {},
  } as unknown as APIContext
}

test('generateRSS and generateAtom share a single memoized Feed per locale', async () => {
  const { mod, harness } = await loadFeedModule({
    postsByLang: {
      default: [
        makePost('zh-post', 'Default Locale Post', '2026-03-01T00:00:00Z'),
      ],
      en: [
        makePost('en-post', 'English Locale Post', '2026-03-02T00:00:00Z'),
      ],
      ja: [
        makePost('ja-post', 'Japanese Locale Post', '2026-03-03T00:00:00Z'),
      ],
    },
  })

  // Concurrent RSS + Atom requests for default locale execute _generateFeed once
  const [rssRes, atomRes] = await Promise.all([
    mod.generateRSS(makeContext()),
    mod.generateAtom(makeContext()),
  ])

  const rssXml = await rssRes.text()
  const atomXml = await atomRes.text()

  assert.equal(harness.getPostsCalls.length, 1)
  assert.equal(harness.getPostsCalls[0], undefined)
  assert.match(rssXml, /<title><!\[CDATA\[Default Locale Post\]\]><\/title>/)
  assert.match(atomXml, /<title>Default Locale Post<\/title>/)
  assert.match(rssXml, /rss-style\.xsl/)
  assert.match(atomXml, /atom-style\.xsl/)

  // Calling generateFeed(), generateFeed({}), and generateFeed({ lang: undefined }) hits the same cache entry
  const feedA = await mod.generateFeed()
  const feedB = await mod.generateFeed({})
  const feedC = await mod.generateFeed({ lang: undefined })
  assert.strictEqual(feedA, feedB)
  assert.strictEqual(feedB, feedC)
  assert.equal(harness.getPostsCalls.length, 1)

  // Distinct locales are isolated and each computes once across RSS + Atom
  const [enRss, enAtom] = await Promise.all([
    mod.generateRSS(makeContext('en')),
    mod.generateAtom(makeContext('en')),
  ])
  const [jaRss, jaAtom] = await Promise.all([
    mod.generateRSS(makeContext('ja')),
    mod.generateAtom(makeContext('ja')),
  ])

  assert.equal(harness.getPostsCalls.length, 3)
  assert.deepEqual(harness.getPostsCalls, [undefined, 'en', 'ja'])
  assert.match(await enRss.text(), /English Locale Post/)
  assert.match(await enAtom.text(), /English Locale Post/)
  assert.match(await jaRss.text(), /Japanese Locale Post/)
  assert.match(await jaAtom.text(), /Japanese Locale Post/)
})

test('generateFeed renders posts in parallel while preserving exact post order', async () => {
  const { mod, harness } = await loadFeedModule({
    postsByLang: {
      en: [
        makePost('first-post', 'First Post', '2026-03-03T00:00:00Z', '![img1](./_images/slow.png)'),
        makePost('second-post', 'Second Post', '2026-03-02T00:00:00Z', '![img2](./_images/medium.png)'),
        makePost('third-post', 'Third Post', '2026-03-01T00:00:00Z', '![img3](./_images/fast.png)'),
      ],
    },
    imageDelaysMs: {
      '/content/posts/_images/slow.png': 60,
      '/content/posts/_images/medium.png': 30,
      '/content/posts/_images/fast.png': 5,
    },
  })

  const [rssRes, atomRes] = await Promise.all([
    mod.generateRSS(makeContext('en')),
    mod.generateAtom(makeContext('en')),
  ])

  const rssXml = await rssRes.text()
  const atomXml = await atomRes.text()

  // Verify posts were processed concurrently (fast image finished before slow image)
  assert.ok(
    harness.maxConcurrentImageResolutions >= 2,
    `expected concurrent image processing (>= 2), got ${harness.maxConcurrentImageResolutions}`,
  )
  assert.deepEqual(harness.imageResolutionOrder, [
    '/content/posts/_images/fast.png',
    '/content/posts/_images/medium.png',
    '/content/posts/_images/slow.png',
  ])

  // Verify feed items appear in the exact original recentPosts order despite out-of-order completion
  const firstRssIdx = rssXml.indexOf('First Post')
  const secondRssIdx = rssXml.indexOf('Second Post')
  const thirdRssIdx = rssXml.indexOf('Third Post')
  assert.ok(firstRssIdx > 0 && secondRssIdx > firstRssIdx && thirdRssIdx > secondRssIdx)

  const firstAtomIdx = atomXml.indexOf('First Post')
  const secondAtomIdx = atomXml.indexOf('Second Post')
  const thirdAtomIdx = atomXml.indexOf('Third Post')
  assert.ok(firstAtomIdx > 0 && secondAtomIdx > firstAtomIdx && thirdAtomIdx > secondAtomIdx)

  // Verify resolved absolute image URLs are embedded
  assert.match(rssXml, /https:\/\/example\.com\/_astro\/slow\.png/)
  assert.match(atomXml, /https:\/\/example\.com\/_astro\/fast\.png/)
})

test('generateFeed evicts rejected promises so subsequent calls retry cleanly', async () => {
  const { mod, harness } = await loadFeedModule({
    postsByLang: {
      en: [
        makePost('recovered-post', 'Recovered Post', '2026-03-04T00:00:00Z'),
      ],
    },
    failOnceForLang: ['en'],
  })

  await assert.rejects(
    () => mod.generateFeed({ lang: 'en' }),
    /Transient failure for en/,
  )

  const feed = await mod.generateFeed({ lang: 'en' })
  assert.equal(harness.getPostsCalls.length, 2)
  assert.match(feed.rss2(), /Recovered Post/)
})

function makeFeedDatePost(published: string, updated?: string): FeedPostLike {
  return {
    data: {
      published: new Date(published),
      ...(updated ? { updated: new Date(updated) } : {}),
    },
  }
}

test('getLatestFeedDate picks the newest updated ?? published date across all posts', () => {
  const posts: FeedPostLike[] = [
    makeFeedDatePost('2026-10-16T00:00:00Z'),
    makeFeedDatePost('2025-02-01T00:00:00Z', '2026-11-05T12:30:00Z'),
    makeFeedDatePost('2026-08-20T00:00:00Z', '2026-09-01T00:00:00Z'),
  ]

  const latest = getLatestFeedDate(posts)
  assert.equal(latest.toISOString(), '2026-11-05T12:30:00.000Z')
})

test('getLatestFeedDate uses published when posts do not specify updated', () => {
  const posts: FeedPostLike[] = [
    { data: { published: '2026-08-20T00:00:00Z' } },
    { data: { published: new Date('2026-10-16T00:00:00Z') } },
    { data: { published: '2024-01-01T00:00:00Z' } },
  ]

  const latest = getLatestFeedDate(posts)
  assert.equal(latest.toISOString(), '2026-10-16T00:00:00.000Z')
})

test('getLatestFeedDate falls back to current date when posts list is empty', () => {
  const fixedFallback = new Date('2026-12-20T00:00:00Z')
  assert.equal(getLatestFeedDate([], () => fixedFallback).toISOString(), fixedFallback.toISOString())

  const before = Date.now()
  const result = getLatestFeedDate([])
  const after = Date.now()
  assert.ok(result instanceof Date)
  assert.ok(result.valueOf() >= before && result.valueOf() <= after)
})

test('injectAtomXmlLang adds canonical BCP-47 xml:lang to root Atom feed element', () => {
  const baseAtom = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <id>https://zhenjia.dev/</id>',
    '  <title>Test</title>',
    '</feed>',
  ].join('\n')

  const cases: Array<[Language, string]> = [
    ['zh', 'zh'],
    ['en', 'en'],
    ['ja', 'ja'],
    ['zh-tw', 'zh-TW'],
  ]

  for (const [lang, expected] of cases) {
    const xml = injectAtomXmlLang(baseAtom, lang)
    assert.match(xml, new RegExp(`<feed xmlns="http://www\\.w3\\.org/2005/Atom" xml:lang="${expected}">`))
    assert.equal(xml.match(/xml:lang=/g)?.length, 1)
  }
})

test('injectAtomXmlLang replaces an existing xml:lang attribute without duplicating it', () => {
  const existing = '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en"><id>https://zhenjia.dev/</id></feed>'
  const updated = injectAtomXmlLang(existing, 'zh-tw')
  assert.equal(
    updated,
    '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-TW"><id>https://zhenjia.dev/</id></feed>',
  )
})
