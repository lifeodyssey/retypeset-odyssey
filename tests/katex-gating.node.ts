import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { satteri } from '@astrojs/markdown-satteri'
import { parse } from 'node-html-parser'
import { satteriHasMath } from '../src/plugins/satteri-has-math.mjs'
import { satteriKatex } from '../src/plugins/satteri-katex.mjs'

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

async function collectHtmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '~partytown' || entry.name === '_astro' || entry.name === 'pagefind')
        continue
      files.push(...await collectHtmlFiles(fullPath))
    }
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      files.push(fullPath)
    }
  }
  return files
}

function hasKatexStylesheet(html: ReturnType<typeof parse>): boolean {
  const links = html.querySelectorAll('link[rel="stylesheet"]')
  if (links.some(link => /katex\.min\.[^/]+\.css/.test(link.getAttribute('href') ?? '')))
    return true
  const noscripts = html.querySelectorAll('noscript')
  return noscripts.some(ns => /katex\.min\.[^/]+\.css/.test(ns.innerHTML))
}

test('satteriHasMath detects inline, display, and fenced math without false positives', async () => {
  const factory = satteri({
    features: { math: true },
    mdastPlugins: [satteriHasMath()],
    hastPlugins: [satteriKatex()],
  })
  const processor = await factory.createRenderer({
    syntaxHighlight: { type: 'shiki', excludeLangs: ['mermaid', 'math'] },
  })

  const cases = [
    { name: 'plain prose', md: 'Hello world. Pricing is \\$5 or \\$10.', expected: false },
    { name: 'non-math fenced code', md: '```ts\nconst price = "$x$"\n```', expected: false },
    { name: 'inline math', md: 'Euler identity: $e^{i\\pi} + 1 = 0$.', expected: true },
    { name: 'display math', md: '$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$', expected: true },
    { name: 'fenced math code block', md: '```math\na^2 + b^2 = c^2\n```', expected: true },
  ]

  for (const { name, md, expected } of cases) {
    const frontmatter: Record<string, unknown> = {}
    const result = await processor.render(md, { frontmatter })
    assert.equal(
      result.metadata.frontmatter.hasMath,
      expected,
      `${name}: expected hasMath=${expected}`,
    )
    const renderedHasKatex = result.code.includes('class="katex')
    assert.equal(
      renderedHasKatex,
      expected,
      `${name}: rendered KaTeX markup must match hasMath=${expected}`,
    )
  }
})

test('standalone production build omits KaTeX stylesheet on non-math pages and keeps it on math pages', async () => {
  const distDir = join(REPO_ROOT, 'dist')
  const htmlFiles = await collectHtmlFiles(distDir)
  assert.ok(htmlFiles.length > 0, 'dist/ must contain built HTML pages')

  for (const file of htmlFiles) {
    const raw = await readFile(file, 'utf8')
    const html = parse(raw)
    const hasMathMarkup = html.querySelector('.katex') !== null
    const hasKatexCss = hasKatexStylesheet(html)

    assert.equal(
      hasKatexCss,
      hasMathMarkup,
      `${file}: KaTeX CSS link (${hasKatexCss}) must match presence of .katex markup (${hasMathMarkup})`,
    )
  }
})

test('consumer build emits KaTeX stylesheet only on pages containing math markup', async (t) => {
  const root = await mkdtemp(join(REPO_ROOT, '.tmp-katex-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await mkdir(join(root, 'content/posts'), { recursive: true })
  await mkdir(join(root, 'src'), { recursive: true })
  await symlink(join(REPO_ROOT, 'public'), join(root, 'public'))

  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'katex-gating-fixture', type: 'module', private: true }),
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
    `---
title: Plain Post
published: 2026-01-01
lang: en
---

This post has no mathematical formulas, only a normal code block:

\`\`\`ts
const total = 42
\`\`\`
`,
  )

  await writeFile(
    join(root, 'content/posts/inline-math-post.md'),
    `---
title: Inline Math Post
published: 2026-01-02
lang: en
---

Inline math formula: $E = mc^2$.
`,
  )

  await writeFile(
    join(root, 'content/posts/fenced-math-post.md'),
    `---
title: Fenced Math Post
published: 2026-01-03
lang: en
---

\`\`\`math
\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}
\`\`\`
`,
  )

  const astroBin = join(REPO_ROOT, 'node_modules/.bin/astro')
  await execFileAsync(astroBin, ['build'], { cwd: root })

  const nonMathPages = [
    'en.html',
    'en/posts/plain-post.html',
  ]
  for (const rel of nonMathPages) {
    const html = parse(await readFile(join(root, 'dist', rel), 'utf8'))
    assert.equal(html.querySelector('.katex'), null, `${rel} must not contain .katex markup`)
    assert.equal(hasKatexStylesheet(html), false, `${rel} must omit KaTeX stylesheet`)
  }

  const mathPages = [
    'en/posts/inline-math-post.html',
    'en/posts/fenced-math-post.html',
  ]
  for (const rel of mathPages) {
    const html = parse(await readFile(join(root, 'dist', rel), 'utf8'))
    assert.ok(html.querySelector('.katex'), `${rel} must contain rendered .katex markup`)
    assert.equal(hasKatexStylesheet(html), true, `${rel} must include KaTeX stylesheet`)
  }
})
