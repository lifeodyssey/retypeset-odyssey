import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parse } from 'node-html-parser'

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

function assertChromeIgnored(html: ReturnType<typeof parse>, label: string) {
  const skipLink = html.querySelector('a.skip-link')
  assert.ok(skipLink, `${label}: must render a.skip-link`)
  assert.ok(skipLink.hasAttribute('data-pagefind-ignore'), `${label}: a.skip-link must have data-pagefind-ignore`)

  const siteRail = html.querySelector('.site-rail')
  assert.ok(siteRail, `${label}: must render .site-rail`)
  assert.ok(siteRail.hasAttribute('data-pagefind-ignore'), `${label}: .site-rail must have data-pagefind-ignore`)

  const footer = html.querySelector('footer')
  assert.ok(footer, `${label}: must render <footer>`)
  assert.ok(footer.hasAttribute('data-pagefind-ignore'), `${label}: <footer> must have data-pagefind-ignore`)

  const searchModal = html.querySelector('#search-modal')
  assert.ok(searchModal, `${label}: must render #search-modal`)
  assert.ok(searchModal.hasAttribute('data-pagefind-ignore'), `${label}: #search-modal must have data-pagefind-ignore`)
}

test('standalone production build scopes data-pagefind-body to content pages and ignores chrome', async () => {
  const distDir = join(REPO_ROOT, 'dist')

  const contentFiles = ['about.html', 'en/about.html', 'ja/about.html']
  for (const rel of contentFiles) {
    const html = parse(await readFile(join(distDir, rel), 'utf8'))
    const bodyEl = html.querySelector('div.heti[data-pagefind-body]')
    assert.ok(bodyEl, `${rel} must mark div.heti with data-pagefind-body`)
    assertChromeIgnored(html, rel)
  }

  const nonContentFiles = [
    'index.html',
    'en.html',
    'ja.html',
    'tags.html',
    'categories.html',
    'notes.html',
    'journals.html',
    'search.html',
    'timeline.html',
    '404.html',
  ]
  for (const rel of nonContentFiles) {
    const filePath = join(distDir, rel)
    if (!existsSync(filePath)) {
      continue
    }
    const html = parse(await readFile(filePath, 'utf8'))
    assert.equal(
      html.querySelector('[data-pagefind-body]'),
      null,
      `${rel} must omit data-pagefind-body`,
    )
    assertChromeIgnored(html, rel)
  }
})

test('consumer build marks all five content templates, ignores article widgets/chrome, and skips archives in Pagefind', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-pagefind-scoping-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts'), { recursive: true })
  await mkdir(join(root, 'content/notes'), { recursive: true })
  await mkdir(join(root, 'content/journals'), { recursive: true })
  await mkdir(join(root, 'content/about'), { recursive: true })
  await mkdir(join(root, 'content/books'), { recursive: true })
  await mkdir(join(root, 'src'), { recursive: true })
  await symlink(join(REPO_ROOT, 'public'), join(root, 'public'))

  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'pagefind-scoping-fixture', type: 'module', private: true }),
  )

  await writeFile(
    join(root, 'config.yaml'),
    `comment:
  enabled: true
  giscus:
    repo: example/repo
    repoId: R_kgDOExample
    category: General
    categoryId: DIC_kwDOExample
`,
  )

  await writeFile(
    join(root, 'astro.config.mjs'),
    `import { defineConfig } from 'astro/config'\nimport retypeset from '../integration.ts'\nexport default defineConfig({ integrations: [retypeset({ config: './config.yaml' })] })\n`,
  )

  await writeFile(
    join(root, 'src/content.config.ts'),
    `export { collections } from '../../src/content.config.ts'\n`,
  )

  await writeFile(
    join(root, 'content/posts/sample-post.md'),
    `---
title: Sample Post
published: 2026-01-01
lang: en
toc: true
tags:
  - testing
categories:
  - guides
---

## Section One

Unique post prose for Pagefind verification.

## Section Two

More post prose content.
`,
  )

  await writeFile(
    join(root, 'content/notes/sample-note.md'),
    `---
title: Sample Note
published: 2026-01-02
lang: en
toc: true
---

## Note Heading

Unique note prose content.
`,
  )

  await writeFile(
    join(root, 'content/journals/sample-journal.md'),
    `---
title: Sample Journal
published: 2026-01-03
lang: en
toc: true
---

## Journal Heading

Unique journal prose content.
`,
  )

  await writeFile(
    join(root, 'content/about/about-en.md'),
    `---
title: About Fixture
lang: en
---

Unique about page prose.
`,
  )

  await writeFile(
    join(root, 'content/books/sample-book.md'),
    `---
title: Sample Book
published: 2026-01-04
lang: en
toc: true
---

## Book Chapter

Unique dynamic collection prose.
`,
  )

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  await execFileAsync(astroBin, ['build'], {
    cwd: root,
    maxBuffer: 10 * 1024 * 1024,
  })

  const distDir = join(root, 'dist')

  // 1. Post template
  const postHtml = parse(await readFile(join(distDir, 'en/posts/sample-post.html'), 'utf8'))
  assert.ok(postHtml.querySelector('article.heti[data-pagefind-body]'), 'post must have article.heti[data-pagefind-body]')
  assert.ok(postHtml.querySelector('#back-button[data-pagefind-ignore]'), 'post #back-button must have data-pagefind-ignore')
  assert.ok(postHtml.querySelector('#toc-container[data-pagefind-ignore]'), 'post #toc-container must have data-pagefind-ignore')
  assert.ok(
    postHtml.querySelector('#floating-reading-controls[data-pagefind-ignore]'),
    'post #floating-reading-controls must have data-pagefind-ignore',
  )
  assert.ok(postHtml.querySelector('#post-copyright[data-pagefind-ignore]'), 'post #post-copyright must have data-pagefind-ignore')
  assert.ok(postHtml.querySelector('#post-content ul[data-pagefind-ignore]'), 'post TagList must have data-pagefind-ignore')
  assert.ok(postHtml.querySelector('#giscus[data-pagefind-ignore]'), 'post Comment container must have data-pagefind-ignore')
  assertChromeIgnored(postHtml, 'en/posts/sample-post.html')

  // 2. Note, Journal, and Dynamic collection templates
  for (const rel of [
    'en/notes/sample-note.html',
    'en/journals/sample-journal.html',
    'en/books/sample-book.html',
  ]) {
    const html = parse(await readFile(join(distDir, rel), 'utf8'))
    assert.ok(html.querySelector('article.heti[data-pagefind-body]'), `${rel} must have article.heti[data-pagefind-body]`)
    assert.ok(html.querySelector('#back-button[data-pagefind-ignore]'), `${rel} #back-button must have data-pagefind-ignore`)
    assert.ok(html.querySelector('#toc-container[data-pagefind-ignore]'), `${rel} #toc-container must have data-pagefind-ignore`)
    assert.ok(
      html.querySelector('#floating-reading-controls[data-pagefind-ignore]'),
      `${rel} #floating-reading-controls must have data-pagefind-ignore`,
    )
    assertChromeIgnored(html, rel)
  }

  // 3. About template
  const aboutHtml = parse(await readFile(join(distDir, 'en/about.html'), 'utf8'))
  assert.ok(aboutHtml.querySelector('div.heti[data-pagefind-body]'), 'en/about.html must have div.heti[data-pagefind-body]')
  assertChromeIgnored(aboutHtml, 'en/about.html')

  // 4. Non-content archive, list, taxonomy, search, timeline, and 404 routes omit data-pagefind-body
  const nonContentRoutes = [
    'index.html',
    'en.html',
    'en/tags.html',
    'en/tags/testing.html',
    'en/categories.html',
    'en/categories/guides.html',
    'en/notes.html',
    'en/journals.html',
    'en/books.html',
    'en/search.html',
    'en/timeline.html',
    '404.html',
  ]
  for (const rel of nonContentRoutes) {
    const html = parse(await readFile(join(distDir, rel), 'utf8'))
    assert.equal(
      html.querySelector('[data-pagefind-body]'),
      null,
      `${rel} must omit data-pagefind-body`,
    )
    assertChromeIgnored(html, rel)
  }

  // 5. Pagefind only writes fragments for pages with data-pagefind-body
  // Content pages: sample-post, sample-note, sample-journal, sample-book, plus 3 localized about pages (zh, en, ja) = 7
  const fragments = await readdir(join(distDir, 'pagefind/fragment'))
  assert.equal(
    fragments.length,
    7,
    `Expected exactly 7 Pagefind fragments (4 detail pages + 3 localized about pages), got ${fragments.length}`,
  )
})
