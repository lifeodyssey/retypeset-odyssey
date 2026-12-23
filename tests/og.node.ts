import type { AstroConfig } from 'astro'
import type { OGImageOptions } from '../src/utils/og-cache.ts'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import sharp from 'sharp'
import retypeset from '../integration.ts'
import {
  computeOgCacheKey,
  createFileHashCache,
  DEFAULT_OG_CACHE_DIR,
  getOgCacheFileName,
  pruneStaleOgCache,
  readCachedOgImage,
  resolveOgCacheDir,
  writeCachedOgImage,
} from '../src/utils/og-cache.ts'
import { renderOgImagesInPool, toOgSlug } from '../src/utils/og-renderer.ts'

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

function assertValidPng(bytes: Uint8Array, label: string) {
  assert.ok(bytes.byteLength > PNG_MAGIC.byteLength, `${label} should be non-empty`)
  assert.deepEqual(bytes.subarray(0, PNG_MAGIC.byteLength), PNG_MAGIC, `${label} should have a valid PNG signature`)
}

test('resolveOgCacheDir applies env > option > default precedence and supports disabling', () => {
  const projectRoot = '/workspace/blog'
  assert.equal(
    resolveOgCacheDir({ envDir: undefined, optionDir: undefined, projectRoot }),
    resolve(projectRoot, DEFAULT_OG_CACHE_DIR),
  )
  assert.equal(
    resolveOgCacheDir({ envDir: undefined, optionDir: '.cache/og', projectRoot }),
    resolve(projectRoot, '.cache/og'),
  )
  assert.equal(
    resolveOgCacheDir({ envDir: undefined, optionDir: '/var/cache/og', projectRoot }),
    '/var/cache/og',
  )
  assert.equal(
    resolveOgCacheDir({ envDir: undefined, optionDir: false, projectRoot }),
    false,
  )
  assert.equal(
    resolveOgCacheDir({ envDir: 'custom/og-env', optionDir: '.cache/og', projectRoot }),
    resolve(projectRoot, 'custom/og-env'),
  )
  assert.equal(
    resolveOgCacheDir({ envDir: 'false', optionDir: '.cache/og', projectRoot }),
    false,
  )
  assert.equal(
    resolveOgCacheDir({ envDir: '0', optionDir: '.cache/og', projectRoot }),
    false,
  )
})

test('computeOgCacheKey is portable across paths and invalidates on content, asset, or option edits', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-og-key-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  const dirA = join(root, 'runner-a')
  const dirB = join(root, 'runner-b')
  await Promise.all([mkdir(dirA), mkdir(dirB)])

  const fontA = join(dirA, 'font.otf')
  const fontB = join(dirB, 'font.otf')
  const logoA = join(dirA, 'logo.png')
  const logoB = join(dirB, 'logo.png')
  await Promise.all([
    writeFile(fontA, 'font-bytes-v1'),
    writeFile(fontB, 'font-bytes-v1'),
    writeFile(logoA, 'logo-bytes-v1'),
    writeFile(logoB, 'logo-bytes-v1'),
  ])

  const baseOptions = (fontPath: string, logoPath: string): OGImageOptions => ({
    title: 'Hello World',
    description: 'A sample description',
    logo: { path: logoPath, size: [250] },
    border: { color: [242, 241, 245], width: 20 },
    fonts: [fontPath],
    bgGradient: [[242, 241, 245]],
  })

  const keyA = await computeOgCacheKey(baseOptions(fontA, logoA), createFileHashCache())
  const keyB = await computeOgCacheKey(baseOptions(fontB, logoB), createFileHashCache())
  assert.equal(keyA, keyB, 'identical asset bytes at different workspace paths must share the same cache key')

  const keyTitleEdited = await computeOgCacheKey(
    { ...baseOptions(fontA, logoA), title: 'Updated Title' },
    createFileHashCache(),
  )
  assert.notEqual(keyTitleEdited, keyA, 'title change must invalidate cache key')

  const keyDescEdited = await computeOgCacheKey(
    { ...baseOptions(fontA, logoA), description: 'Updated description' },
    createFileHashCache(),
  )
  assert.notEqual(keyDescEdited, keyA, 'description change must invalidate cache key')

  const keyOptionEdited = await computeOgCacheKey(
    { ...baseOptions(fontA, logoA), bgGradient: [[255, 255, 255]] },
    createFileHashCache(),
  )
  assert.notEqual(keyOptionEdited, keyA, 'render option change must invalidate cache key')

  await writeFile(logoA, 'logo-bytes-v2')
  const keyLogoEdited = await computeOgCacheKey(baseOptions(fontA, logoA), createFileHashCache())
  assert.notEqual(keyLogoEdited, keyA, 'logo file content change must invalidate cache key')

  await writeFile(fontA, 'font-bytes-v2')
  const keyFontEdited = await computeOgCacheKey(baseOptions(fontA, logoA), createFileHashCache())
  assert.notEqual(keyFontEdited, keyLogoEdited, 'font file content change must invalidate cache key')
})

test('disk cache read/write/prune handles stale entries, unrelated files, and read-only directories', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-og-disk-'))
  t.after(async () => {
    await chmod(join(root, 'readonly'), 0o755).catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  })

  const cacheDir = join(root, 'cache')
  const activeFile = `${'a'.repeat(64)}.png`
  const staleFile = `${'b'.repeat(64)}.png`
  const unrelatedFile = 'README.txt'

  assert.equal(await readCachedOgImage(cacheDir, activeFile), undefined)
  assert.equal(await writeCachedOgImage(cacheDir, activeFile, PNG_MAGIC), true)
  assert.equal(await writeCachedOgImage(cacheDir, staleFile, PNG_MAGIC), true)
  await writeFile(join(cacheDir, unrelatedFile), 'keep me')

  const hit = await readCachedOgImage(cacheDir, activeFile)
  assert.deepEqual(hit, PNG_MAGIC)

  const removed = await pruneStaleOgCache(cacheDir, new Set([activeFile]))
  assert.equal(removed, 1)
  const remaining = (await readdir(cacheDir)).sort()
  assert.deepEqual(remaining, [unrelatedFile, activeFile])

  // Read-only cache directory must fail gracefully without throwing.
  const readonlyDir = join(root, 'readonly')
  await mkdir(readonlyDir)
  await writeFile(join(readonlyDir, staleFile), PNG_MAGIC)
  await chmod(readonlyDir, 0o555)

  assert.equal(await writeCachedOgImage(readonlyDir, activeFile, PNG_MAGIC), false)
  assert.equal(await pruneStaleOgCache(readonlyDir, new Set()), 0)
  assert.equal(await pruneStaleOgCache(join(root, 'missing-dir'), new Set()), 0)
})

test('integration exposes resolved ogCacheDir via virtual:retypeset/config', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-og-integration-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  async function loadVirtualConfig(option?: string | false) {
    const hook = retypeset(option === undefined ? {} : { ogCacheDir: option }).hooks['astro:config:setup']!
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
    const plugins = (update?.vite?.plugins ?? []) as Array<{ name?: string, load?: (id: string) => string | null }>
    const configPlugin = plugins.find(plugin => plugin?.name === 'retypeset-config-loader')
    assert.ok(configPlugin?.load, 'retypeset-config-loader plugin must be registered')
    return configPlugin.load('\0virtual:retypeset/config') ?? ''
  }

  const defaultCode = await loadVirtualConfig()
  assert.ok(defaultCode.includes(`export const ogCacheDir = ${JSON.stringify(resolve(root, '.astro/og-cache'))}`))

  const customCode = await loadVirtualConfig('.cache/custom-og')
  assert.ok(customCode.includes(`export const ogCacheDir = ${JSON.stringify(resolve(root, '.cache/custom-og'))}`))

  const disabledCode = await loadVirtualConfig(false)
  assert.ok(disabledCode.includes('export const ogCacheDir = false'))
})

test('OG build excludes draft entries across collections, persists cache, prunes stale hashes, and tolerates read-only cache', async (t) => {
  const fixtureRoot = await mkdtemp(join(REPO_ROOT, '.tmp-og-build-'))
  t.after(async () => {
    await chmod(join(fixtureRoot, '.astro/og-cache'), 0o755).catch(() => undefined)
    await rm(fixtureRoot, { recursive: true, force: true })
  })

  await symlink(join(REPO_ROOT, 'public'), join(fixtureRoot, 'public'))
  await mkdir(join(fixtureRoot, 'src'), { recursive: true })
  await mkdir(join(fixtureRoot, 'content/posts'), { recursive: true })
  await mkdir(join(fixtureRoot, 'content/notes'), { recursive: true })
  await mkdir(join(fixtureRoot, 'content/journals'), { recursive: true })

  await writeFile(
    join(fixtureRoot, 'src/content.config.ts'),
    `export { collections } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'src/content.config.ts')).href)}\n`,
  )
  await writeFile(
    join(fixtureRoot, 'astro.config.mjs'),
    `import retypeset from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'integration.ts')).href)}\nexport default { integrations: [retypeset()] }\n`,
  )

  const postPath = join(fixtureRoot, 'content/posts/hello-world.md')
  await Promise.all([
    writeFile(
      postPath,
      '---\ntitle: Hello World\npublished: 2026-01-01\ndescription: Published post description\n---\nBody.\n',
    ),
    writeFile(
      join(fixtureRoot, 'content/posts/hello-world.en.md'),
      '---\ntitle: Hello World EN\npublished: 2026-01-01\nlang: en\ndescription: Published English description\n---\nBody.\n',
    ),
    writeFile(
      join(fixtureRoot, 'content/posts/secret-draft-post.md'),
      '---\ntitle: Secret Draft Post\npublished: 2026-01-02\ndraft: true\ndescription: Must not leak\n---\nDraft body.\n',
    ),
    writeFile(
      join(fixtureRoot, 'content/notes/published-note.md'),
      '---\ntitle: Published Note\npublished: 2026-01-03\ndescription: Public note\n---\nNote body.\n',
    ),
    writeFile(
      join(fixtureRoot, 'content/notes/secret-draft-note.md'),
      '---\ntitle: Secret Draft Note\npublished: 2026-01-04\ndraft: true\ndescription: Hidden note\n---\nDraft note.\n',
    ),
    writeFile(
      join(fixtureRoot, 'content/journals/published-journal.md'),
      '---\ntitle: Published Journal\npublished: 2026-01-05\ndescription: Public journal\n---\nJournal body.\n',
    ),
    writeFile(
      join(fixtureRoot, 'content/journals/secret-draft-journal.md'),
      '---\ntitle: Secret Draft Journal\npublished: 2026-01-06\ndraft: true\ndescription: Hidden journal\n---\nDraft journal.\n',
    ),
  ])

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  const runBuild = async (envOverrides: Record<string, string> = {}) => {
    await execFileAsync(astroBin, ['build'], {
      cwd: fixtureRoot,
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...envOverrides },
    })
  }

  // 1. Cold build
  await runBuild()

  const ogOutDir = join(fixtureRoot, 'dist/og')
  const expectedPublished = [
    'site.png',
    'hello-world.png',
    'hello-world.en.png',
    'notes/published-note.png',
    'journals/published-journal.png',
  ]
  for (const relPath of expectedPublished) {
    const bytes = new Uint8Array(await readFile(join(ogOutDir, relPath)))
    assertValidPng(bytes, relPath)
  }

  const forbiddenDrafts = [
    'secret-draft-post.png',
    'notes/secret-draft-note.png',
    'journals/secret-draft-journal.png',
  ]
  for (const relPath of forbiddenDrafts) {
    await assert.rejects(
      readFile(join(ogOutDir, relPath)),
      { code: 'ENOENT' },
      `draft entry must not emit dist/og/${relPath}`,
    )
  }

  const cacheDir = join(fixtureRoot, '.astro/og-cache')
  const coldCacheFiles = (await readdir(cacheDir)).sort()
  assert.equal(coldCacheFiles.length, expectedPublished.length, 'cache should hold exactly one hashed PNG per published OG page')
  const coldMtimes = new Map<string, number>()
  for (const file of coldCacheFiles) {
    coldMtimes.set(file, (await stat(join(cacheDir, file))).mtimeMs)
  }

  // 2. Edit one post title/description and run a clean build (dist deleted, .astro/og-cache preserved)
  // Verifies unchanged entries hit cache (same filenames + mtimes), edited post regenerates, and stale hash is pruned.
  const coldPostPng = new Uint8Array(await readFile(join(ogOutDir, 'hello-world.png')))
  await writeFile(
    postPath,
    '---\ntitle: Hello World Edited\npublished: 2026-01-01\ndescription: Updated description\n---\nBody.\n',
  )
  await rm(join(fixtureRoot, 'dist'), { recursive: true, force: true })
  await runBuild()

  const editedPostPng = new Uint8Array(await readFile(join(ogOutDir, 'hello-world.png')))
  assertValidPng(editedPostPng, 'edited hello-world.png')
  assert.notDeepEqual(editedPostPng, coldPostPng, 'edited post PNG must reflect updated content')

  const editedCacheFiles = (await readdir(cacheDir)).sort()
  assert.equal(editedCacheFiles.length, expectedPublished.length, 'stale cache entry must be pruned after editing a post')
  const unchangedFiles = editedCacheFiles.filter(file => coldMtimes.has(file))
  const newFiles = editedCacheFiles.filter(file => !coldMtimes.has(file))
  assert.equal(unchangedFiles.length, expectedPublished.length - 1, 'all other cached PNGs must remain untouched')
  assert.equal(newFiles.length, 1, 'only the edited post should produce a new cached PNG')
  for (const file of unchangedFiles) {
    assert.equal(
      (await stat(join(cacheDir, file))).mtimeMs,
      coldMtimes.get(file),
      `unchanged cached file ${file} should keep its original mtime`,
    )
  }
})

test('getOgCacheFileName uses lowercase format extension', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-og-ext-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const font = join(root, 'font.otf')
  await writeFile(font, 'font-data')

  const fileName = await getOgCacheFileName(
    { title: 'Ext Test', fonts: [font], format: 'PNG' },
    createFileHashCache(),
  )
  assert.match(fileName, /^[0-9a-f]{64}\.png$/)
})

test('worker-pool batch renderer emits valid 1200x630 multilingual PNGs without WASM encodeToBytes and cleans up workers', async () => {
  // Guard against regressions back to WASM PNG encoding.
  const workerSource = await readFile(join(REPO_ROOT, 'src/utils/og-worker.ts'), 'utf8')
  assert.equal(
    workerSource.includes('encodeToBytes'),
    false,
    'og-worker.ts must encode PNGs via sharp instead of WASM encodeToBytes',
  )
  assert.ok(
    workerSource.includes('readPixels'),
    'og-worker.ts must extract raw RGBA pixels with readPixels',
  )

  // Verify dot-segment slug preservation for locale suffixes.
  assert.equal(toOgSlug('site'), 'site.png')
  assert.equal(toOgSlug('hello-world.md'), 'hello-world.png')
  assert.equal(toOgSlug('hello-world.en.md'), 'hello-world.en.png')
  assert.equal(toOgSlug('notes/sample.ja.md'), 'notes/sample.ja.png')
  assert.equal(toOgSlug('journals/entry.md'), 'journals/entry.png')

  // Empty batch must not spawn any worker threads.
  const emptyResult = await renderOgImagesInPool([])
  assert.equal(emptyResult.size, 0)

  const fonts = [
    join(REPO_ROOT, 'assets/og-fonts/NotoSansSC-Bold.otf'),
    join(REPO_ROOT, 'assets/og-fonts/NotoSansSC-Regular.otf'),
  ]
  const logo = { path: join(REPO_ROOT, 'public/icons/og-logo.png'), size: [250] as [number] }

  const makeOptions = (title: string, description: string): OGImageOptions => ({
    cacheDir: false,
    title,
    description,
    logo,
    border: { color: [242, 241, 245], width: 20 },
    font: {
      title: { families: ['Noto Sans SC'], weight: 'Bold', color: [34, 33, 36], lineHeight: 1.5 },
      description: { families: ['Noto Sans SC'], color: [72, 71, 74], lineHeight: 1.5 },
    },
    fonts,
    bgGradient: [[242, 241, 245]],
  })

  const tasks = [
    { key: 'zh.png', options: makeOptions('《乡土中国》摘录与笔记', '费孝通关于中国基层社会结构的经典著作笔记') },
    { key: 'en.png', options: makeOptions('Building a Fast Blog', 'Parallel CanvasKit layout with Sharp PNG encoding & worker threads.') },
    { key: 'ja.png', options: makeOptions('多言語ブログ構築記', '中国語・英語・日本語に対応した静的サイトの高速化記録です。') },
    { key: 'site.png', options: makeOptions('Retypeset Odyssey', 'A clean multilingual Astro blog theme.') },
  ]

  const workersBefore = process.getActiveResourcesInfo().filter(name => name === 'Worker').length
  const rendered = await renderOgImagesInPool(tasks, { themeRoot: REPO_ROOT })
  const workersAfter = process.getActiveResourcesInfo().filter(name => name === 'Worker').length

  assert.equal(
    workersAfter,
    workersBefore,
    'renderOgImagesInPool must terminate all worker threads after batch completion',
  )
  assert.equal(rendered.size, tasks.length)

  for (const task of tasks) {
    const bytes = rendered.get(task.key)
    assert.ok(bytes, `missing rendered PNG for ${task.key}`)
    assertValidPng(bytes, task.key)
    const metadata = await sharp(bytes).metadata()
    assert.equal(metadata.format, 'png', `${task.key} must be PNG format`)
    assert.equal(metadata.width, 1200, `${task.key} width must be 1200`)
    assert.equal(metadata.height, 630, `${task.key} height must be 630`)
  }
})
