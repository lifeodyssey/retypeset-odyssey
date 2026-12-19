import type { CollectionEntry } from 'astro:content'
import type { Language } from '@/i18n/config'
import type { Journal, Note, Post } from '@/types'
import { getCollection, render } from 'astro:content'
import { allLocales, defaultLocale } from '@/config'
import { memoize } from '@/utils/cache'

const metaCache = new Map<string, { minutes: number, hasMath?: boolean }>()
const noteMetaCache = new Map<string, { minutes: number, hasMath?: boolean }>()
const journalMetaCache = new Map<string, { minutes: number, hasMath?: boolean }>()

function getPostBaseId(post: CollectionEntry<'posts'>): string {
  const id = post.id.trim()

  // Strip language suffix from filename (e.g. "foo.en" -> "foo")
  for (const lang of allLocales) {
    const suffix = `.${lang}`
    if (id.endsWith(suffix)) {
      return id.slice(0, -suffix.length)
    }
  }

  return id
}

function slugifyPathSegment(input: string): string {
  const slug = input
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

  return slug
}

export interface PostGroup {
  baseId: string
  slug: string
  supportedLangs: Language[]
  byLang: Partial<Record<Language, CollectionEntry<'posts'>>>
}

async function _getPublishedPosts(): Promise<CollectionEntry<'posts'>[]> {
  return getCollection(
    'posts',
    ({ data }: CollectionEntry<'posts'>) => !data.draft,
  )
}

const getPublishedPosts = memoize(_getPublishedPosts)

async function _getPostGroups(): Promise<PostGroup[]> {
  const posts = await getPublishedPosts()

  const groups = new Map<string, CollectionEntry<'posts'>[]>()
  for (const post of posts) {
    const baseId = getPostBaseId(post)
    const list = groups.get(baseId) ?? []
    list.push(post)
    groups.set(baseId, list)
  }

  const slugToBaseId = new Map<string, string>()
  const results: PostGroup[] = []

  for (const [baseId, entries] of groups) {
    const explicitSlug = entries.map(e => e.data.slug).find(Boolean)
    const slug = slugifyPathSegment(explicitSlug || baseId) || baseId
    const existing = slugToBaseId.get(slug)
    if (existing && existing !== baseId) {
      throw new Error(`Duplicate post slug "${slug}" from "${existing}" and "${baseId}"`)
    }
    slugToBaseId.set(slug, baseId)

    const baseEntry = entries.find(e => !e.data.lang)
    const zhEntry = entries.find(e => e.data.lang === 'zh')
    const enEntry = entries.find(e => e.data.lang === 'en')
    const jaEntry = entries.find(e => e.data.lang === 'ja')

    // Base file language inference (best-effort):
    // - If there is an explicit zh translation but no explicit en translation,
    //   treat base entry as English.
    const inferredEnFromBase = !enEntry && !!zhEntry ? baseEntry : undefined
    const inferredZhFromBase = !zhEntry ? baseEntry : undefined

    const byLang: PostGroup['byLang'] = {
      zh: zhEntry ?? inferredZhFromBase,
      en: enEntry ?? inferredEnFromBase,
      ja: jaEntry,
    }

    const supportedLangs = allLocales.filter(lang => byLang[lang])

    results.push({
      baseId,
      slug,
      supportedLangs,
      byLang,
    })
  }

  return results
}

export const getPostGroups = memoize(_getPostGroups)

function getNoteBaseId(note: CollectionEntry<'notes'>): string {
  const id = note.id.trim()

  // Strip language suffix from filename (e.g. "foo.en" -> "foo")
  for (const lang of allLocales) {
    const suffix = `.${lang}`
    if (id.endsWith(suffix)) {
      return id.slice(0, -suffix.length)
    }
  }

  return id
}

export interface NoteGroup {
  baseId: string
  slug: string
  supportedLangs: Language[]
  byLang: Partial<Record<Language, CollectionEntry<'notes'>>>
}

async function _getNoteGroups(): Promise<NoteGroup[]> {
  let notes: CollectionEntry<'notes'>[] = []
  try {
    notes = await getCollection(
      'notes',
      ({ data }: CollectionEntry<'notes'>) => !data.draft,
    )
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('The collection "notes" does not exist') || message.includes('The collection "notes" is empty')) {
      return []
    }
    throw error
  }

  const groups = new Map<string, CollectionEntry<'notes'>[]>()
  for (const note of notes) {
    const baseId = getNoteBaseId(note)
    const list = groups.get(baseId) ?? []
    list.push(note)
    groups.set(baseId, list)
  }

  const slugToBaseId = new Map<string, string>()
  const results: NoteGroup[] = []

  for (const [baseId, entries] of groups) {
    const explicitSlug = entries.map(e => e.data.slug).find(Boolean)
    const slug = slugifyPathSegment(explicitSlug || baseId) || baseId
    const existing = slugToBaseId.get(slug)
    if (existing && existing !== baseId) {
      throw new Error(`Duplicate note slug "${slug}" from "${existing}" and "${baseId}"`)
    }
    slugToBaseId.set(slug, baseId)

    const baseEntry = entries.find(e => !e.data.lang)
    const zhEntry = entries.find(e => e.data.lang === 'zh')
    const enEntry = entries.find(e => e.data.lang === 'en')
    const jaEntry = entries.find(e => e.data.lang === 'ja')

    // Base file language inference (best-effort):
    // - If there is an explicit zh translation but no explicit en translation,
    //   treat base entry as English.
    const inferredEnFromBase = !enEntry && !!zhEntry ? baseEntry : undefined
    const inferredZhFromBase = !zhEntry ? baseEntry : undefined

    const byLang: NoteGroup['byLang'] = {
      zh: zhEntry ?? inferredZhFromBase,
      en: enEntry ?? inferredEnFromBase,
      ja: jaEntry,
    }

    const supportedLangs = allLocales.filter(lang => byLang[lang])

    results.push({
      baseId,
      slug,
      supportedLangs,
      byLang,
    })
  }

  return results
}

export const getNoteGroups = memoize(_getNoteGroups)

export function getNoteSlug(note: CollectionEntry<'notes'>): string {
  const baseId = getNoteBaseId(note)
  return slugifyPathSegment(note.data.slug || baseId) || baseId
}

async function addMetaToNote(note: CollectionEntry<'notes'>): Promise<Note> {
  const cacheKey = `${note.id}-${note.data.lang || 'universal'}`
  const cachedMeta = noteMetaCache.get(cacheKey)
  if (cachedMeta) {
    return {
      ...note,
      remarkPluginFrontmatter: cachedMeta,
    }
  }

  const { remarkPluginFrontmatter } = await render(note)
  const meta = remarkPluginFrontmatter as { minutes: number, hasMath?: boolean }
  noteMetaCache.set(cacheKey, meta)

  return {
    ...note,
    remarkPluginFrontmatter: meta,
  }
}

async function _getNotes(lang?: Language) {
  const currentLang = lang && allLocales.includes(lang) ? lang : defaultLocale
  const groups = await getNoteGroups()
  const selected = groups
    .map(group => group.byLang[currentLang])
    .filter(Boolean) as CollectionEntry<'notes'>[]

  const enhancedNotes = await Promise.all(selected.map(addMetaToNote))

  const getSortKey = (note: CollectionEntry<'notes'>) =>
    (note.data.updated ?? note.data.published).valueOf()

  return enhancedNotes.sort((a, b) => getSortKey(b) - getSortKey(a))
}

export const getNotes = memoize(_getNotes)

function getJournalBaseId(journal: CollectionEntry<'journals'>): string {
  const id = journal.id.trim()

  // Strip language suffix from filename (e.g. "foo.en" -> "foo")
  for (const lang of allLocales) {
    const suffix = `.${lang}`
    if (id.endsWith(suffix)) {
      return id.slice(0, -suffix.length)
    }
  }

  return id
}

export interface JournalGroup {
  baseId: string
  slug: string
  supportedLangs: Language[]
  byLang: Partial<Record<Language, CollectionEntry<'journals'>>>
}

async function _getJournalGroups(): Promise<JournalGroup[]> {
  let journals: CollectionEntry<'journals'>[] = []
  try {
    journals = await getCollection(
      'journals',
      ({ data }: CollectionEntry<'journals'>) => !data.draft,
    )
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('The collection "journals" does not exist') || message.includes('The collection "journals" is empty')) {
      return []
    }
    throw error
  }

  const groups = new Map<string, CollectionEntry<'journals'>[]>()
  for (const journal of journals) {
    const baseId = getJournalBaseId(journal)
    const list = groups.get(baseId) ?? []
    list.push(journal)
    groups.set(baseId, list)
  }

  const slugToBaseId = new Map<string, string>()
  const results: JournalGroup[] = []

  for (const [baseId, entries] of groups) {
    const explicitSlug = entries.map(e => e.data.slug).find(Boolean)
    const slug = slugifyPathSegment(explicitSlug || baseId) || baseId
    const existing = slugToBaseId.get(slug)
    if (existing && existing !== baseId) {
      throw new Error(`Duplicate journal slug "${slug}" from "${existing}" and "${baseId}"`)
    }
    slugToBaseId.set(slug, baseId)

    const baseEntry = entries.find(e => !e.data.lang)
    const zhEntry = entries.find(e => e.data.lang === 'zh')
    const enEntry = entries.find(e => e.data.lang === 'en')
    const jaEntry = entries.find(e => e.data.lang === 'ja')

    // Base file language inference (best-effort):
    // - If there is an explicit zh translation but no explicit en translation,
    //   treat base entry as English.
    const inferredEnFromBase = !enEntry && !!zhEntry ? baseEntry : undefined
    const inferredZhFromBase = !zhEntry ? baseEntry : undefined

    const byLang: JournalGroup['byLang'] = {
      zh: zhEntry ?? inferredZhFromBase,
      en: enEntry ?? inferredEnFromBase,
      ja: jaEntry,
    }

    const supportedLangs = allLocales.filter(lang => byLang[lang])

    results.push({
      baseId,
      slug,
      supportedLangs,
      byLang,
    })
  }

  return results
}

export const getJournalGroups = memoize(_getJournalGroups)

export function getJournalSlug(journal: CollectionEntry<'journals'>): string {
  const baseId = getJournalBaseId(journal)
  return slugifyPathSegment(journal.data.slug || baseId) || baseId
}

async function addMetaToJournal(journal: CollectionEntry<'journals'>): Promise<Journal> {
  const cacheKey = `${journal.id}-${journal.data.lang || 'universal'}`
  const cachedMeta = journalMetaCache.get(cacheKey)
  if (cachedMeta) {
    return {
      ...journal,
      remarkPluginFrontmatter: cachedMeta,
    }
  }

  const { remarkPluginFrontmatter } = await render(journal)
  const meta = remarkPluginFrontmatter as { minutes: number, hasMath?: boolean }
  journalMetaCache.set(cacheKey, meta)

  return {
    ...journal,
    remarkPluginFrontmatter: meta,
  }
}

async function _getJournals(lang?: Language) {
  const currentLang = lang && allLocales.includes(lang) ? lang : defaultLocale
  const groups = await getJournalGroups()
  const selected = groups
    .map(group => group.byLang[currentLang])
    .filter(Boolean) as CollectionEntry<'journals'>[]

  const enhancedJournals = await Promise.all(selected.map(addMetaToJournal))

  const getSortKey = (journal: CollectionEntry<'journals'>) =>
    (journal.data.updated ?? journal.data.published).valueOf()

  return enhancedJournals.sort((a, b) => getSortKey(b) - getSortKey(a))
}

export const getJournals = memoize(_getJournals)

// Tags that indicate science/research content (checked first, highest priority)
const SCIENCE_TAGS = new Set([
  'ocean color', 'remote sensing', 'oceanography', 'research',
  'satellite', 'gis', 'earth observation',
  'climate', 'environmental science', 'geospatial',
])

// Tags that indicate technical content
const TECH_TAGS = new Set([
  // Programming & Development
  'python', 'java', 'javascript', 'typescript', 'golang', 'rust',
  'algorithm', 'leetcode', 'data structure',
  'software engineering', 'programming', 'coding',
  // AI & Machine Learning
  'deep learning', 'machine learning', 'tensorflow', 'pytorch',
  'ai', 'artificial intelligence', 'neural network',
  'large language model', 'llm', 'agentic ai', 'claude code',
  // DevOps & Tools
  'docker', 'kubernetes', 'aws', 'cloud', 'devops',
  'git', 'linux', 'database', 'sql',
])

export type PostCategory = 'tech' | 'life' | 'science'

/**
 * Get the URL slug for a post.
 *
 * Category routing is disabled; slug comes from the (base) filename.
 */
export function getPostSlug(post: CollectionEntry<'posts'>): string {
  const baseId = getPostBaseId(post)
  // Frontmatter `slug` (validated to [A-Za-z0-9-]) takes priority, then filename, then abbrlink.
  return slugifyPathSegment(post.data.slug || baseId) || post.data.abbrlink || baseId
}

/**
 * Determine the category of a post based on its tags
 * Priority: Science > Tech > Life
 * Science posts go to /science/, Tech posts go to /tech/, life posts go to /life/
 */
export function getPostCategory(post: CollectionEntry<'posts'>): PostCategory {
  const tags = post.data.tags || []
  const normalizedTags = tags.map((t: string) => t.toLowerCase())

  // Check science tags first (highest priority)
  for (const tag of normalizedTags) {
    if (SCIENCE_TAGS.has(tag)) {
      return 'science'
    }
  }

  // Then check tech tags
  for (const tag of normalizedTags) {
    if (TECH_TAGS.has(tag)) {
      return 'tech'
    }
  }

  return 'life'
}

/**
 * Get the URL path for a post.
 *
 * NOTE: Category-based routing is currently disabled.
 */
export function getPostPath(post: CollectionEntry<'posts'>, langPrefix?: string): string {
  const slug = getPostSlug(post)
  const prefix = langPrefix ? `/${langPrefix}` : ''
  return `${prefix}/posts/${slug}`
}

/**
 * Add metadata including reading time to a post
 *
 * @param post The post to enhance with metadata
 * @returns Enhanced post with reading time information
 */
async function addMetaToPost(post: CollectionEntry<'posts'>): Promise<Post> {
  const cacheKey = `${post.id}-${post.data.lang || 'universal'}`
  const cachedMeta = metaCache.get(cacheKey)
  if (cachedMeta) {
    return {
      ...post,
      remarkPluginFrontmatter: cachedMeta,
    }
  }

  const { remarkPluginFrontmatter } = await render(post)
  const meta = remarkPluginFrontmatter as { minutes: number, hasMath?: boolean }
  metaCache.set(cacheKey, meta)

  return {
    ...post,
    remarkPluginFrontmatter: meta,
  }
}

/**
 * Find duplicate post slugs within the same language
 *
 * @param posts Array of blog posts to check
 * @returns Array of descriptive error messages for duplicate slugs
 */
export async function checkPostSlugDuplication(posts: CollectionEntry<'posts'>[]): Promise<string[]> {
  const slugMap = new Map<string, Set<string>>()
  const duplicates: string[] = []

  posts.forEach((post) => {
    const lang = post.data.lang
    const slug = getPostSlug(post)

    let slugSet = slugMap.get(lang)
    if (!slugSet) {
      slugSet = new Set()
      slugMap.set(lang, slugSet)
    }

    if (!slugSet.has(slug)) {
      slugSet.add(slug)
      return
    }

    if (!lang) {
      duplicates.push(`Duplicate slug "${slug}" found in universal post (applies to all languages)`)
    }
    else {
      duplicates.push(`Duplicate slug "${slug}" found in "${lang}" language post`)
    }
  })

  return duplicates
}

/**
 * Get all posts (including pinned ones, excluding drafts in production)
 *
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Posts filtered by language, enhanced with metadata, sorted by date
 */
async function _getPosts(lang?: Language) {
  const currentLang = lang && allLocales.includes(lang) ? lang : defaultLocale
  const groups = await getPostGroups()
  const selected = groups
    .map(group => group.byLang[currentLang])
    .filter(Boolean) as CollectionEntry<'posts'>[]

  const enhancedPosts = await Promise.all(selected.map(addMetaToPost))

  return enhancedPosts.sort((a, b) =>
    b.data.published.valueOf() - a.data.published.valueOf(),
  )
}

export const getPosts = memoize(_getPosts)

/**
 * Get all non-pinned posts
 *
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Regular posts (non-pinned), filtered by language
 */
async function _getRegularPosts(lang?: Language) {
  const posts = await getPosts(lang)
  return posts.filter(post => !post.data.pin)
}

export const getRegularPosts = memoize(_getRegularPosts)

/**
 * Get pinned posts sorted by pin priority
 *
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Pinned posts sorted by pin value in descending order
 */
async function _getPinnedPosts(lang?: Language) {
  const posts = await getPosts(lang)
  return posts
    .filter(post => post.data.pin && post.data.pin > 0)
    .sort((a, b) => (b.data.pin ?? 0) - (a.data.pin ?? 0))
}

export const getPinnedPosts = memoize(_getPinnedPosts)

/**
 * Group posts by year and sort within each year
 *
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Map of posts grouped by year (descending), sorted by date within each year
 */
async function _getPostsByYear(lang?: Language): Promise<Map<number, Post[]>> {
  const posts = await getRegularPosts(lang)
  const yearMap = new Map<number, Post[]>()

  posts.forEach((post: Post) => {
    const year = post.data.published.getFullYear()
    let yearPosts = yearMap.get(year)
    if (!yearPosts) {
      yearPosts = []
      yearMap.set(year, yearPosts)
    }
    yearPosts.push(post)
  })

  // Sort posts within each year by date
  yearMap.forEach((yearPosts) => {
    yearPosts.sort((a, b) => {
      const aDate = a.data.published
      const bDate = b.data.published
      return bDate.getMonth() - aDate.getMonth() || bDate.getDate() - aDate.getDate()
    })
  })

  return new Map([...yearMap.entries()].sort((a, b) => b[0] - a[0]))
}

export const getPostsByYear = memoize(_getPostsByYear)

/**
 * Group posts by their tags
 *
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Map where keys are tag names and values are arrays of posts with that tag
 */
async function _getPostsGroupByTags(lang?: Language) {
  const posts = await getPosts(lang)
  const tagMap = new Map<string, Post[]>()

  posts.forEach((post: Post) => {
    post.data.tags?.forEach((tag: string) => {
      let tagPosts = tagMap.get(tag)
      if (!tagPosts) {
        tagPosts = []
        tagMap.set(tag, tagPosts)
      }
      tagPosts.push(post)
    })
  })

  return tagMap
}

export const getPostsGroupByTags = memoize(_getPostsGroupByTags)

/**
 * Get all tags sorted by post count
 *
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Array of tags sorted by popularity (most posts first)
 */
async function _getAllTags(lang?: Language) {
  const tagMap = await getPostsGroupByTags(lang)
  const tagsWithCount = Array.from(tagMap.entries())

  tagsWithCount.sort((a, b) => b[1].length - a[1].length)
  return tagsWithCount.map(([tag]) => tag)
}

export const getAllTags = memoize(_getAllTags)

/**
 * Tag with post count interface
 */
export interface TagWithCount {
  name: string
  count: number
}

/**
 * Get all tags with their post counts
 *
 * @param lang The language code to filter by
 * @returns Array of tags with counts, sorted by popularity
 */
async function _getTagsWithCounts(lang?: Language): Promise<TagWithCount[]> {
  const tagMap = await getPostsGroupByTags(lang)
  return Array.from(tagMap.entries())
    .map(([name, posts]) => ({ name, count: posts.length }))
    .sort((a, b) => b.count - a.count)
}

export const getTagsWithCounts = memoize(_getTagsWithCounts)

/**
 * Get all posts that contain a specific tag
 *
 * @param tag The tag name to filter posts by
 * @param lang The language code to filter by, defaults to site's default language
 * @returns Array of posts that contain the specified tag
 */
async function _getPostsByTag(tag: string, lang?: Language) {
  const tagMap = await getPostsGroupByTags(lang)
  return tagMap.get(tag) ?? []
}

export const getPostsByTag = memoize(_getPostsByTag)

async function _getTagSupportedLangsIndex(): Promise<Map<string, Language[]>> {
  const groups = await getPostGroups()
  const tagLangSets = new Map<string, Set<Language>>()

  for (const group of groups) {
    for (const locale of allLocales) {
      const tags = group.byLang[locale]?.data.tags
      if (!tags)
        continue
      for (const tag of tags) {
        let langs = tagLangSets.get(tag)
        if (!langs) {
          langs = new Set()
          tagLangSets.set(tag, langs)
        }
        langs.add(locale)
      }
    }
  }

  const index = new Map<string, Language[]>()
  for (const [tag, langs] of tagLangSets) {
    index.set(tag, allLocales.filter(locale => langs.has(locale)))
  }
  return index
}

const getTagSupportedLangsIndex = memoize(_getTagSupportedLangsIndex)

/**
 * Check which languages support a specific tag
 *
 * @param tag The tag name to check language support for
 * @returns Array of language codes that support the specified tag
 */
export async function getTagSupportedLangs(tag: string): Promise<Language[]> {
  const index = await getTagSupportedLangsIndex()
  return index.get(tag) ?? []
}

async function _getSciencePosts(): Promise<Post[]> {
  const allPosts = import.meta.env.DEV
    ? await getCollection(
        'posts',
        ({ data }: CollectionEntry<'posts'>) => import.meta.env.DEV || !data.draft,
      )
    : await getPublishedPosts()

  const sciencePosts = allPosts.filter(post => getPostCategory(post) === 'science')
  const enhancedPosts = await Promise.all(sciencePosts.map(addMetaToPost))
  return enhancedPosts.sort((a, b) => b.data.published.valueOf() - a.data.published.valueOf())
}

const getSciencePosts = memoize(_getSciencePosts)

/**
 * Get posts filtered by category (tech, life, or science)
 *
 * @param category The category to filter by ('tech', 'life', or 'science')
 * @param lang The language code to filter by, defaults to site's default language
 *             Note: Science category ignores language filtering and shows all posts
 * @returns Posts filtered by category (and language for non-science), sorted by date
 */
async function _getPostsByCategory(category: PostCategory, lang?: Language) {
  // Science category shows all posts regardless of language
  if (category === 'science') {
    return getSciencePosts()
  }

  // Tech and Life categories filter by language
  const posts = await getPosts(lang)
  return posts.filter(post => getPostCategory(post) === category)
}

export const getPostsByCategory = memoize(_getPostsByCategory)

/**
 * Category with post count interface
 */
export interface CategoryWithCount {
  name: PostCategory
  count: number
}

/**
 * Get all categories with their post counts
 */
async function _getCategoriesWithCounts(lang?: Language): Promise<CategoryWithCount[]> {
  const categories: PostCategory[] = ['tech', 'life', 'science']
  const results = await Promise.all(
    categories.map(async cat => ({
      name: cat,
      count: (await getPostsByCategory(cat, lang)).length,
    })),
  )
  return results.sort((a, b) => b.count - a.count)
}

export const getCategoriesWithCounts = memoize(_getCategoriesWithCounts)

interface CategorySupportedLangsIndex {
  system: Map<PostCategory, Language[]>
  user: Map<string, Language[]>
}

async function _getCategorySupportedLangsIndex(): Promise<CategorySupportedLangsIndex> {
  const [groups, publishedPosts] = await Promise.all([
    getPostGroups(),
    getPublishedPosts(),
  ])
  const systemLangSets = new Map<PostCategory, Set<Language>>()
  const userLangSets = new Map<string, Set<Language>>()

  for (const group of groups) {
    for (const locale of allLocales) {
      const post = group.byLang[locale]
      if (!post)
        continue

      const postCategory = getPostCategory(post)
      let sysLangs = systemLangSets.get(postCategory)
      if (!sysLangs) {
        sysLangs = new Set()
        systemLangSets.set(postCategory, sysLangs)
      }
      sysLangs.add(locale)

      const cats = post.data.categories || []
      const list = Array.isArray(cats) ? cats : [cats]
      for (const name of list) {
        let userLangs = userLangSets.get(name)
        if (!userLangs) {
          userLangs = new Set()
          userLangSets.set(name, userLangs)
        }
        userLangs.add(locale)
      }
    }
  }

  // Science category displays all published science posts across every locale
  if (publishedPosts.some(post => getPostCategory(post) === 'science')) {
    systemLangSets.set('science', new Set(allLocales))
  }

  const system = new Map<PostCategory, Language[]>()
  for (const [category, langs] of systemLangSets) {
    system.set(category, allLocales.filter(locale => langs.has(locale)))
  }

  const user = new Map<string, Language[]>()
  for (const [name, langs] of userLangSets) {
    user.set(name, allLocales.filter(locale => langs.has(locale)))
  }

  return { system, user }
}

const getCategorySupportedLangsIndex = memoize(_getCategorySupportedLangsIndex)

/**
 * Check which languages support a specific category
 *
 * @param category The category to check language support for
 * @returns Array of language codes that have posts in the specified category
 */
export async function getCategorySupportedLangs(category: PostCategory): Promise<Language[]> {
  const { system } = await getCategorySupportedLangsIndex()
  return system.get(category) ?? []
}

/**
 * User-defined category with post count interface
 * These are categories defined in post frontmatter, not computed categories
 */
export interface UserCategoryWithCount {
  name: string
  count: number
}

/**
 * Group posts by their user-defined categories (from frontmatter)
 *
 * @param lang The language code to filter by
 * @returns Map where keys are category names and values are arrays of posts
 */
async function _getPostsGroupByUserCategories(lang?: Language) {
  const posts = await getPosts(lang)
  const categoryMap = new Map<string, Post[]>()

  posts.forEach((post: Post) => {
    const categories = post.data.categories || []
    // Handle both string and array formats
    const categoryList = Array.isArray(categories) ? categories : [categories]

    categoryList.forEach((category: string) => {
      if (!category) return
      let categoryPosts = categoryMap.get(category)
      if (!categoryPosts) {
        categoryPosts = []
        categoryMap.set(category, categoryPosts)
      }
      categoryPosts.push(post)
    })
  })

  return categoryMap
}

export const getPostsGroupByUserCategories = memoize(_getPostsGroupByUserCategories)

/**
 * Get all user-defined categories with their post counts
 *
 * @param lang The language code to filter by
 * @returns Array of categories with counts, sorted by popularity
 */
async function _getUserCategoriesWithCounts(lang?: Language): Promise<UserCategoryWithCount[]> {
  const categoryMap = await getPostsGroupByUserCategories(lang)
  return Array.from(categoryMap.entries())
    .map(([name, posts]) => ({ name, count: posts.length }))
    .sort((a, b) => b.count - a.count)
}

export const getUserCategoriesWithCounts = memoize(_getUserCategoriesWithCounts)

/**
 * Get all posts that belong to a specific user-defined category
 *
 * @param category The category name to filter posts by
 * @param lang The language code to filter by
 * @returns Array of posts in the specified category
 */
async function _getPostsByUserCategory(category: string, lang?: Language) {
  const categoryMap = await getPostsGroupByUserCategories(lang)
  return categoryMap.get(category) ?? []
}

export const getPostsByUserCategory = memoize(_getPostsByUserCategory)

/**
 * Get all user-defined category names for a given language.
 *
 * Used by the `/categories/[cat]` route's `getStaticPaths` to enumerate
 * the per-name detail pages alongside the three system categories.
 *
 * @param lang Language to scope the enumeration to.
 * @returns The category names that appear in any post's frontmatter for
 *          this language. No counts, no sort — caller can layer those on.
 */
async function _getAllUserCategories(lang?: Language): Promise<string[]> {
  const map = await getPostsGroupByUserCategories(lang)
  return Array.from(map.keys())
}

export const getAllUserCategories = memoize(_getAllUserCategories)

/**
 * Check which languages have at least one post tagged with the given
 * user-defined category. Mirror of `getCategorySupportedLangs` for the
 * frontmatter-driven category surface.
 *
 * @param name The exact category name as it appears in frontmatter.
 * @returns Languages where this category resolves to ≥1 post.
 */
/**
 * Unified timeline entry — flattens the three built-in collections
 * (posts / notes / journals) into a single shape so a chronological
 * page can mix them without caring which collection an entry came
 * from. `kind` lets callers render a discriminator label.
 */
export interface TimelineEntry {
  kind: 'posts' | 'notes' | 'journals'
  slug: string
  title: string
  date: Date
  href: string
}

/**
 * Build a year → entries map across all three collections for the
 * given language. Within each year, entries are sorted by date desc;
 * years are returned newest-first. Drafts are excluded upstream by
 * the per-collection getters.
 */
async function _getTimelineByYear(lang?: Language): Promise<Map<number, TimelineEntry[]>> {
  const { getNotePath, getJournalPath, getPostPath } = await import('@/i18n/path')
  const langKey = lang ?? defaultLocale

  const [posts, notes, journals] = await Promise.all([
    getPosts(lang),
    getNotes(lang),
    getJournals(lang),
  ])

  const entries: TimelineEntry[] = [
    ...posts.map((p: Post): TimelineEntry => ({
      kind: 'posts',
      slug: getPostSlug(p),
      title: p.data.title,
      date: p.data.published,
      href: getPostPath(getPostSlug(p), langKey),
    })),
    ...notes.map((n: Note): TimelineEntry => ({
      kind: 'notes',
      slug: getNoteSlug(n),
      title: n.data.title,
      date: n.data.published,
      href: getNotePath(getNoteSlug(n), langKey),
    })),
    ...journals.map((j: Journal): TimelineEntry => ({
      kind: 'journals',
      slug: getJournalSlug(j),
      title: j.data.title,
      date: j.data.published,
      href: getJournalPath(getJournalSlug(j), langKey),
    })),
  ]

  const yearMap = new Map<number, TimelineEntry[]>()
  for (const entry of entries) {
    const year = entry.date.getFullYear()
    let bucket = yearMap.get(year)
    if (!bucket) {
      bucket = []
      yearMap.set(year, bucket)
    }
    bucket.push(entry)
  }

  for (const bucket of yearMap.values()) {
    bucket.sort((a, b) => b.date.valueOf() - a.date.valueOf())
  }

  return new Map([...yearMap.entries()].sort((a, b) => b[0] - a[0]))
}

export const getTimelineByYear = memoize(_getTimelineByYear)

export async function getUserCategorySupportedLangs(name: string): Promise<Language[]> {
  const { user } = await getCategorySupportedLangsIndex()
  return user.get(name) ?? []
}
