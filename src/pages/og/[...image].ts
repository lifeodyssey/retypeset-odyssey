import type { OGImageOptions } from 'astro-og-canvas'
import type { CollectionEntry } from 'astro:content'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { OGImageRoute } from 'astro-og-canvas'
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
  // Keys carry a trailing `.md`: astro-og-canvas strips the last dot-segment of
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

// Configure Open Graph image generation route
// eslint-disable-next-line antfu/no-top-level-await
const ogRoute = await OGImageRoute({
  pages,
  getImageOptions: (_path, page) => ({
    // Disable astro-og-canvas's ephemeral node_modules cache; this route
    // manages a persistent content-hashed cache outside node_modules.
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
  }),
})

const hashFile = createFileHashCache()

export async function getStaticPaths(
  context: Parameters<typeof ogRoute.getStaticPaths>[0],
) {
  const staticPaths = await ogRoute.getStaticPaths(context)
  const cacheDir = resolveOgCacheDir({ optionDir: configuredOgCacheDir })

  if (cacheDir) {
    const activeFiles = new Set(
      (
        await Promise.all(
          staticPaths.map(({ props }) => {
            const imageOptions = props?.imageOptions as OGImageOptions | undefined
            return imageOptions ? getOgCacheFileName(imageOptions, hashFile) : undefined
          }),
        )
      ).filter((fileName): fileName is string => Boolean(fileName)),
    )
    await pruneStaleOgCache(cacheDir, activeFiles)
  }

  return staticPaths
}

export async function GET(
  context: Parameters<typeof ogRoute.GET>[0],
) {
  const cacheDir = resolveOgCacheDir({ optionDir: configuredOgCacheDir })
  const imageOptions = context.props?.imageOptions as OGImageOptions | undefined
  if (!cacheDir || !imageOptions) {
    return ogRoute.GET(context)
  }

  const fileName = await getOgCacheFileName(imageOptions, hashFile)
  const cached = await readCachedOgImage(cacheDir, fileName)
  if (cached) {
    return new Response(new Uint8Array(cached), {
      headers: { 'Content-Type': 'image/png' },
    })
  }

  const response = await ogRoute.GET(context)
  const bytes = new Uint8Array(await response.arrayBuffer())
  await writeCachedOgImage(cacheDir, fileName, bytes)
  return new Response(bytes, {
    status: response.status,
    headers: { 'Content-Type': 'image/png' },
  })
}
