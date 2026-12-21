import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'node-html-parser'
import { cjkLocales, isCjkLocale, langMap } from '../src/i18n/config.ts'

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST_DIR = new URL('../dist/', import.meta.url)
const ASTRO_DIR = new URL('../dist/_astro/', import.meta.url)

async function listRelativeEntries(dir: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const results: string[] = []
  for (const entry of entries) {
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name
    results.push(relPath)
    if (entry.isDirectory()) {
      results.push(...await listRelativeEntries(join(dir, entry.name), relPath))
    }
  }
  return results
}

test('isCjkLocale matches only zh, zh-tw, ja, and ko', () => {
  assert.deepEqual([...cjkLocales], ['zh', 'zh-tw', 'ja', 'ko'])
  for (const locale of Object.keys(langMap)) {
    const expected = ['zh', 'zh-tw', 'ja', 'ko'].includes(locale)
    assert.equal(isCjkLocale(locale), expected, `isCjkLocale(${locale}) must be ${expected}`)
  }
})

test('render-blocking Layout CSS excludes the 69 EarlySummer CJK rules and keeps critical fonts', async () => {
  const astroFiles = await readdir(ASTRO_DIR)
  const layoutCssFile = astroFiles.find(file => /^Layout\.[^/]+\.css$/.test(file))
  assert.ok(layoutCssFile, 'dist/_astro must contain a Layout.*.css bundle')

  const layoutCssBuf = await readFile(new URL(layoutCssFile, ASTRO_DIR))
  const layoutCss = layoutCssBuf.toString('utf8')

  // Must NOT bundle the 69 EarlySummer CJK @font-face declarations
  const cjkFontFaceMatches = layoutCss.match(/@font-face\{[^}]*font-family:\s*["']?EarlySummer["']?[;}]/g) ?? []
  assert.equal(
    cjkFontFaceMatches.length,
    0,
    `Layout CSS must not bundle EarlySummer CJK @font-face rules, found ${cjkFontFaceMatches.length}`,
  )

  // Critical fonts must remain in Layout CSS
  for (const family of ['Snell-Bold', 'Snell-Black', 'STIX', 'STIX-Italic', 'EarlySummer-Subset']) {
    assert.match(
      layoutCss,
      new RegExp(`@font-face\\{[^}]*font-family:\\s*["']?${family}["']?[;}]`),
      `Layout CSS must keep critical @font-face for ${family}`,
    )
  }
})

test('standalone font-cjk CSS asset contains all 69 EarlySummer rules with font-display swap', async () => {
  const astroFiles = await readdir(ASTRO_DIR)
  const cjkCssFile = astroFiles.find(file => /^font-cjk\.[^/]+\.css$/.test(file))
  assert.ok(cjkCssFile, 'dist/_astro must contain a standalone font-cjk.*.css asset')

  const cjkCss = await readFile(new URL(cjkCssFile, ASTRO_DIR), 'utf8')
  const earlySummerRules = cjkCss.match(/font-family:\s*["']?EarlySummer["']?\s*;/g) ?? []
  assert.equal(earlySummerRules.length, 69, `font-cjk CSS must contain all 69 EarlySummer rules, found ${earlySummerRules.length}`)

  const swapDescriptors = cjkCss.match(/font-display:\s*swap\b/g) ?? []
  assert.equal(swapDescriptors.length, 69, `font-cjk CSS must preserve font-display: swap on all 69 rules, found ${swapDescriptors.length}`)
})

test('HTML pages load font-cjk CSS asynchronously with noscript fallback and scope subset preload to CJK locales', async () => {
  const astroFiles = await readdir(ASTRO_DIR)
  const cjkCssFile = astroFiles.find(file => /^font-cjk\.[^/]+\.css$/.test(file))
  assert.ok(cjkCssFile, 'dist/_astro must contain a standalone font-cjk.*.css asset')
  const expectedHref = `/_astro/${cjkCssFile}`

  const pages = [
    { file: 'index.html', expectSubsetPreload: true },
    { file: 'ja.html', expectSubsetPreload: true },
    { file: 'en.html', expectSubsetPreload: false },
  ]

  for (const { file, expectSubsetPreload } of pages) {
    const rawHtml = await readFile(new URL(file, DIST_DIR), 'utf8')
    const html = parse(rawHtml)

    const subsetPreload = html.querySelector('head link[rel="preload"][href*="EarlySummer-VF-Subset.woff2"]')
    if (expectSubsetPreload) {
      assert.ok(subsetPreload, `${file} (CJK locale) must preload EarlySummer-VF-Subset.woff2`)
      assert.equal(subsetPreload.getAttribute('as'), 'font')
      assert.equal(subsetPreload.getAttribute('type'), 'font/woff2')
    }
    else {
      assert.equal(subsetPreload, null, `${file} (non-CJK locale) must NOT preload EarlySummer-VF-Subset.woff2`)
    }

    const asyncLink = html.querySelector(`head link[rel="stylesheet"][href="${expectedHref}"][media="print"]`)
    assert.ok(asyncLink, `${file} must load ${expectedHref} asynchronously with media="print"`)
    assert.match(asyncLink.getAttribute('onload') ?? '', /this\.media\s*=\s*['"]all['"]/)

    const noscriptHasFallback = html
      .querySelectorAll('head noscript')
      .some((el) => {
        const inner = parse(el.innerHTML)
        return inner.querySelector(`link[rel="stylesheet"][href="${expectedHref}"]`) !== null
      })
    assert.ok(noscriptHasFallback, `${file} must provide a <noscript> stylesheet fallback for ${expectedHref}`)
  }
})

test('public/fonts and dist/fonts exclude build-only .otf fonts and Font Subset List while keeping runtime web fonts', async () => {
  const publicFontsDir = join(REPO_ROOT, 'public/fonts')
  const distFontsDir = join(fileURLToPath(DIST_DIR), 'fonts')

  for (const [label, dir] of [['public/fonts', publicFontsDir], ['dist/fonts', distFontsDir]] as const) {
    const entries = await listRelativeEntries(dir)
    const forbiddenOtf = entries.filter(entry => entry.toLowerCase().endsWith('.otf'))
    const forbiddenSubsetList = entries.filter(entry => entry === 'Font Subset List' || entry.startsWith('Font Subset List/') || entry.endsWith('.py'))

    assert.deepEqual(forbiddenOtf, [], `${label} must not contain build-only .otf fonts`)
    assert.deepEqual(forbiddenSubsetList, [], `${label} must not contain Font Subset List or subsetting scripts`)

    for (const required of [
      'STIX-VF.woff2',
      'STIX-Italic-VF.woff2',
      'Snell-Black-SF.woff2',
      'Snell-Bold-SF.woff2',
      'EarlySummer-VF-Split',
      'EarlySummer-VF-Split/EarlySummer-VF-Subset.woff2',
    ]) {
      assert.ok(entries.includes(required), `${label} must keep runtime web font ${required}`)
    }
  }

  const ogFonts = (await readdir(join(REPO_ROOT, 'assets/og-fonts'))).sort()
  assert.deepEqual(ogFonts, ['NotoSansSC-Bold.otf', 'NotoSansSC-Regular.otf'])

  const pkg = JSON.parse(await readFile(join(REPO_ROOT, 'package.json'), 'utf8')) as { files?: string[] }
  assert.ok(pkg.files?.includes('assets/og-fonts'), 'package.json files must include assets/og-fonts')
})
