import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isSatteriProcessor } from '@astrojs/markdown-satteri'
import { parse } from 'node-html-parser'
import retypesetTheme from '../integration.ts'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

function captureUpdatedMarkdownConfig() {
  const integration = retypesetTheme()
  const setupHook = integration.hooks['astro:config:setup']
  assert.ok(setupHook, 'integration must expose astro:config:setup hook')

  let capturedConfig: Record<string, any> | undefined
  setupHook({
    config: {
      root: new URL(`${REPO_ROOT}/`, 'file://'),
      prefetch: undefined,
    } as any,
    command: 'build',
    isRestart: false,
    injectRoute: () => {},
    injectScript: () => {},
    addRenderer: () => {},
    addClientDirective: () => {},
    addMiddleware: () => {},
    addDevToolbarApp: () => {},
    addWatchFile: () => {},
    createCodegenDir: () => new URL(`${REPO_ROOT}/.astro/`, 'file://'),
    logger: console as any,
    updateConfig(nextConfig: Record<string, any>) {
      capturedConfig = nextConfig
    },
  } as any)

  assert.ok(capturedConfig?.markdown, 'integration must configure markdown options')
  return capturedConfig.markdown
}

test('integration.ts configures markdown.processor with satteri rather than unified', () => {
  const source = readFileSync(resolve(REPO_ROOT, 'integration.ts'), 'utf8')
  assert.doesNotMatch(
    source,
    /@astrojs\/markdown-remark/,
    'integration.ts must not import @astrojs/markdown-remark',
  )
  assert.match(
    source,
    /import\s*\{[^}]*\bsatteri\b[^}]*\}\s*from\s*['"]@astrojs\/markdown-satteri['"]/,
    'integration.ts must import satteri from @astrojs/markdown-satteri',
  )

  const markdownConfig = captureUpdatedMarkdownConfig()
  assert.ok(
    isSatteriProcessor(markdownConfig.processor),
    'markdown.processor must be a Satteri processor',
  )
  assert.equal(markdownConfig.processor.name, 'satteri')
  assert.equal(markdownConfig.processor.options.features.directive, true)
  assert.equal(markdownConfig.processor.options.features.math, true)

  const excludeLangs = markdownConfig.syntaxHighlight?.excludeLangs ?? []
  assert.ok(excludeLangs.includes('mermaid'), 'excludeLangs must include mermaid')
  assert.ok(excludeLangs.includes('math'), 'excludeLangs must include math')
})

test('configured Satteri pipeline renders prose, code copy button, Mermaid, KaTeX, directives, tables, external links, and headings', async () => {
  const markdownConfig = captureUpdatedMarkdownConfig()
  const renderer = await markdownConfig.processor.createRenderer({
    syntaxHighlight: markdownConfig.syntaxHighlight,
    shikiConfig: markdownConfig.shikiConfig,
  })

  const sample = [
    '# Top Heading',
    '',
    'Paragraph with [External](https://example.com) and inline math $E = mc^2$.',
    '',
    '$$',
    'a^2 + b^2 = c^2',
    '$$',
    '',
    '```math',
    '\\sum_{n=1}^{\\infty} \\frac{1}{n^2}',
    '```',
    '',
    '```mermaid',
    'graph TD',
    '  A --> B',
    '```',
    '',
    '```ts',
    'const answer = 42',
    '```',
    '',
    '| Col A | Col B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    ':::tip[Helpful Tip]',
    'Keep it fast.',
    ':::',
  ].join('\n')

  const result = await renderer.render(sample, {
    fileURL: new URL('file:///repo/content/posts/sample.en.md'),
    frontmatter: { lang: 'en' },
  })
  const doc = parse(result.code)

  // Demoted h1 -> h2 with anchor link and matching TOC heading metadata
  assert.equal(doc.querySelectorAll('h1').length, 0)
  const h2 = doc.querySelector('h2#top-heading')
  assert.ok(h2, 'h1 must be demoted to h2#top-heading')
  assert.equal(h2.querySelector('a.heading-anchor-link')?.getAttribute('href'), '#top-heading')
  assert.equal(h2.querySelector('a.heading-anchor-link')?.getAttribute('aria-label'), 'Link to Top Heading')
  assert.deepEqual(
    result.metadata.headings.map((h: { depth: number, slug: string, text: string }) => ({
      depth: h.depth,
      slug: h.slug,
      text: h.text,
    })),
    [{ depth: 2, slug: 'top-heading', text: 'Top Heading' }],
  )

  // External link attributes
  const extLink = doc.querySelector('a[href="https://example.com"]')
  assert.ok(extLink)
  assert.equal(extLink.getAttribute('target'), '_blank')
  assert.equal(extLink.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(extLink.getAttribute('data-umami-event'), 'outbound-link-click')
  assert.equal(extLink.getAttribute('data-umami-event-url'), 'https://example.com')

  // Math detection + KaTeX rendering + scrollable display equation region
  assert.equal(result.metadata.frontmatter.hasMath, true)
  assert.ok(doc.querySelectorAll('.katex').length >= 3, 'inline, display, and fenced math must render via KaTeX')
  const katexDisplays = doc.querySelectorAll('.katex-display')
  assert.equal(katexDisplays.length, 2)
  for (const display of katexDisplays) {
    assert.equal(display.getAttribute('tabindex'), '0')
    assert.equal(display.getAttribute('role'), 'region')
    assert.equal(display.getAttribute('aria-label'), 'Scrollable equation')
  }

  // Mermaid pre block without code-block-wrapper
  const mermaidPre = doc.querySelector('pre.mermaid')
  assert.ok(mermaidPre, 'mermaid block must render as <pre class="mermaid">')
  assert.equal(mermaidPre.querySelector('code'), null)
  assert.equal(mermaidPre.closest('.code-block-wrapper'), null)

  // Shiki code block wrapped with localized copy button
  const codeWrappers = doc.querySelectorAll('.code-block-wrapper')
  assert.equal(codeWrappers.length, 1, 'only the TypeScript code block should be wrapped with a copy button')
  assert.equal(codeWrappers[0].querySelector('button.code-copy-button')?.getAttribute('aria-label'), 'Copy code')

  // Scrollable table wrapper
  const tableWrapper = doc.querySelector('div.table-scroll-wrapper')
  assert.ok(tableWrapper)
  assert.equal(tableWrapper.getAttribute('tabindex'), '0')
  assert.equal(tableWrapper.getAttribute('role'), 'region')
  assert.equal(tableWrapper.getAttribute('aria-label'), 'Scrollable table')
  assert.ok(tableWrapper.querySelector('table'))

  // Container directive
  const tip = doc.querySelector('blockquote.admonition-tip')
  assert.ok(tip)
  assert.equal(tip.querySelector('span.admonition-title')?.textContent, 'Helpful Tip')

  // Reading time metadata
  assert.ok(typeof result.metadata.frontmatter.minutes === 'number' && result.metadata.frontmatter.minutes >= 1)
  assert.ok(typeof result.metadata.frontmatter.words === 'number' && result.metadata.frontmatter.words > 0)
})
