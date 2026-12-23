import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import { parse } from 'node-html-parser'
import rehypeMermaid from 'rehype-mermaid'
import remarkDirective from 'remark-directive'
import { rehypeCodeCopyButton } from '../src/plugins/rehype-code-copy-button.mjs'
import { rehypeImageProcessor } from '../src/plugins/rehype-image-processor.mjs'
import { rehypeWidgetFeatures } from '../src/plugins/rehype-widget-features.mjs'
import { remarkContainerDirectives } from '../src/plugins/remark-container-directives.mjs'
import { remarkLeafDirectives } from '../src/plugins/remark-leaf-directives.mjs'

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

function inspectPageWidgets(html: ReturnType<typeof parse>) {
  const scripts = html.querySelectorAll('script')
  const hasCodeCopy = html.querySelector('#code-copy-status') !== null
    || scripts.some(s => !s.getAttribute('src') && s.rawText.includes('code-copy-status'))
  const hasGithubCard = scripts.some(s => !s.getAttribute('src') && s.rawText.includes('gc-container'))
  const hasMediaEmbed = scripts.some(s => /MediaEmbed/.test(s.getAttribute('src') ?? ''))
  const hasImageZoom = html.querySelector('#image-zoom-dialog') !== null
    || scripts.some(s => !s.getAttribute('src') && s.rawText.includes('image-zoom-dialog'))
  const hasSearchModal = html.querySelector('#search-modal') !== null
  const hasSoundEffect = scripts.some(s => !s.getAttribute('src') && s.rawText.includes('#language-switcher'))

  return {
    hasCodeCopy,
    hasGithubCard,
    hasMediaEmbed,
    hasImageZoom,
    hasSearchModal,
    hasSoundEffect,
  }
}

test('rehypeWidgetFeatures detects Markdown directives, fenced code, Mermaid, and raw HTML images without false positives', async () => {
  const processor = await createMarkdownProcessor({
    remarkPlugins: [remarkDirective, remarkContainerDirectives, remarkLeafDirectives],
    rehypePlugins: [
      [rehypeMermaid, { strategy: 'pre-mermaid' }],
      rehypeImageProcessor,
      [rehypeCodeCopyButton, { defaultLocale: 'en' }],
      rehypeWidgetFeatures,
    ],
    syntaxHighlight: {
      type: 'shiki',
      excludeLangs: ['mermaid'],
    },
  })

  const cases = [
    {
      name: 'plain prose',
      md: 'Just a regular paragraph with **bold** text and [a link](https://example.com).',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      name: 'fenced code block',
      md: '```ts\nconsole.log("hello")\n```',
      expected: { hasCodeCopy: true, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      name: 'mermaid block',
      md: '```mermaid\ngraph TD\n  A --> B\n```',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: true, hasImageZoom: false },
    },
    {
      name: 'github card directive',
      md: '::github{repo="lifeodyssey/retypeset-odyssey"}',
      expected: { hasCodeCopy: false, hasGithubCard: true, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      name: 'youtube directive',
      md: '::youtube{id="dQw4w9WgXcQ"}',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: true, hasImageZoom: false },
    },
    {
      name: 'tweet directive',
      md: '::tweet{url="https://x.com/astrodotbuild/status/1234567890"}',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: true, hasImageZoom: false },
    },
    {
      name: 'gallery directive with images',
      md: ':::gallery\n![Photo 1](https://example.com/1.png)\n![Photo 2](https://example.com/2.png)\n:::',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: true, hasImageZoom: true },
    },
    {
      name: 'markdown image',
      md: '![Diagram](https://example.com/diagram.png)',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: true },
    },
    {
      name: 'raw HTML image',
      md: '<figure><img src="https://example.com/raw.png" alt="Raw" /></figure>',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: true },
    },
    {
      name: 'linked image, button image, no-heti image, and commented image are excluded from ImageZoom',
      md: [
        '[![Linked](https://example.com/linked.png)](https://example.com)',
        '',
        '<button type="button"><img src="https://example.com/btn.png" alt="Btn" /></button>',
        '',
        '<div class="no-heti"><img src="https://example.com/no-heti.png" alt="Excluded" /></div>',
        '',
        '<div class="no-heti">',
        '',
        '![Split no-heti](https://example.com/split.png)',
        '',
        '</div>',
        '',
        '<!-- <img src="https://example.com/commented.png" alt="Commented" /> -->',
      ].join('\n'),
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: false },
    },
  ]

  for (const { name, md, expected } of cases) {
    const frontmatter: Record<string, unknown> = {}
    const result = await processor.render(md, { frontmatter })
    assert.deepEqual(
      {
        hasCodeCopy: result.metadata.frontmatter.hasCodeCopy,
        hasGithubCard: result.metadata.frontmatter.hasGithubCard,
        hasMediaEmbed: result.metadata.frontmatter.hasMediaEmbed,
        hasImageZoom: result.metadata.frontmatter.hasImageZoom,
      },
      expected,
      `${name}: feature flags mismatch`,
    )
  }
})

test('rehypeWidgetFeatures detects MDX JSX elements and respects explicit frontmatter overrides', () => {
  const transform = rehypeWidgetFeatures()

  // MDX JSX nodes for all four widgets
  const mdxTree = {
    type: 'root',
    children: [
      {
        type: 'mdxJsxFlowElement',
        name: 'button',
        attributes: [{ type: 'mdxJsxAttribute', name: 'className', value: 'code-copy-button' }],
        children: [],
      },
      {
        type: 'mdxJsxFlowElement',
        name: 'div',
        attributes: [{ type: 'mdxJsxAttribute', name: 'className', value: 'gc-container' }],
        children: [],
      },
      {
        type: 'mdxJsxFlowElement',
        name: 'lite-youtube',
        attributes: [{ type: 'mdxJsxAttribute', name: 'videoid', value: 'dQw4w9WgXcQ' }],
        children: [],
      },
      {
        type: 'mdxJsxTextElement',
        name: 'img',
        attributes: [{ type: 'mdxJsxAttribute', name: 'src', value: '/pic.png' }],
        children: [],
      },
    ],
  }
  const mdxFile = { data: { astro: { frontmatter: {} as Record<string, unknown> } } }
  transform(mdxTree, mdxFile)
  assert.deepEqual(mdxFile.data.astro.frontmatter, {
    hasCodeCopy: true,
    hasGithubCard: true,
    hasMediaEmbed: true,
    hasImageZoom: true,
  })

  // MDX excluded <img> inside <a> and .no-heti
  const excludedMdxTree = {
    type: 'root',
    children: [
      {
        type: 'mdxJsxFlowElement',
        name: 'a',
        attributes: [{ type: 'mdxJsxAttribute', name: 'href', value: 'https://example.com' }],
        children: [
          { type: 'mdxJsxTextElement', name: 'img', attributes: [], children: [] },
        ],
      },
      {
        type: 'mdxJsxFlowElement',
        name: 'div',
        attributes: [{ type: 'mdxJsxAttribute', name: 'className', value: 'no-heti' }],
        children: [
          { type: 'mdxJsxTextElement', name: 'img', attributes: [], children: [] },
        ],
      },
    ],
  }
  const excludedMdxFile = { data: { astro: { frontmatter: {} as Record<string, unknown> } } }
  transform(excludedMdxTree, excludedMdxFile)
  assert.equal(excludedMdxFile.data.astro.frontmatter.hasImageZoom, false)

  // Explicit frontmatter overrides win over AST detection
  const overrideTree = {
    type: 'root',
    children: [
      { type: 'element', tagName: 'img', properties: { src: '/pic.png' }, children: [] },
    ],
  }
  const overrideFile = {
    data: {
      astro: {
        frontmatter: {
          hasMediaEmbed: true,
          hasImageZoom: false,
        } as Record<string, unknown>,
      },
    },
  }
  transform(overrideTree, overrideFile)
  assert.deepEqual(overrideFile.data.astro.frontmatter, {
    hasCodeCopy: false,
    hasGithubCard: false,
    hasMediaEmbed: true,
    hasImageZoom: false,
  })
})

test('Layout.astro gates all four optional widgets behind false-default feature flags and keeps SoundEffect and SearchModal global', async () => {
  const layoutSource = await readFile(join(REPO_ROOT, 'src/layouts/Layout.astro'), 'utf8')

  for (const [flag, component] of [
    ['hasCodeCopy', 'CodeCopyButton'],
    ['hasGithubCard', 'GithubCard'],
    ['hasMediaEmbed', 'MediaEmbed'],
    ['hasImageZoom', 'ImageZoom'],
  ] as const) {
    assert.match(
      layoutSource,
      new RegExp(`${flag}\\s*=\\s*false`),
      `Layout.astro must default ${flag} to false`,
    )
    assert.match(
      layoutSource,
      new RegExp(`\\{\\s*${flag}\\s*&&\\s*<${component}\\s*/>\\s*\\}`),
      `Layout.astro must conditionally render <${component} /> behind ${flag}`,
    )
    assert.doesNotMatch(
      layoutSource,
      new RegExp(`^\\s*<${component}\\s*/>\\s*$`, 'm'),
      `Layout.astro must not mount <${component} /> unconditionally`,
    )
  }

  assert.match(layoutSource, /<SoundEffect\s*\/>/, 'Layout.astro must keep SoundEffect mounted globally')
  assert.match(layoutSource, /<SearchModal\s*\/>/, 'Layout.astro must keep SearchModal mounted globally')
})

test('consumer build mounts only required optional widgets per page and supports frontmatter overrides', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-widget-gating-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts'), { recursive: true })
  await mkdir(join(root, 'src'), { recursive: true })
  await symlink(join(REPO_ROOT, 'public'), join(root, 'public'))

  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'widget-gating-fixture', type: 'module', private: true }),
  )

  await writeFile(
    join(root, 'astro.config.mjs'),
    `import { defineConfig } from 'astro/config'\nimport retypeset from '../integration.ts'\nexport default defineConfig({ integrations: [retypeset()] })\n`,
  )

  await writeFile(
    join(root, 'src/content.config.ts'),
    `export { collections } from '../../src/content.config.ts'\n`,
  )

  await writeFile(
    join(root, 'content/posts/plain-post.md'),
    `---\ntitle: Plain Post\npublished: 2026-01-01\nlang: en\n---\n\nJust plain text.\n`,
  )

  await writeFile(
    join(root, 'content/posts/code-post.md'),
    `---\ntitle: Code Post\npublished: 2026-01-02\nlang: en\n---\n\n\`\`\`ts\nexport const answer = 42\n\`\`\`\n`,
  )

  await writeFile(
    join(root, 'content/posts/image-post.md'),
    `---\ntitle: Image Post\npublished: 2026-01-03\nlang: en\n---\n\n![Architecture](https://example.com/arch.png)\n`,
  )

  await writeFile(
    join(root, 'content/posts/github-post.md'),
    `---\ntitle: GitHub Post\npublished: 2026-01-04\nlang: en\n---\n\n::github{repo="lifeodyssey/retypeset-odyssey"}\n`,
  )

  await writeFile(
    join(root, 'content/posts/mermaid-post.md'),
    `---\ntitle: Mermaid Post\npublished: 2026-01-05\nlang: en\n---\n\n\`\`\`mermaid\ngraph TD\n  A --> B\n\`\`\`\n`,
  )

  await writeFile(
    join(root, 'content/posts/override-post.md'),
    `---\ntitle: Override Post\npublished: 2026-01-06\nlang: en\nhasMediaEmbed: true\nhasImageZoom: false\n---\n\n![Opted out](https://example.com/opted-out.png)\n`,
  )

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  await execFileAsync(astroBin, ['build'], { cwd: root })

  const expectations = [
    {
      rel: 'en.html',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      rel: 'en/posts/plain-post.html',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      rel: 'en/posts/code-post.html',
      expected: { hasCodeCopy: true, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      rel: 'en/posts/image-post.html',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: false, hasImageZoom: true },
    },
    {
      rel: 'en/posts/github-post.html',
      expected: { hasCodeCopy: false, hasGithubCard: true, hasMediaEmbed: false, hasImageZoom: false },
    },
    {
      rel: 'en/posts/mermaid-post.html',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: true, hasImageZoom: false },
    },
    {
      rel: 'en/posts/override-post.html',
      expected: { hasCodeCopy: false, hasGithubCard: false, hasMediaEmbed: true, hasImageZoom: false },
    },
  ]

  for (const { rel, expected } of expectations) {
    const html = parse(await readFile(join(root, 'dist', rel), 'utf8'))
    const actual = inspectPageWidgets(html)
    assert.deepEqual(
      {
        hasCodeCopy: actual.hasCodeCopy,
        hasGithubCard: actual.hasGithubCard,
        hasMediaEmbed: actual.hasMediaEmbed,
        hasImageZoom: actual.hasImageZoom,
      },
      expected,
      `${rel}: optional widget mount mismatch`,
    )
    assert.equal(actual.hasSearchModal, true, `${rel}: SearchModal must stay mounted globally`)
    assert.equal(actual.hasSoundEffect, true, `${rel}: SoundEffect must stay mounted globally`)
  }

  // Verify preserved a11y attributes on mounted widgets
  const codeDoc = parse(await readFile(join(root, 'dist/en/posts/code-post.html'), 'utf8'))
  const copyStatus = codeDoc.querySelector('#code-copy-status')
  assert.equal(copyStatus?.getAttribute('role'), 'status')
  assert.equal(copyStatus?.getAttribute('aria-live'), 'polite')
  assert.equal(copyStatus?.getAttribute('aria-atomic'), 'true')
  assert.equal(copyStatus?.getAttribute('data-copy-label'), 'Copy code')

  const imageDoc = parse(await readFile(join(root, 'dist/en/posts/image-post.html'), 'utf8'))
  const dialog = imageDoc.querySelector('#image-zoom-dialog')
  assert.equal(dialog?.getAttribute('aria-label'), 'Image Viewer')
  assert.equal(dialog?.querySelector('.zoom-close')?.getAttribute('aria-label'), 'Close')
})
