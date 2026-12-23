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

  // Unused Snell-Bold @font-face must NOT be bundled in Layout CSS
  assert.doesNotMatch(
    layoutCss,
    /@font-face\{[^}]*font-family:\s*["']?Snell-Bold["']?[;}]/,
    'Layout CSS must not include unused Snell-Bold @font-face rule',
  )

  // Critical fonts must remain in Layout CSS
  for (const family of ['Snell-Black', 'STIX', 'STIX-Italic', 'EarlySummer-Subset']) {
    assert.match(
      layoutCss,
      new RegExp(`@font-face\\{[^}]*font-family:\\s*["']?${family}["']?[;}]`),
      `Layout CSS must keep critical @font-face for ${family}`,
    )
  }

  // Unused Snell-Bold binary must not be copied into dist/fonts
  const distFontFiles = await readdir(new URL('fonts/', DIST_DIR))
  assert.equal(
    distFontFiles.includes('Snell-Bold-SF.woff2'),
    false,
    'dist/fonts must not contain unused Snell-Bold-SF.woff2',
  )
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

test('HTML pages gate font-cjk CSS and subset preload to CJK locales and omit decorative or unused serif preloads', async () => {
  const astroFiles = await readdir(ASTRO_DIR)
  const cjkCssFile = astroFiles.find(file => /^font-cjk\.[^/]+\.css$/.test(file))
  assert.ok(cjkCssFile, 'dist/_astro must contain a standalone font-cjk.*.css asset')
  const expectedHref = `/_astro/${cjkCssFile}`

  const pages = [
    { file: 'index.html', expectCjkAssets: true },
    { file: 'ja.html', expectCjkAssets: true },
    { file: 'en.html', expectCjkAssets: false },
  ]

  for (const { file, expectCjkAssets } of pages) {
    const rawHtml = await readFile(new URL(file, DIST_DIR), 'utf8')
    const html = parse(rawHtml)

    for (const excludedFont of [
      'Snell-Bold-SF.woff2',
      'Snell-Black-SF.woff2',
      'STIX-Italic-VF.woff2',
      'STIX-VF.woff2',
    ]) {
      const preload = html.querySelector(`head link[rel="preload"][href*="${excludedFont}"]`)
      assert.equal(preload, null, `${file} must NOT preload ${excludedFont} under default sans config`)
    }

    const subsetPreload = html.querySelector('head link[rel="preload"][href*="EarlySummer-VF-Subset.woff2"]')
    const asyncLink = html.querySelector(`head link[rel="stylesheet"][href="${expectedHref}"][media="print"][data-async-stylesheet]`)
    const anyCjkLink = html.querySelector('head link[rel="stylesheet"][href*="font-cjk"]')
    const noscriptHasFallback = html
      .querySelectorAll('head noscript')
      .some((el) => {
        const inner = parse(el.innerHTML)
        return inner.querySelector(`link[rel="stylesheet"][href="${expectedHref}"]`) !== null
      })

    if (expectCjkAssets) {
      assert.ok(subsetPreload, `${file} (CJK locale) must preload EarlySummer-VF-Subset.woff2`)
      assert.equal(subsetPreload.getAttribute('as'), 'font')
      assert.equal(subsetPreload.getAttribute('type'), 'font/woff2')

      assert.ok(asyncLink, `${file} (CJK locale) must load ${expectedHref} asynchronously with media="print" and data-async-stylesheet`)
      assert.equal(asyncLink.getAttribute('onload'), undefined, `${file} must not use an inline onload handler on ${expectedHref}`)
      assert.ok(noscriptHasFallback, `${file} (CJK locale) must provide a <noscript> stylesheet fallback for ${expectedHref}`)
    }
    else {
      assert.equal(subsetPreload, null, `${file} (non-CJK locale) must NOT preload EarlySummer-VF-Subset.woff2`)
      assert.equal(asyncLink, null, `${file} (non-CJK locale) must NOT load ${expectedHref}`)
      assert.equal(anyCjkLink, null, `${file} (non-CJK locale) must NOT link any font-cjk stylesheet`)
      assert.equal(noscriptHasFallback, false, `${file} (non-CJK locale) must NOT include a <noscript> fallback for ${expectedHref}`)
    }

    const hasStylesheetActivator = html
      .querySelectorAll('head script')
      .some(script => script.rawText.includes('data-async-stylesheet'))
    assert.ok(hasStylesheetActivator, `${file} must include a CSP-safe script to activate deferred stylesheets`)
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
