import type { Language } from '../src/i18n/config.ts'
import type { PostCategory, PostGroup } from '../src/utils/content.ts'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'

interface MockPostData {
  title: string
  published: Date
  updated?: Date
  draft?: boolean
  lang: string
  tags?: string[]
  categories?: string | string[]
  slug?: string
  abbrlink?: string
  pin?: number
}

interface MockPostEntry {
  id: string
  collection: 'posts'
  data: MockPostData
}

interface TaxonomyTestHarness {
  allLocales: Language[]
  defaultLocale: Language
  dev: boolean
  posts: MockPostEntry[]
  getCollectionCalls: number
  renderCalls: string[]
}

declare global {
  // eslint-disable-next-line vars-on-top
  var __taxonomyTestHarness: TaxonomyTestHarness | undefined
}

const cacheModuleUrl = new URL('../src/utils/cache.ts', import.meta.url).href
const readingTimeModuleUrl = new URL('../src/utils/reading-time.ts', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'astro:content') {
      return { url: 'mock:astro-content', shortCircuit: true }
    }
    if (specifier === '@/config') {
      return { url: 'mock:config', shortCircuit: true }
    }
    if (specifier === '@/utils/cache') {
      return { url: cacheModuleUrl, shortCircuit: true }
    }
    if (specifier === '@/utils/reading-time') {
      return { url: readingTimeModuleUrl, shortCircuit: true }
    }
    if (specifier === '@/i18n/path') {
      return { url: 'mock:i18n-path', shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === 'mock:astro-content') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
export async function getCollection(collection, filter) {
  const harness = globalThis.__taxonomyTestHarness
  if (collection !== 'posts') {
    return []
  }
  harness.getCollectionCalls += 1
  return typeof filter === 'function' ? harness.posts.filter(filter) : [...harness.posts]
}

export async function render(entry) {
  const harness = globalThis.__taxonomyTestHarness
  harness.renderCalls.push(entry.id)
  return { remarkPluginFrontmatter: { minutes: 3 } }
}
`,
      }
    }

    if (url === 'mock:config') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
const harness = globalThis.__taxonomyTestHarness
export const allLocales = harness.allLocales
export const defaultLocale = harness.defaultLocale
`,
      }
    }

    if (url === 'mock:i18n-path') {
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
        source: result.source.replaceAll(
          'import.meta.env.DEV',
          'Boolean(globalThis.__taxonomyTestHarness?.dev)',
        ),
      }
    }
    return result
  },
})

type ContentModule = typeof import('../src/utils/content.ts')

let moduleCaseCounter = 0

async function loadContentModule(
  posts: MockPostEntry[],
  options: { dev?: boolean, allLocales?: Language[], defaultLocale?: Language } = {},
): Promise<{ mod: ContentModule, harness: TaxonomyTestHarness }> {
  const harness: TaxonomyTestHarness = {
    allLocales: options.allLocales ?? ['zh', 'en', 'ja'],
    defaultLocale: options.defaultLocale ?? 'zh',
    dev: options.dev ?? false,
    posts,
    getCollectionCalls: 0,
    renderCalls: [],
  }
  globalThis.__taxonomyTestHarness = harness
  const moduleUrl = new URL(`../src/utils/content.ts?case=${++moduleCaseCounter}`, import.meta.url).href
  const mod = await import(moduleUrl) as ContentModule
  return { mod, harness }
}

function makePost(
  id: string,
  overrides: Omit<Partial<MockPostData>, 'published'> & { published: string },
): MockPostEntry {
  return {
    id,
    collection: 'posts',
    data: {
      title: id,
      lang: 'zh',
      draft: false,
      tags: [],
      ...overrides,
      published: new Date(overrides.published),
    },
  }
}

// Reference implementations mirroring the pre-index behavior for exact parity checks
function naiveTagSupportedLangs(groups: PostGroup[], allLocales: Language[], tag: string): Language[] {
  return allLocales.filter(locale =>
    groups.some(group => group.byLang[locale]?.data.tags?.includes(tag)),
  )
}

function naiveCategorySupportedLangs(
  groups: PostGroup[],
  posts: MockPostEntry[],
  allLocales: Language[],
  getPostCategory: ContentModule['getPostCategory'],
  category: PostCategory,
): Language[] {
  if (category === 'science') {
    const hasScience = posts.some(p => !p.data.draft && getPostCategory(p as never) === 'science')
    return hasScience ? [...allLocales] : []
  }
  return allLocales.filter(locale =>
    groups.some((group) => {
      const post = group.byLang[locale]
      return post ? getPostCategory(post as never) === category : false
    }),
  )
}

function naiveUserCategorySupportedLangs(
  groups: PostGroup[],
  allLocales: Language[],
  name: string,
): Language[] {
  return allLocales.filter(locale =>
    groups.some((group) => {
      const post = group.byLang[locale]
      if (!post)
        return false
      const cats = post.data.categories || []
      const list = Array.isArray(cats) ? cats : [cats]
      return list.includes(name)
    }),
  )
}

test('pre-indexed taxonomy lookups match naive reference outputs across locales, universal posts, and categories', async () => {
  const posts: MockPostEntry[] = [
    // Explicit multilingual group (zh + en + ja)
    makePost('ocean-intro.zh', {
      lang: 'zh',
      published: '2026-01-10T00:00:00Z',
      tags: ['Ocean Color', 'shared'],
      categories: ['Research', 'Notes'],
    }),
    makePost('ocean-intro.en', {
      lang: 'en',
      published: '2026-01-11T00:00:00Z',
      tags: ['remote sensing', 'shared', 'en-only'],
      categories: 'Research',
    }),
    makePost('ocean-intro.ja', {
      lang: 'ja',
      published: '2026-01-12T00:00:00Z',
      tags: ['ja-only'],
      categories: ['日記', 'AWS/IAM'],
    }),
    // Universal post (lang === '') — applies to all locales for system & user categories,
    // and maps to inferred zh in getPostGroups when no explicit zh exists.
    makePost('universal-tech', {
      lang: '',
      published: '2026-02-01T00:00:00Z',
      tags: ['TypeScript', 'universal-tag'],
      categories: ['Engineering'],
    }),
    // Base entry with explicit zh sibling -> base inferred as en in getPostGroups
    makePost('bilingual-base.zh', {
      lang: 'zh',
      published: '2026-02-05T00:00:00Z',
      tags: ['life-zh'],
      categories: ['Life'],
    }),
    makePost('bilingual-base', {
      lang: '',
      published: '2026-02-06T00:00:00Z',
      tags: ['inferred-en-tag'],
      categories: ['UniversalCat'],
    }),
    // Unknown locale post — must not match any configured locale
    makePost('french-post', {
      lang: 'fr',
      published: '2026-02-10T00:00:00Z',
      tags: ['fr-tag'],
      categories: ['FrenchOnly'],
    }),
    // Draft post — must be excluded from published taxonomy lookups
    makePost('draft-post', {
      lang: 'ja',
      draft: true,
      published: '2026-03-01T00:00:00Z',
      tags: ['draft-tag', 'climate'],
      categories: ['DraftCat'],
    }),
  ]

  const allLocales: Language[] = ['zh', 'en', 'ja']
  const { mod } = await loadContentModule(posts, { allLocales, dev: false })
  const groups = await mod.getPostGroups()

  const tagsToCheck = [
    'Ocean Color',
    'remote sensing',
    'shared',
    'en-only',
    'ja-only',
    'TypeScript',
    'universal-tag',
    'life-zh',
    'inferred-en-tag',
    'fr-tag',
    'draft-tag',
    'nonexistent-tag',
  ]
  for (const tag of tagsToCheck) {
    assert.deepEqual(
      await mod.getTagSupportedLangs(tag),
      naiveTagSupportedLangs(groups, allLocales, tag),
      `tag "${tag}" supportedLangs must match naive implementation`,
    )
  }

  const systemCategories: PostCategory[] = ['tech', 'life', 'science']
  for (const category of systemCategories) {
    assert.deepEqual(
      await mod.getCategorySupportedLangs(category),
      naiveCategorySupportedLangs(groups, posts, allLocales, mod.getPostCategory, category),
      `system category "${category}" supportedLangs must match naive implementation`,
    )
  }

  const userCategories = [
    'Research',
    'Notes',
    '日記',
    'AWS/IAM',
    'Engineering',
    'Life',
    'UniversalCat',
    'FrenchOnly',
    'DraftCat',
    'MissingCat',
  ]
  for (const name of userCategories) {
    assert.deepEqual(
      await mod.getUserCategorySupportedLangs(name),
      naiveUserCategorySupportedLangs(groups, allLocales, name),
      `user category "${name}" supportedLangs must match naive implementation`,
    )
  }

  // Explicitly verify exact allLocales ordering aligned with generated category routes
  assert.deepEqual(await mod.getCategorySupportedLangs('tech'), ['zh'])
  assert.deepEqual(await mod.getCategorySupportedLangs('science'), ['zh', 'en', 'ja'])
  assert.deepEqual(await mod.getUserCategorySupportedLangs('Engineering'), ['zh'])
  assert.deepEqual(await mod.getUserCategorySupportedLangs('UniversalCat'), ['en'])
  assert.deepEqual(await mod.getUserCategorySupportedLangs('Research'), ['zh', 'en'])
  assert.deepEqual(await mod.getUserCategorySupportedLangs('FrenchOnly'), [])
  assert.deepEqual(await mod.getUserCategorySupportedLangs('DraftCat'), [])
})

test('science category preserves dev vs production draft behavior without calling render()', async () => {
  const posts: MockPostEntry[] = [
    makePost('sci-published-old', {
      lang: 'zh',
      published: '2025-01-01T00:00:00Z',
      tags: ['ocean color'],
    }),
    makePost('sci-published-new', {
      lang: 'en',
      published: '2026-01-01T00:00:00Z',
      tags: ['Satellite'],
    }),
    makePost('sci-draft', {
      lang: 'ja',
      draft: true,
      published: '2026-06-01T00:00:00Z',
      tags: ['climate'],
    }),
    makePost('tech-published', {
      lang: 'zh',
      published: '2026-05-01T00:00:00Z',
      tags: ['typescript'],
    }),
    makePost('life-published', {
      lang: 'en',
      published: '2026-04-01T00:00:00Z',
      tags: ['travel'],
    }),
  ]

  // Production mode: draft excluded, single getCollection('posts') call, zero render() calls
  {
    const { mod, harness } = await loadContentModule(posts, { dev: false })
    const zhSci = await mod.getPostsByCategory('science', 'zh')
    const enSci = await mod.getPostsByCategory('science', 'en')
    const jaSci = await mod.getPostsByCategory('science', 'ja')
    const defaultSci = await mod.getPostsByCategory('science')

    assert.deepEqual(zhSci.map(p => p.id), ['sci-published-new', 'sci-published-old'])
    assert.strictEqual(enSci, zhSci, 'science posts should return the same cached array across locales')
    assert.strictEqual(jaSci, zhSci)
    assert.strictEqual(defaultSci, zhSci)
    assert.equal(harness.getCollectionCalls, 1)
    assert.deepEqual(
      harness.renderCalls,
      [],
      'addMetaToPost should compute reading time from body without calling render()',
    )
    assert.ok(zhSci.every(p => p.remarkPluginFrontmatter.minutes >= 1))
  }

  // Development mode: draft science post included, still cached across locales and zero render() calls
  {
    const { mod, harness } = await loadContentModule(posts, { dev: true })
    const zhSci = await mod.getPostsByCategory('science', 'zh')
    const enSci = await mod.getPostsByCategory('science', 'en')

    assert.deepEqual(zhSci.map(p => p.id), ['sci-draft', 'sci-published-new', 'sci-published-old'])
    assert.strictEqual(enSci, zhSci)
    assert.equal(harness.getCollectionCalls, 1)
    assert.deepEqual(harness.renderCalls, [])
    assert.ok(zhSci.every(p => p.remarkPluginFrontmatter.minutes >= 1))

    // Published-only taxonomy helpers still exclude drafts in dev mode (science shows across all locales when any published science post exists)
    assert.deepEqual(await mod.getCategorySupportedLangs('science'), ['zh', 'en', 'ja'])
    assert.deepEqual(await mod.getTagSupportedLangs('climate'), [])
  }
})

test('production build executes getCollection("posts") at most once across all taxonomy helpers', async () => {
  const posts: MockPostEntry[] = []
  for (let i = 0; i < 60; i++) {
    const locale = (['zh', 'en', 'ja'] as const)[i % 3]
    posts.push(makePost(`post-${i}.${locale}`, {
      lang: locale,
      published: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
      tags: [`tag-${i % 25}`, i % 10 === 0 ? 'oceanography' : i % 3 === 0 ? 'typescript' : 'essay'],
      categories: [`UserCat-${i % 15}`],
    }))
  }

  const { mod, harness } = await loadContentModule(posts, { dev: false })

  await mod.getPostGroups()
  for (let t = 0; t < 25; t++) {
    await mod.getTagSupportedLangs(`tag-${t}`)
  }
  for (const cat of ['tech', 'life', 'science'] as const) {
    await mod.getCategorySupportedLangs(cat)
    for (const lang of ['zh', 'en', 'ja'] as const) {
      await mod.getPostsByCategory(cat, lang)
    }
  }
  for (let c = 0; c < 15; c++) {
    await mod.getUserCategorySupportedLangs(`UserCat-${c}`)
  }

  assert.equal(
    harness.getCollectionCalls,
    1,
    `expected exactly 1 getCollection('posts') call in production, got ${harness.getCollectionCalls}`,
  )
})

test('10x scale tag resolution uses linear group probes and outperforms naive quadratic scan', async () => {
  const groupCount = 1220
  const uniqueTagCount = 1170
  const locales: Language[] = ['zh', 'en', 'ja']
  let tagArrayReads = 0

  const posts: MockPostEntry[] = []
  for (let g = 0; g < groupCount; g++) {
    // Give each group 2 locales on average, matching Blog-src density
    const groupLocales = g % 3 === 0 ? locales : locales.slice(0, 2)
    for (const locale of groupLocales) {
      const tagList = [
        `tag-${g % uniqueTagCount}`,
        `tag-${(g * 7 + 13) % uniqueTagCount}`,
      ]
      const data: MockPostData = {
        title: `Post ${g} ${locale}`,
        published: new Date(Date.UTC(2025, 0, 1 + (g % 365))),
        draft: false,
        lang: locale,
        categories: [`cat-${g % 15}`],
      }
      Object.defineProperty(data, 'tags', {
        enumerable: true,
        get() {
          tagArrayReads += 1
          return tagList
        },
      })
      posts.push({
        id: `group-${g}.${locale}`,
        collection: 'posts',
        data,
      })
    }
  }

  const { mod, harness } = await loadContentModule(posts, { dev: false })
  const groups = await mod.getPostGroups()

  // Resolve all 1,170 unique tags (includes single-pass index build)
  const indexedStart = performance.now()
  const results = new Map<string, Language[]>()
  for (let t = 0; t < uniqueTagCount; t++) {
    const tag = `tag-${t}`
    results.set(tag, await mod.getTagSupportedLangs(tag))
  }
  const indexedMs = performance.now() - indexedStart
  const indexedReads = tagArrayReads

  // Compare against naive quadratic scan over the exact same groups
  const naiveStart = performance.now()
  for (let t = 0; t < uniqueTagCount; t++) {
    const tag = `tag-${t}`
    assert.deepEqual(
      results.get(tag),
      naiveTagSupportedLangs(groups, locales, tag),
    )
  }
  const naiveMs = performance.now() - naiveStart
  const naiveReads = tagArrayReads - indexedReads

  assert.equal(harness.getCollectionCalls, 1)
  assert.equal(results.size, uniqueTagCount)

  // Linear scan reads each post's tags array once during index build (<= posts.length),
  // whereas the naive O(T * G * L) scan reads it >100x more times.
  assert.ok(
    indexedReads <= posts.length,
    `expected linear tag reads (<= ${posts.length}), got ${indexedReads}`,
  )
  assert.ok(
    naiveReads > indexedReads * 100,
    `expected naive scan to perform >100x more tag reads than indexed (${naiveReads} vs ${indexedReads})`,
  )
  assert.ok(
    indexedMs < naiveMs,
    `expected indexed 10x resolution (${indexedMs.toFixed(2)} ms) to be faster than naive (${naiveMs.toFixed(2)} ms)`,
  )
})
