import type { AstroConfig } from 'astro'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import retypeset from '../integration.ts'
import {
  collectReferencedFeedImages,
  generateFeedImagesVirtualModule,
} from '../src/utils/feed-images.ts'

const execFileAsync = promisify(execFile)
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))

// Distinct minimal valid 1x1 PNG images so Astro's content-hashed asset pipeline
// does not deduplicate separate fixture files into a single output file.
const TINY_PNG_RED = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const TINY_PNG_GREEN = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const TINY_PNG_BLUE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==',
  'base64',
)
const TINY_PNG = TINY_PNG_RED

test('collectReferencedFeedImages returns empty manifest when posts only use external URLs', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-feed-empty-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts/legacy.assets'), { recursive: true })
  await writeFile(join(root, 'content/posts/legacy.assets/unused.png'), TINY_PNG)
  await writeFile(
    join(root, 'content/posts/recent.md'),
    [
      '---',
      'title: External Images Only',
      'published: 2026-02-01',
      '---',
      '![remote](https://img.zhenjia.dev/example.png)',
      '<img src="https://img.zhenjia.dev/another.webp" alt="remote" />',
      '![root](/icons/og-logo.png)',
    ].join('\n'),
  )

  const entries = collectReferencedFeedImages({
    projectRoot: root,
    allLocales: ['zh', 'en', 'ja'],
    defaultLocale: 'zh',
  })
  assert.deepEqual(entries, [])

  const code = generateFeedImagesVirtualModule({
    projectRoot: root,
    allLocales: ['zh', 'en', 'ja'],
    defaultLocale: 'zh',
  })
  assert.ok(code.includes('export const feedImages = {}'))
})

test('collectReferencedFeedImages respects draft filtering, top-25 per-locale limit, base-language inference, and syntax types', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-feed-rules-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts/_images'), { recursive: true })
  await mkdir(join(root, 'content/posts/shared'), { recursive: true })
  await mkdir(join(root, 'content/posts/sub'), { recursive: true })

  // Create images
  await Promise.all([
    writeFile(join(root, 'content/posts/recent-md.png'), TINY_PNG),
    writeFile(join(root, 'content/posts/_images/recent-html.webp'), TINY_PNG),
    writeFile(join(root, 'content/posts/shared/recent-parent.jpg'), TINY_PNG),
    writeFile(join(root, 'content/posts/en-only.gif'), TINY_PNG),
    writeFile(join(root, 'content/posts/draft-img.png'), TINY_PNG),
    writeFile(join(root, 'content/posts/untitled-img.png'), TINY_PNG),
    writeFile(join(root, 'content/posts/older-26th.png'), TINY_PNG),
    writeFile(join(root, 'content/posts/code-block.png'), TINY_PNG),
    writeFile(join(root, 'content/posts/commented.png'), TINY_PNG),
    writeFile(join(root, 'content/posts/unsupported.svg'), '<svg></svg>'),
  ])

  // 1. Draft post (must be ignored)
  await writeFile(
    join(root, 'content/posts/draft-post.md'),
    '---\ntitle: Draft\npublished: 2026-12-01\ndraft: true\n---\n![](./draft-img.png)\n',
  )

  // 2. Untitled post (treated as draft, must be ignored)
  await writeFile(
    join(root, 'content/posts/untitled-post.md'),
    '---\npublished: 2026-12-02\n---\n![](./untitled-img.png)\n',
  )

  // 3. Recent post #1 in zh (base entry) with markdown, HTML img, ../, _images/, code block, comment, svg
  await writeFile(
    join(root, 'content/posts/post-01.md'),
    [
      '---',
      'title: Post 1',
      'published: 2026-06-30',
      '---',
      '![md](./recent-md.png)',
      '<img src="_images/recent-html.webp" alt="html" />',
      '![parent](../shared/recent-parent.jpg)',
      '![svg](./unsupported.svg)',
      '```md',
      '![in-code](./code-block.png)',
      '```',
      '<!-- ![in-comment](./commented.png) -->',
    ].join('\n'),
  )

  // 4. Fill posts #2..#25 in zh (dated 2026-06-02..2026-06-25)
  for (let i = 2; i <= 25; i++) {
    const day = String(i).padStart(2, '0')
    await writeFile(
      join(root, `content/posts/post-${day}.md`),
      `---\ntitle: Post ${i}\npublished: 2026-06-${day}\n---\nPlain text.\n`,
    )
  }

  // 5. Post #26 in zh (older than top 25, must be excluded)
  await writeFile(
    join(root, 'content/posts/post-26-old.md'),
    '---\ntitle: Old Post 26\npublished: 2025-01-01\n---\n![](./older-26th.png)\n',
  )

  // 6. Post with explicit zh translation and base entry (base entry inferred as en!)
  await writeFile(
    join(root, 'content/posts/bilingual.zh.md'),
    '---\ntitle: Bilingual ZH\nlang: zh\npublished: 2025-02-01\n---\nNo image.\n',
  )
  await writeFile(
    join(root, 'content/posts/bilingual.md'),
    '---\ntitle: Bilingual EN Base\npublished: 2025-02-01\n---\n![](./en-only.gif)\n',
  )

  const entries = collectReferencedFeedImages({
    projectRoot: root,
    allLocales: ['zh', 'en', 'ja'],
    defaultLocale: 'zh',
  })

  assert.deepEqual(
    entries.map(e => e.key),
    [
      '/content/posts/_images/recent-html.webp',
      '/content/posts/en-only.gif',
      '/content/posts/recent-md.png',
      '/content/posts/shared/recent-parent.jpg',
    ],
  )
})

test('collectReferencedFeedImages blocks path traversal and symlinks escaping content/posts/', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-feed-traversal-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts/_images'), { recursive: true })
  await writeFile(join(root, 'content/outside.png'), TINY_PNG)
  await writeFile(join(root, 'secret.png'), TINY_PNG)
  await symlink(join(root, 'content/outside.png'), join(root, 'content/posts/escape-link.png'))

  await writeFile(
    join(root, 'content/posts/traversal.md'),
    [
      '---',
      'title: Traversal Test',
      'published: 2026-06-01',
      '---',
      '![a](./../outside.png)',
      '![b](_images/../../outside.png)',
      '![c](./../../secret.png)',
      '![d](../outside.png)',
      '![e](./escape-link.png)',
    ].join('\n'),
  )

  const entries = collectReferencedFeedImages({
    projectRoot: root,
    allLocales: ['zh', 'en', 'ja'],
    defaultLocale: 'zh',
  })
  assert.deepEqual(entries, [])
})

test('integration plugin resolves virtual:retypeset/feed-images and invalidates on dev edits', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-feed-plugin-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts'), { recursive: true })
  await writeFile(join(root, 'content/posts/diagram.png'), TINY_PNG)
  const postFile = join(root, 'content/posts/dev-post.md')
  await writeFile(
    postFile,
    '---\ntitle: Dev Post\npublished: 2026-06-01\n---\nNo images yet.\n',
  )

  const hook = retypeset().hooks['astro:config:setup']!
  type HookContext = Parameters<typeof hook>[0]
  const config = { root: pathToFileURL(`${root}/`) } as AstroConfig
  let update: Parameters<HookContext['updateConfig']>[0] | undefined

  const context: Pick<HookContext, 'config' | 'injectRoute' | 'updateConfig'> = {
    config,
    injectRoute() {},
    updateConfig(value) {
      update = value
      return config
    },
  }
  await hook(context as HookContext)

  const plugins = (update?.vite?.plugins ?? []) as Array<{
    name?: string
    resolveId?: (id: string) => string | null
    load?: (id: string) => string | null
    configureServer?: (server: unknown) => void
  }>
  const plugin = plugins.find(p => p?.name === 'retypeset-config-loader')
  assert.ok(plugin?.resolveId && plugin?.load && plugin?.configureServer)

  const resolvedId = plugin.resolveId('virtual:retypeset/feed-images')
  assert.equal(resolvedId, '\0virtual:retypeset/feed-images')

  // Initial load: no local images referenced
  const initialCode = plugin.load(resolvedId!) ?? ''
  assert.ok(initialCode.includes('export const feedImages = {}'))

  // Simulate Vite dev server watcher
  const listeners = new Map<string, Array<(filePath: string) => void>>()
  const invalidated: unknown[] = []
  const fakeModule = { id: resolvedId }
  const fakeServer = {
    watcher: {
      add() {},
      on(event: string, cb: (filePath: string) => void) {
        const list = listeners.get(event) ?? []
        list.push(cb)
        listeners.set(event, list)
      },
    },
    moduleGraph: {
      getModuleById(id: string) {
        return id === resolvedId ? fakeModule : null
      },
      invalidateModule(mod: unknown) {
        invalidated.push(mod)
      },
    },
  }
  plugin.configureServer(fakeServer)

  // Edit post to add a local image reference and fire watcher change event
  await writeFile(
    postFile,
    '---\ntitle: Dev Post\npublished: 2026-06-01\n---\n![diagram](./diagram.png)\n',
  )
  for (const cb of listeners.get('change') ?? []) {
    cb(postFile)
  }

  assert.equal(invalidated.length, 1)
  assert.equal(invalidated[0], fakeModule)

  const updatedCode = plugin.load(resolvedId!) ?? ''
  assert.ok(updatedCode.includes('"/content/posts/diagram.png"'))
  assert.ok(updatedCode.includes(JSON.stringify(resolve(root, 'content/posts/diagram.png').replace(/\\/g, '/'))))
})

test('Astro fixture build emits only referenced feed images into dist/_astro/ and rewrites rss.xml and atom.xml', async (t) => {
  const fixtureRoot = await mkdtemp(join(REPO_ROOT, '.tmp-feed-images-build-'))
  t.after(() => rm(fixtureRoot, { recursive: true, force: true }))

  await symlink(join(REPO_ROOT, 'public'), join(fixtureRoot, 'public'))
  await mkdir(join(fixtureRoot, 'src'), { recursive: true })
  await mkdir(join(fixtureRoot, 'content/posts/_images'), { recursive: true })
  await mkdir(join(fixtureRoot, 'content/notes'), { recursive: true })
  await mkdir(join(fixtureRoot, 'content/journals'), { recursive: true })

  await writeFile(
    join(fixtureRoot, 'src/content.config.ts'),
    `export { collections } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'src/content.config.ts')).href)}\n`,
  )
  await writeFile(
    join(fixtureRoot, 'astro.config.mjs'),
    `import retypeset from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'integration.ts')).href)}\nexport default { integrations: [retypeset({ ogCacheDir: false })] }\n`,
  )

  // Referenced local images and an unreferenced sibling image (all with distinct bytes)
  await Promise.all([
    writeFile(join(fixtureRoot, 'content/posts/referenced-diagram.png'), TINY_PNG_RED),
    writeFile(join(fixtureRoot, 'content/posts/_images/referenced-photo.png'), TINY_PNG_GREEN),
    writeFile(join(fixtureRoot, 'content/posts/unreferenced-sibling.png'), TINY_PNG_BLUE),
  ])

  // Recent post referencing two local images
  await writeFile(
    join(fixtureRoot, 'content/posts/recent-with-image.md'),
    [
      '---',
      'title: Recent Post With Local Images',
      'published: 2026-06-30',
      'description: Fixture post testing feed image bundling',
      '---',
      'Here is a diagram: ![Diagram](./referenced-diagram.png)',
      '',
      'Here is a photo: ![Photo](_images/referenced-photo.png)',
    ].join('\n'),
  )

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  await execFileAsync(astroBin, ['build'], {
    cwd: fixtureRoot,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  })

  const astroDir = join(fixtureRoot, 'dist/_astro')
  const astroFiles = await readdir(astroDir)
  const emittedImages = astroFiles.filter(file => /\.(?:jpeg|jpg|png|gif|webp)$/i.test(file))

  assert.ok(
    emittedImages.some(file => file.includes('referenced-diagram')),
    `expected referenced-diagram in dist/_astro/, got: ${emittedImages.join(', ')}`,
  )
  assert.ok(
    emittedImages.some(file => file.includes('referenced-photo')),
    `expected referenced-photo in dist/_astro/, got: ${emittedImages.join(', ')}`,
  )
  assert.equal(
    emittedImages.some(file => file.includes('unreferenced-sibling')),
    false,
    `unreferenced-sibling must NOT be emitted into dist/_astro/, got: ${emittedImages.join(', ')}`,
  )

  // Verify rss.xml and atom.xml rewrite referenced local images to absolute optimized URLs
  for (const feedFile of ['dist/rss.xml', 'dist/atom.xml']) {
    const xml = await readFile(join(fixtureRoot, feedFile), 'utf8')
    assert.match(
      xml,
      /https?:\/\/[^"'\s<>]+\/_astro\/referenced-diagram\.[^"'\s<>]+/,
      `${feedFile} must rewrite ./referenced-diagram.png to an absolute _astro URL`,
    )
    assert.match(
      xml,
      /https?:\/\/[^"'\s<>]+\/_astro\/referenced-photo\.[^"'\s<>]+/,
      `${feedFile} must rewrite _images/referenced-photo.png to an absolute _astro URL`,
    )
    assert.doesNotMatch(
      xml,
      /src="\.\/referenced-diagram\.png"/,
      `${feedFile} must not leave raw relative ./referenced-diagram.png src`,
    )
  }
})
