import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parse } from 'node-html-parser'
import { normalizeBase, withBase } from '../src/utils/base.ts'
import { shouldIncludeInSitemap } from '../src/utils/sitemap.ts'

const execFile = promisify(execFileCallback)

test('production pages include skip-to-content link, main landmark id, and exact aria-current', async () => {
  const pages = [
    { file: 'index.html', lang: 'zh', skipText: '跳至正文', navHref: '/', rssHref: '/rss.xml', atomHref: '/atom.xml', ogLocale: 'zh_CN' },
    { file: 'en.html', lang: 'en', skipText: 'Skip to main content', navHref: '/en', rssHref: '/en/rss.xml', atomHref: '/en/atom.xml', ogLocale: 'en_US' },
    { file: 'ja.html', lang: 'ja', skipText: '本文へスキップ', navHref: '/ja', rssHref: '/ja/rss.xml', atomHref: '/ja/atom.xml', ogLocale: 'ja_JP' },
  ]

  for (const { file, skipText, navHref, rssHref, atomHref, ogLocale } of pages) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))

    const skipLink = html.querySelector('a.skip-link')
    assert.ok(skipLink, `${file} must render a skip-to-content link`)
    assert.equal(skipLink.getAttribute('href'), '#main-content')
    assert.equal(skipLink.textContent.trim(), skipText)

    const main = html.querySelector('main#main-content')
    assert.ok(main, `${file} must have <main id="main-content">`)

    const activeNavLinks = html.querySelectorAll('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.equal(activeNavLinks.length, 1, `${file} must mark exactly one nav link with aria-current="page"`)
    assert.equal(activeNavLinks[0].getAttribute('href'), navHref, `${file} must mark the current page nav link`)

    const rss = html.querySelector('head link[rel="alternate"][type="application/rss+xml"]')
    const atom = html.querySelector('head link[rel="alternate"][type="application/atom+xml"]')
    assert.equal(rss?.getAttribute('href'), rssHref, `${file} must advertise localized RSS feed`)
    assert.equal(atom?.getAttribute('href'), atomHref, `${file} must advertise localized Atom feed`)

    const sitemapLink = html.querySelector('head link[rel="sitemap"]')
    assert.equal(sitemapLink?.getAttribute('href'), '/sitemap-index.xml', `${file} must not emit protocol-relative sitemap link`)

    const localeMeta = html.querySelector('head meta[property="og:locale"]')
    assert.equal(localeMeta?.getAttribute('content'), ogLocale, `${file} must expose og:locale`)

    const altLocales = html.querySelectorAll('head meta[property="og:locale:alternate"]')
    assert.equal(altLocales.length, 2, `${file} must expose og:locale:alternate for sibling locales`)

    // Performance: SearchModal must not eagerly load Pagefind CSS/JS on initial render
    assert.equal(
      html.querySelector('link[href*="/pagefind/pagefind-ui.css"]'),
      null,
      `${file} must not eagerly load pagefind-ui.css`,
    )
    assert.equal(
      html.querySelector('script[src*="/pagefind/pagefind-ui.js"]'),
      null,
      `${file} must not eagerly load pagefind-ui.js`,
    )

    // Button a11y attributes
    const searchBtn = html.querySelector('#search-button')
    assert.equal(searchBtn?.getAttribute('type'), 'button')
    assert.equal(searchBtn?.getAttribute('aria-haspopup'), 'dialog')
    assert.equal(searchBtn?.getAttribute('aria-controls'), 'search-modal')

    const themeBtn = html.querySelector('#theme-toggle-button')
    assert.equal(themeBtn?.getAttribute('type'), 'button')
    assert.ok(themeBtn?.hasAttribute('data-theme-toggle'))
    assert.equal(themeBtn?.getAttribute('aria-pressed'), 'false')
  }
})

test('section index pages mark only their own nav link and non-nav pages mark none', async () => {
  const sectionPages = [
    { file: 'notes.html', expectedHref: '/notes' },
    { file: 'about.html', expectedHref: '/about' },
    { file: 'en/notes.html', expectedHref: '/en/notes' },
    { file: 'ja/about.html', expectedHref: '/ja/about' },
  ]

  for (const { file, expectedHref } of sectionPages) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))
    const activeNavLinks = html.querySelectorAll('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.equal(activeNavLinks.length, 1, `${file} must mark exactly one nav link with aria-current="page"`)
    assert.equal(activeNavLinks[0].getAttribute('href'), expectedHref, `${file} must mark ${expectedHref} as current`)
  }

  for (const file of ['search.html', '404.html']) {
    const html = parse(await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8'))
    const activeNavLinks = html.querySelectorAll('nav[aria-label="Site Navigation"] a[aria-current="page"]')
    assert.equal(activeNavLinks.length, 0, `${file} must not mark any nav link with aria-current="page"`)
  }
})

test('root base "/" never produces protocol-relative "//" URLs', async () => {
  assert.equal(normalizeBase('/'), '')
  assert.equal(normalizeBase('///'), '')
  assert.equal(normalizeBase(''), '')
  assert.equal(normalizeBase('/blog/'), '/blog')
  assert.equal(normalizeBase('/blog'), '/blog')

  assert.equal(withBase('/pagefind/pagefind-ui.js', '/'), '/pagefind/pagefind-ui.js')
  assert.equal(withBase('/pagefind/pagefind-ui.css', '/'), '/pagefind/pagefind-ui.css')
  assert.equal(withBase('/rss.xml', '/'), '/rss.xml')
  assert.equal(withBase('/atom.xml', '/'), '/atom.xml')
  assert.equal(withBase('/sitemap-index.xml', '/'), '/sitemap-index.xml')
  assert.equal(withBase('/llms-full.txt', '/'), '/llms-full.txt')
  assert.equal(withBase('/~partytown/', '/'), '/~partytown/')
  assert.equal(new URL(withBase('/sitemap-index.xml', '/'), 'https://example.com').href, 'https://example.com/sitemap-index.xml')
  assert.equal(new URL(withBase('/llms-full.txt', '/'), 'https://example.com').href, 'https://example.com/llms-full.txt')
  assert.equal(withBase('/pagefind/pagefind-ui.js', '/blog/'), '/blog/pagefind/pagefind-ui.js')

  // Verify built endpoints with default root base do not emit protocol-relative URLs
  const robotsTxt = await readFile(new URL('../dist/robots.txt', import.meta.url), 'utf8')
  assert.ok(!robotsTxt.includes('Disallow: //'), 'robots.txt must not emit protocol-relative Disallow path')
  assert.ok(!robotsTxt.includes('Sitemap: https://sitemap-index.xml'), 'robots.txt Sitemap must keep site host')
  assert.match(robotsTxt, /Sitemap: https?:\/\/[^/\s]+\/sitemap-index\.xml/)

  const llmsTxt = await readFile(new URL('../dist/llms.txt', import.meta.url), 'utf8')
  assert.ok(!llmsTxt.includes('https://llms-full.txt'), 'llms.txt must keep site host for llms-full.txt')
  assert.match(llmsTxt, /https?:\/\/[^/\s]+\/llms-full\.txt/)

  const searchHtml = parse(await readFile(new URL('../dist/search.html', import.meta.url), 'utf8'))
  assert.equal(searchHtml.querySelector('link[rel="stylesheet"][href="/pagefind/pagefind-ui.css"]')?.getAttribute('href'), '/pagefind/pagefind-ui.css')
  assert.equal(searchHtml.querySelector('script[src="/pagefind/pagefind-ui.js"]')?.getAttribute('src'), '/pagefind/pagefind-ui.js')
})

test('404 page is noindexed, omits canonical and nonexistent hreflang alternates, and keeps valid heading hierarchy', async () => {
  const html = parse(await readFile(new URL('../dist/404.html', import.meta.url), 'utf8'))

  assert.equal(
    html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
    'noindex, follow',
  )
  assert.equal(html.querySelector('head link[rel="canonical"]'), null)
  assert.equal(html.querySelectorAll('head link[rel="alternate"][hreflang]').length, 0)
  assert.ok(html.querySelector('html')?.getAttribute('lang'), '404 must have a valid html lang attribute')
  assert.equal(html.querySelectorAll('h1').length, 1, '404 must have exactly one h1')
  assert.ok(html.querySelector('main h2'), '404 heading should be h2 beneath site h1')
})

test('search page has single h1 and proper heading hierarchy', async () => {
  const html = parse(await readFile(new URL('../dist/search.html', import.meta.url), 'utf8'))

  assert.equal(html.querySelectorAll('h1').length, 1, 'search page must have a single h1')
  assert.ok(html.querySelector('main h2'), 'search page heading should be h2 beneath site h1')
  assert.equal(
    html.querySelector('head meta[name="robots"]')?.getAttribute('content'),
    'noindex, follow',
  )
})

test('sitemap filter excludes 404, search, pagination, and taxonomies with or without base path', () => {
  const moreLocales = ['en', 'ja']

  // Root and locale-prefixed 404/search routes are excluded
  assert.equal(shouldIncludeInSitemap('https://example.com/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/ja/404', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/search', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/search', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/ja/search', moreLocales), false)

  // Valid content pages whose slug happens to be "404" or "search" must remain included
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/404', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/search', moreLocales), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/posts/404', moreLocales), true)

  assert.equal(shouldIncludeInSitemap('https://example.com/2', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/en/2', moreLocales), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/hello', moreLocales), true)

  // With root base "/"
  assert.equal(shouldIncludeInSitemap('https://example.com/404', moreLocales, '/'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/posts/404', moreLocales, '/'), true)

  // With non-root base path
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/404', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/404', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/search', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/posts/404', moreLocales, '/blog'), true)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/2', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/2', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/en/journals', moreLocales, '/blog'), false)
  assert.equal(shouldIncludeInSitemap('https://example.com/blog/posts/hello', moreLocales, '/blog'), true)
})

test('tag detail pages across zh, en, and ja emit unique titles, tag h1 headings, post counts, and aria-current="page"', async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), 'retypeset-tag-pages-'))
  const repoRoot = fileURLToPath(new URL('../', import.meta.url))
  const integrationUrl = new URL('../integration.ts', import.meta.url).href
  const astroConfigPath = join(tempDir, 'astro.config.mjs')
  const outDir = join(tempDir, 'dist')
  const fixtureFolderName = `__test-${basename(tempDir)}`
  const fixturePostsDir = join(repoRoot, 'content/posts', fixtureFolderName)

  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true })
    await rm(fixturePostsDir, { recursive: true, force: true })
    for (const dir of [join(repoRoot, 'content/posts'), join(repoRoot, 'content')]) {
      try {
        const entries = await readdir(dir)
        if (entries.length === 0) {
          await rmdir(dir)
        }
      }
      catch {
        // Ignore if directory does not exist or cannot be removed
      }
    }
  })

  await mkdir(fixturePostsDir, { recursive: true })

  await writeFile(
    astroConfigPath,
    [
      `import retypeset from ${JSON.stringify(integrationUrl)}`,
      'export default {',
      `  outDir: ${JSON.stringify(outDir)},`,
      '  integrations: [retypeset()],',
      '}',
      '',
    ].join('\n'),
    'utf8',
  )

  const multiTag = 'AuditTag'
  const slashTag = 'AuditCI/CD'

  const fixturePosts = [
    {
      filename: 'astro-guide.md',
      frontmatter: [
        'title: Astro 指南',
        'published: 2026-06-01',
        'lang: zh',
        'slug: audit-tag-guide',
        'tags:',
        `  - ${multiTag}`,
        `  - ${slashTag}`,
      ],
      body: '中文测试文章。',
    },
    {
      filename: 'astro-tips.md',
      frontmatter: [
        'title: Astro 技巧',
        'published: 2026-06-02',
        'lang: zh',
        'slug: audit-tag-tips',
        'tags:',
        `  - ${multiTag}`,
      ],
      body: '第二篇中文测试文章。',
    },
    {
      filename: 'astro-guide.en.md',
      frontmatter: [
        'title: Astro Guide',
        'published: 2026-06-01',
        'lang: en',
        'slug: audit-tag-guide',
        'tags:',
        `  - ${multiTag}`,
        `  - ${slashTag}`,
      ],
      body: 'English fixture post.',
    },
    {
      filename: 'astro-guide.ja.md',
      frontmatter: [
        'title: Astro ガイド',
        'published: 2026-06-01',
        'lang: ja',
        'slug: audit-tag-guide',
        'tags:',
        `  - ${multiTag}`,
        `  - ${slashTag}`,
      ],
      body: '日本語テスト記事。',
    },
  ]

  for (const post of fixturePosts) {
    await writeFile(
      join(fixturePostsDir, post.filename),
      `---\n${post.frontmatter.join('\n')}\n---\n\n${post.body}\n`,
      'utf8',
    )
  }

  await execFile(
    'pnpm',
    ['exec', 'astro', 'build', '--config', relative(repoRoot, astroConfigPath)],
    { cwd: repoRoot, maxBuffer: 10 * 1024 * 1024 },
  )

  const tagCases = [
    {
      file: `tags/${multiTag}.html`,
      indexFile: 'tags.html',
      tag: multiTag,
      expectedTitlePrefix: `标签: ${multiTag} |`,
      expectedCountText: '2 篇文章',
    },
    {
      file: 'tags/AuditCI%2FCD.html',
      indexFile: 'tags.html',
      tag: slashTag,
      expectedTitlePrefix: `标签: ${slashTag} |`,
      expectedCountText: '1 篇文章',
    },
    {
      file: `en/tags/${multiTag}.html`,
      indexFile: 'en/tags.html',
      tag: multiTag,
      expectedTitlePrefix: `Tags: ${multiTag} |`,
      expectedCountText: '1 posts in total',
    },
    {
      file: 'en/tags/AuditCI%2FCD.html',
      indexFile: 'en/tags.html',
      tag: slashTag,
      expectedTitlePrefix: `Tags: ${slashTag} |`,
      expectedCountText: '1 posts in total',
    },
    {
      file: `ja/tags/${multiTag}.html`,
      indexFile: 'ja/tags.html',
      tag: multiTag,
      expectedTitlePrefix: `タグ: ${multiTag} |`,
      expectedCountText: '1 件の記事',
    },
    {
      file: 'ja/tags/AuditCI%2FCD.html',
      indexFile: 'ja/tags.html',
      tag: slashTag,
      expectedTitlePrefix: `タグ: ${slashTag} |`,
      expectedCountText: '1 件の記事',
    },
  ]

  for (const { file, indexFile, tag, expectedTitlePrefix, expectedCountText } of tagCases) {
    const html = parse(await readFile(join(outDir, file), 'utf8'))

    const title = html.querySelector('head title')?.textContent.trim() ?? ''
    assert.ok(
      title.startsWith(expectedTitlePrefix),
      `${file} <title> "${title}" must start with "${expectedTitlePrefix}"`,
    )
    assert.ok(!title.includes('%2F'), `${file} <title> must not contain encoded %2F`)

    const ogTitle = html.querySelector('head meta[property="og:title"]')?.getAttribute('content')
    assert.equal(ogTitle, title, `${file} og:title must match document <title>`)

    const main = html.querySelector('main#main-content')
    assert.ok(main, `${file} must have <main id="main-content">`)

    const heading = main.querySelector('h1')
    assert.ok(heading, `${file} must render an <h1> inside <main>`)
    assert.equal(heading.textContent.trim(), tag, `${file} <h1> must display raw tag name`)

    const countEl = main.querySelector('section > p')
    assert.equal(countEl?.textContent.trim(), expectedCountText, `${file} must display localized post count`)

    const activeTagLinks = main.querySelectorAll('a[aria-current="page"]')
    assert.equal(activeTagLinks.length, 1, `${file} must mark exactly one tag link with aria-current="page"`)
    assert.equal(
      activeTagLinks[0].querySelector('span')?.textContent.trim(),
      tag,
      `${file} active tag link must correspond to "${tag}"`,
    )

    // Verify /tags index page stays unaffected (no tag link marked aria-current="page")
    const indexHtml = parse(await readFile(join(outDir, indexFile), 'utf8'))
    const indexActiveTagLinks = indexHtml.querySelectorAll('main#main-content a[aria-current="page"]')
    assert.equal(indexActiveTagLinks.length, 0, `${indexFile} must not mark any tag link with aria-current="page"`)
  }
})
