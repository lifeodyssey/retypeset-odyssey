import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { parse } from 'yaml'

const ROOT = resolve(import.meta.dirname, '..')

function parseOklch(value: string): { l: number, c: number, h: number, alpha: number } {
  const match = value.trim().match(/^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/)
  assert.ok(match, `Expected oklch() token, got: ${value}`)
  const l = match[1].endsWith('%') ? Number.parseFloat(match[1]) / 100 : Number.parseFloat(match[1])
  const c = Number.parseFloat(match[2])
  const h = Number.parseFloat(match[3])
  const alpha = match[4]
    ? (match[4].endsWith('%') ? Number.parseFloat(match[4]) / 100 : Number.parseFloat(match[4]))
    : 1
  return { l, c, h, alpha }
}

function oklchToSrgb(lVal: number, cVal: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180
  const a = cVal * Math.cos(h)
  const b = cVal * Math.sin(h)

  const l_ = lVal + 0.3963377774 * a + 0.2158037573 * b
  const m_ = lVal - 0.1055613458 * a - 0.0638541728 * b
  const s_ = lVal - 0.0894841775 * a - 1.2914855480 * b

  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3

  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055)

  return [
    gamma(clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    gamma(clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    gamma(clamp(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)),
  ]
}

function hexToSrgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    Number.parseInt(clean.slice(0, 2), 16) / 255,
    Number.parseInt(clean.slice(2, 4), 16) / 255,
    Number.parseInt(clean.slice(4, 6), 16) / 255,
  ]
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrastRatio(c1: [number, number, number], c2: [number, number, number]): number {
  const l1 = relativeLuminance(c1)
  const l2 = relativeLuminance(c2)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function extractColorBlock(source: string, anchor: string): Record<string, string> {
  const start = source.indexOf(anchor)
  assert.notEqual(start, -1, `Could not locate ${anchor} in uno.config.ts`)
  const closeBrace = source.indexOf('}', start)
  const block = source.slice(start, closeBrace)
  const entries: Record<string, string> = {}
  for (const match of block.matchAll(/(\w+):\s*'([^']+)'/g)) {
    entries[match[1]] = match[2]
  }
  return entries
}

test('muted and admonition tokens in uno.config.ts are full-opacity and meet WCAG AA 4.5:1', () => {
  const defaultConfig = parse(readFileSync(resolve(ROOT, 'default-config.yaml'), 'utf8'))
  const unoSource = readFileSync(resolve(ROOT, 'uno.config.ts'), 'utf8')

  const lightBgParsed = parseOklch(defaultConfig.color.light.background)
  const darkBgParsed = parseOklch(defaultConfig.color.dark.background)
  const lightBg = oklchToSrgb(lightBgParsed.l, lightBgParsed.c, lightBgParsed.h)
  const darkBg = oklchToSrgb(darkBgParsed.l, darkBgParsed.c, darkBgParsed.h)

  const darkTokens = extractColorBlock(unoSource, '...dark,')
  const lightTokens = extractColorBlock(unoSource, '...light,')
  const requiredTokens = ['muted', 'note', 'tip', 'important', 'warning', 'caution']

  for (const name of requiredTokens) {
    assert.ok(lightTokens[name], `Missing light token: ${name}`)
    assert.ok(darkTokens[name], `Missing dark token: ${name}`)

    const lightColor = parseOklch(lightTokens[name])
    assert.equal(lightColor.alpha, 1, `Light ${name} token must be full opacity`)
    const lightRatio = contrastRatio(oklchToSrgb(lightColor.l, lightColor.c, lightColor.h), lightBg)
    assert.ok(lightRatio >= 4.5, `Light ${name} contrast ${lightRatio.toFixed(2)}:1 is below 4.5:1`)

    const darkColor = parseOklch(darkTokens[name])
    assert.equal(darkColor.alpha, 1, `Dark ${name} token must be full opacity`)
    const darkRatio = contrastRatio(oklchToSrgb(darkColor.l, darkColor.c, darkColor.h), darkBg)
    assert.ok(darkRatio >= 4.5, `Dark ${name} contrast ${darkRatio.toFixed(2)}:1 is below 4.5:1`)
  }
})

test('Mermaid dark themeVariables in MediaEmbed.astro meet WCAG AA 4.5:1', () => {
  const source = readFileSync(resolve(ROOT, 'src/components/Widgets/MediaEmbed.astro'), 'utf8')
  const bgMatch = source.match(/edgeLabelBackground:\s*'(#[0-9a-fA-F]{6})'/)
  const textMatch = source.match(/textColor:\s*'(#[0-9a-fA-F]{6})'/)
  assert.ok(bgMatch, 'Missing edgeLabelBackground in MediaEmbed.astro')
  assert.ok(textMatch, 'Missing textColor in MediaEmbed.astro')

  const ratio = contrastRatio(hexToSrgb(textMatch[1]), hexToSrgb(bgMatch[1]))
  assert.ok(ratio >= 4.5, `Mermaid dark edge label contrast ${ratio.toFixed(2)}:1 is below 4.5:1`)
})
