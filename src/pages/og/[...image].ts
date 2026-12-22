import type { APIRoute } from 'astro'
import type { CollectionEntry } from 'astro:content'
import type { OGImageOptions } from '@/utils/og-cache'
import { stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { getCollection } from 'astro:content'
import { ogCacheDir as configuredOgCacheDir, themeRoot as configuredThemeRoot, themeConfig } from '@/config'
import { getJournalDescription, getNoteDescription, getPostDescription } from '@/utils/description'
import {
  createFileHashCache,
  getOgCacheFileName,
  pruneStaleOgCache,
  readCachedOgImage,
  resolveOgCacheDir,
  writeCachedOgImage,
} from '@/utils/og-cache'
import { renderOgImage, renderOgImagesInPool, toOgSlug } from '@/utils/og-renderer'

// Resolve font paths from the theme package root (provided by the integration's
// virtual config, with createRequire and cwd fallbacks). Works in installed-package
// mode, relative-import consumer fixtures, and standalone mode.
const themeRequire = createRequire(import.meta.url)
let themeRoot = configuredThemeRoot
if (!themeRoot) {
  try {
    themeRoot = dirname(themeRequire.resolve('retypeset-odyssey/package.json'))
  }
  catch {
    // Fallback: theme IS the project root (template/standalone use case)
    themeRoot = process.cwd()
  }
}
const FONT_BOLD = join(themeRoot, 'assets/og-fonts/NotoSansSC-Bold.otf')
const FONT_REGULAR = join(themeRoot, 'assets/og-fonts/NotoSansSC-Regular.otf')
const OG_LOGO = join(themeRoot, 'public/icons/og-logo.png')

// eslint-disable-next-line antfu/no-top-level-await
const posts = await getCollection(
  'posts',
  ({ data }: CollectionEntry<'posts'>) => !data.draft,
)
let notes: CollectionEntry<'notes'>[] = []
try {
  // eslint-disable-next-line antfu/no-top-level-await
  notes = await getCollection(
    'notes',
    ({ data }: CollectionEntry<'notes'>) => !data.draft,
  )
}
catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  if (!message.includes('The collection "notes" does not exist') && !message.includes('The collection "notes" is empty')) {
    throw error
  }
}

let journals: CollectionEntry<'journals'>[] = []
try {
  // eslint-disable-next-line antfu/no-top-level-await
  journals = await getCollection(
    'journals',
    ({ data }: CollectionEntry<'journals'>) => !data.draft,
  )
}
catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  if (!message.includes('The collection "journals" does not exist') && !message.includes('The collection "journals" is empty')) {
    throw error
  }
}

// Create slug-to-metadata lookup object for blog posts
interface OGPage {
  title: string
  description: string
}

const pages = Object.fromEntries([
  [
    'site',
    {
      title: themeConfig.site.title,
      description: themeConfig.site.description,
    },
  ],
  // Keys carry a trailing `.md`: toOgSlug strips the last dot-segment of
  // each key as if it were a file extension, so a bare `foo.en` would collapse
  // into `foo.png` and collide with the zh entry. With `.md` appended it strips
  // `.md` and emits `foo.en.png`, matching the URL Head.astro builds.
  ...posts.map((post: CollectionEntry<'posts'>) => [
    `${post.id}.md`,
    {
      title: post.data.title,
      description: getPostDescription(post, 'og'),
    },
  ]),
  ...notes.map((note: CollectionEntry<'notes'>) => [
    `notes/${note.id}.md`,
    {
      title: note.data.title,
      description: getNoteDescription(note, 'og'),
    },
  ]),
  ...journals.map((journal: CollectionEntry<'journals'>) => [
    `journals/${journal.id}.md`,
    {
      title: journal.data.title,
      description: getJournalDescription(journal, 'og'),
    },
  ]),
]) as Record<string, OGPage>

function buildOgImageOptions(page: OGPage): OGImageOptions {
  return {
    cacheDir: false,
    title: page.title,
    description: page.description,
    logo: {
      path: OG_LOGO,
      size: [250],
    },
    border: {
      color: [242, 241, 245],
      width: 20,
    },
    font: {
      title: {
        families: ['Noto Sans SC'],
        weight: 'Bold',
        color: [34, 33, 36],
        lineHeight: 1.5,
      },
      description: {
        families: ['Noto Sans SC'],
        color: [72, 71, 74],
        lineHeight: 1.5,
      },
    },
    fonts: [FONT_BOLD, FONT_REGULAR],
    bgGradient: [[242, 241, 245]],
  }
}

const hashFile = createFileHashCache()
const renderedImages = new Map<string, Uint8Array>()

interface OGStaticProps {
  imageOptions: OGImageOptions
  cacheFileName: string
}

async function hasCachedOgImage(cacheDir: string, fileName: string): Promise<boolean> {
  try {
    const info = await stat(join(cacheDir, fileName))
    return info.isFile() && info.size > 0
  }
  catch {
    return false
  }
}

export async function getStaticPaths() {
  const cacheDir = resolveOgCacheDir({ optionDir: configuredOgCacheDir })
  renderedImages.clear()

  const entries = await Promise.all(
    Object.entries(pages).map(async ([pageKey, page]) => {
      const imageOptions = buildOgImageOptions(page)
      const slug = toOgSlug(pageKey, imageOptions.format)
      const cacheFileName = await getOgCacheFileName(imageOptions, hashFile)
      return { slug, imageOptions, cacheFileName }
    }),
  )

  if (cacheDir) {
    const activeFiles = new Set(entries.map(entry => entry.cacheFileName))
    await pruneStaleOgCache(cacheDir, activeFiles)
  }

  // Deduplicate misses by content-hashed filename so identical cards render once.
  const uniqueEntries = new Map<string, OGImageOptions>()
  for (const entry of entries) {
    if (!uniqueEntries.has(entry.cacheFileName)) {
      uniqueEntries.set(entry.cacheFileName, entry.imageOptions)
    }
  }

  const misses: Array<{ key: string, options: OGImageOptions }> = []
  if (cacheDir) {
    const cacheChecks = await Promise.all(
      Array.from(uniqueEntries.entries(), async ([fileName, imageOptions]) => ({
        fileName,
        imageOptions,
        hit: await hasCachedOgImage(cacheDir, fileName),
      })),
    )
    for (const item of cacheChecks) {
      if (!item.hit) {
        misses.push({ key: item.fileName, options: item.imageOptions })
      }
    }
  }
  else {
    for (const [fileName, imageOptions] of uniqueEntries.entries()) {
      misses.push({ key: fileName, options: imageOptions })
    }
  }

  if (misses.length > 0) {
    const rendered = await renderOgImagesInPool(misses, { themeRoot })
    await Promise.all(
      Array.from(rendered.entries(), async ([fileName, bytes]) => {
        if (cacheDir) {
          const written = await writeCachedOgImage(cacheDir, fileName, bytes)
          if (!written) {
            renderedImages.set(fileName, bytes)
          }
        }
        else {
          renderedImages.set(fileName, bytes)
        }
      }),
    )
  }

  return entries.map(({ slug, imageOptions, cacheFileName }) => ({
    params: { image: slug },
    props: { imageOptions, cacheFileName } satisfies OGStaticProps,
  }))
}

export const GET: APIRoute = async ({ props }) => {
  const { imageOptions, cacheFileName } = props as Partial<OGStaticProps>
  if (!imageOptions) {
    return new Response('Not Found', { status: 404 })
  }

  const cacheDir = resolveOgCacheDir({ optionDir: configuredOgCacheDir })
  const fileName = cacheFileName ?? await getOgCacheFileName(imageOptions, hashFile)

  const inMemory = renderedImages.get(fileName)
  if (inMemory) {
    return new Response(new Uint8Array(inMemory), {
      headers: { 'Content-Type': 'image/png' },
    })
  }

  if (cacheDir) {
    const cached = await readCachedOgImage(cacheDir, fileName)
    if (cached) {
      return new Response(new Uint8Array(cached), {
        headers: { 'Content-Type': 'image/png' },
      })
    }
  }

  const bytes = await renderOgImage(imageOptions, { themeRoot })
  if (cacheDir) {
    await writeCachedOgImage(cacheDir, fileName, bytes)
  }
  return new Response(new Uint8Array(bytes), {
    headers: { 'Content-Type': 'image/png' },
  })
}
