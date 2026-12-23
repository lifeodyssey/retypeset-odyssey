import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { parse } from 'node-html-parser'
import { getMermaidConfig } from '../src/plugins/mermaid-theme.mjs'
import {
  buildMissingChromiumError,
  computeMermaidCacheKey,
  rehypeMermaidDualTheme,
  resolveMermaidCacheDir,
  sanitizeSvgHast,
} from '../src/plugins/rehype-mermaid-dual-theme.mjs'

const ROOT = resolve(import.meta.dirname, '..')

function makeMermaidTree(diagrams: string[]): any {
  return {
    type: 'root',
    children: diagrams.map(code => ({
      type: 'element',
      tagName: 'pre',
      properties: {},
      children: [
        {
          type: 'element',
          tagName: 'code',
          properties: { className: ['language-mermaid'] },
          children: [{ type: 'text', value: code }],
        },
      ],
    })),
  }
}

function collectElementTagsAndAttrs(node: any, out: Array<{ tagName: string, properties: Record<string, unknown> }> = []) {
  if (!node) {
    return out
  }
  if (node.type === 'element') {
    out.push({ tagName: node.tagName, properties: node.properties ?? {} })
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectElementTagsAndAttrs(child, out)
    }
  }
  return out
}

test('MediaEmbed.astro contains no client-side mermaid imports or handlers', () => {
  const source = readFileSync(resolve(ROOT, 'src/components/Widgets/MediaEmbed.astro'), 'utf8')
  assert.doesNotMatch(source, /\bimport\s*\(\s*['"]mermaid['"]\s*\)/)
  assert.doesNotMatch(source, /from\s+['"]mermaid['"]/)
  assert.doesNotMatch(source, /setupMermaidEmbeds|updateMermaidTheme|pre\.mermaid/)
})

test('extension.css toggles dual-theme Mermaid SVGs via html.dark', () => {
  const css = readFileSync(resolve(ROOT, 'src/styles/extension.css'), 'utf8')
  assert.match(css, /\.mermaid-diagram\s+\.mermaid-dark\s*\{\s*display:\s*none;/)
  assert.match(css, /html\.dark\s+\.mermaid-diagram\s+\.mermaid-light\s*\{\s*display:\s*none;/)
  assert.match(css, /html\.dark\s+\.mermaid-diagram\s+\.mermaid-dark\s*\{\s*display:\s*block;/)
})

test('sanitizeSvgHast strips inline on* event handlers, script elements, and javascript: hrefs', () => {
  const svgAst = {
    type: 'element',
    tagName: 'svg',
    properties: { id: 'test-svg', onload: 'alert(1)' },
    children: [
      {
        type: 'element',
        tagName: 'g',
        properties: { onclick: 'evil()', onMouseOver: 'evil2()' },
        children: [
          {
            type: 'element',
            tagName: 'a',
            properties: { href: 'javascript:alert(1)', xlinkHref: 'javascript:void(0)' },
            children: [],
          },
          {
            type: 'element',
            tagName: 'script',
            properties: {},
            children: [{ type: 'text', value: 'alert(1)' }],
          },
        ],
      },
    ],
  }

  sanitizeSvgHast(svgAst)
  const elements = collectElementTagsAndAttrs(svgAst)
  assert.equal(elements.some(el => el.tagName === 'script'), false)
  for (const el of elements) {
    for (const key of Object.keys(el.properties)) {
      assert.doesNotMatch(key, /^on[a-z]/i, `Unexpected inline handler attribute: ${key}`)
    }
    assert.equal(el.properties.href, undefined)
    assert.equal(el.properties.xlinkHref, undefined)
  }
})

test('resolveMermaidCacheDir honors env var, option, and default path', () => {
  assert.equal(resolveMermaidCacheDir({ envDir: 'false', optionDir: '.cache/m', projectRoot: '/tmp/proj' }), false)
  assert.equal(resolveMermaidCacheDir({ envDir: '0', optionDir: '.cache/m', projectRoot: '/tmp/proj' }), false)
  assert.equal(resolveMermaidCacheDir({ envDir: '.custom/m', projectRoot: '/tmp/proj' }), resolve('/tmp/proj', '.custom/m'))
  assert.equal(resolveMermaidCacheDir({ envDir: '', optionDir: false, projectRoot: '/tmp/proj' }), false)
  assert.equal(resolveMermaidCacheDir({ envDir: '', optionDir: '.cache/m', projectRoot: '/tmp/proj' }), resolve('/tmp/proj', '.cache/m'))
  assert.equal(resolveMermaidCacheDir({ envDir: '', projectRoot: '/tmp/proj' }), resolve('/tmp/proj', '.astro/mermaid-cache'))
})

test('buildMissingChromiumError provides clear Playwright and Cloudflare Pages instructions', () => {
  const err = buildMissingChromiumError(new Error('Executable doesn\'t exist'))
  assert.match(err.message, /playwright install chromium/i)
  assert.match(err.message, /Cloudflare Pages/i)
  assert.match(err.message, /PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH/)
})

test('rehypeMermaidDualTheme uses content-hash disk cache and deduplicates identical diagrams on a page', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'retypeset-mermaid-cache-'))
  try {
    let renderCalls = 0
    const mockRenderer = async (diagrams: string[], opts: { prefix: string, mermaidConfig: { themeVariables?: { darkMode?: boolean } } }) => {
      renderCalls += 1
      const isDark = Boolean(opts.mermaidConfig?.themeVariables?.darkMode)
      return diagrams.map((_, idx) => {
        const id = `${opts.prefix}-${idx}`
        const fill = isDark ? '#313034' : '#eae8ed'
        return {
          status: 'fulfilled',
          value: {
            id,
            svg: `<svg id="${id}" viewBox="0 0 100 50" onclick="shouldBeStripped()"><rect fill="${fill}" width="100" height="50"/></svg>`,
          },
        }
      })
    }

    const diagram = 'flowchart LR\n  A[Start] --> B[End]'
    const plugin1 = rehypeMermaidDualTheme({ cacheDir, renderer: mockRenderer })
    const tree1 = makeMermaidTree([diagram, diagram])
    await plugin1(tree1)

    // Identical diagram rendered once (1 light + 1 dark = 2 calls), deduplicated in DOM
    assert.equal(renderCalls, 2)
    assert.equal(tree1.children.length, 2)

    const cacheFiles = readdirSync(cacheDir).filter(f => f.endsWith('.json'))
    assert.equal(cacheFiles.length, 1)
    assert.equal(cacheFiles[0], `${computeMermaidCacheKey(diagram, getMermaidConfig(false), getMermaidConfig(true))}.json`)

    const firstLightSvg = tree1.children[0].children[0].children[0]
    const secondLightSvg = tree1.children[1].children[0].children[0]
    assert.notEqual(firstLightSvg.properties.id, secondLightSvg.properties.id)
    assert.equal(firstLightSvg.properties.onclick, undefined)

    // Second plugin instance with cold memory cache hits disk cache without calling renderer
    const plugin2 = rehypeMermaidDualTheme({ cacheDir, renderer: mockRenderer })
    const tree2 = makeMermaidTree([diagram])
    await plugin2(tree2)
    assert.equal(renderCalls, 2)
  }
  finally {
    rmSync(cacheDir, { recursive: true, force: true })
  }
})

test('rehypeMermaidDualTheme compiles flowchart, graph, sequenceDiagram, and gantt to static light/dark SVGs', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'retypeset-mermaid-real-'))
  try {
    const diagrams = [
      'flowchart LR\n  A[Client] --> B[Build]\n  B --> C[Static SVG]',
      'graph TD\n  X[Node 1] --> Y[Node 2]',
      'sequenceDiagram\n  Browser->>Server: GET /post\n  Server-->>Browser: HTML + inline SVGs',
      'gantt\n  title Release\n  dateFormat YYYY-MM-DD\n  section Build\n  Render :a1, 2026-01-01, 2d',
    ]

    const plugin = rehypeMermaidDualTheme({ cacheDir })
    const tree = makeMermaidTree(diagrams)
    await plugin(tree)

    assert.equal(tree.children.length, diagrams.length)
    const seenIds = new Set<string>()

    for (const node of tree.children) {
      assert.equal(node.tagName, 'div')
      assert.deepEqual(node.properties.className, ['mermaid-diagram'])
      assert.equal(node.children.length, 2)

      const lightWrapper = node.children[0]
      const darkWrapper = node.children[1]
      assert.deepEqual(lightWrapper.properties.className, ['mermaid-light'])
      assert.deepEqual(darkWrapper.properties.className, ['mermaid-dark'])

      const lightSvg = lightWrapper.children[0]
      const darkSvg = darkWrapper.children[0]
      assert.equal(lightSvg.tagName, 'svg')
      assert.equal(darkSvg.tagName, 'svg')

      const lightId = String(lightSvg.properties.id)
      const darkId = String(darkSvg.properties.id)
      assert.ok(lightId.includes('-light-'), `Expected light SVG id prefix, got: ${lightId}`)
      assert.ok(darkId.includes('-dark-'), `Expected dark SVG id prefix, got: ${darkId}`)
      assert.notEqual(lightId, darkId)
      assert.equal(seenIds.has(lightId), false, `Duplicate light SVG id: ${lightId}`)
      assert.equal(seenIds.has(darkId), false, `Duplicate dark SVG id: ${darkId}`)
      seenIds.add(lightId)
      seenIds.add(darkId)

      // Ensure no inline on* event handlers or <script> tags exist
      for (const el of [...collectElementTagsAndAttrs(lightSvg), ...collectElementTagsAndAttrs(darkSvg)]) {
        assert.notEqual(el.tagName, 'script')
        for (const attr of Object.keys(el.properties)) {
          assert.doesNotMatch(attr, /^on[a-z]/i)
        }
      }
    }

    // Confirm cached files are valid parseable SVG markup with no <pre class="mermaid">
    const cacheFiles = readdirSync(cacheDir).filter(f => f.endsWith('.json'))
    assert.equal(cacheFiles.length, diagrams.length)
    for (const file of cacheFiles) {
      const entry = JSON.parse(readFileSync(join(cacheDir, file), 'utf8'))
      const lightDoc = parse(entry.lightSvg)
      const darkDoc = parse(entry.darkSvg)
      assert.ok(lightDoc.querySelector('svg'))
      assert.ok(darkDoc.querySelector('svg'))
      assert.equal(lightDoc.querySelector('pre.mermaid'), null)
    }
  }
  finally {
    rmSync(cacheDir, { recursive: true, force: true })
  }
})
