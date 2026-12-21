import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

const REPO_ROOT = new URL('..', import.meta.url)

test('MediaEmbed.astro scopes non-passive wheel listeners to .gallery-container with AbortController lifecycle cleanup', async () => {
  const source = await readFile(new URL('src/components/Widgets/MediaEmbed.astro', REPO_ROOT), 'utf8')

  // Must not register a document-level wheel listener
  assert.doesNotMatch(
    source,
    /document\.addEventListener\(\s*['"]wheel['"]/,
    'MediaEmbed.astro must not register a document-level wheel listener',
  )

  // Must scope listeners to .gallery-container using e.currentTarget and AbortController
  assert.match(
    source,
    /document\.querySelectorAll<HTMLElement>\(\s*['"]\.gallery-container['"]\s*\)/,
    'MediaEmbed.astro must query .gallery-container elements during setup',
  )
  assert.match(
    source,
    /container\.addEventListener\(\s*['"]wheel['"],\s*handleGalleryWheel,\s*\{\s*passive:\s*false,\s*signal\s*\}\s*\)/,
    'MediaEmbed.astro must attach { passive: false, signal } wheel listeners directly to each gallery container',
  )
  assert.doesNotMatch(
    source,
    /\.closest\(\s*['"]\.gallery-container['"]\s*\)/,
    'handleGalleryWheel must read the container from e.currentTarget instead of calling closest()',
  )
  assert.match(
    source,
    /e\.currentTarget/,
    'handleGalleryWheel must read the gallery container from e.currentTarget',
  )

  // Must clean up on astro:before-swap and before re-binding on astro:page-load
  assert.match(
    source,
    /document\.addEventListener\(\s*['"]astro:page-load['"],\s*setupMediaEmbeds\s*\)/,
    'MediaEmbed.astro must invoke setupMediaEmbeds on astro:page-load',
  )
  assert.match(
    source,
    /document\.addEventListener\(\s*['"]astro:before-swap['"],\s*cleanupGalleryWheel\s*\)/,
    'MediaEmbed.astro must clean up gallery wheel listeners on astro:before-swap',
  )
})

test('built MediaEmbed script bundle does not attach a document-level wheel listener', async () => {
  const astroAssetsDir = path.resolve(new URL('../dist/_astro', import.meta.url).pathname)
  if (!existsSync(astroAssetsDir)) {
    return
  }

  const entries = await readdir(astroAssetsDir)
  const mediaEmbedBundles = entries.filter(name => /^MediaEmbed.*\.js$/.test(name))
  assert.ok(mediaEmbedBundles.length > 0, 'Expected a built MediaEmbed*.js bundle in dist/_astro')

  for (const bundleName of mediaEmbedBundles) {
    const code = await readFile(path.join(astroAssetsDir, bundleName), 'utf8')
    assert.doesNotMatch(
      code,
      /document\.addEventListener\(\s*["']wheel["']/,
      `${bundleName} must not attach a wheel listener to document`,
    )
    assert.ok(
      code.includes('.gallery-container'),
      `${bundleName} should query .gallery-container elements`,
    )
    assert.ok(
      code.includes('astro:before-swap'),
      `${bundleName} should clean up gallery wheel listeners on astro:before-swap`,
    )
  }
})
