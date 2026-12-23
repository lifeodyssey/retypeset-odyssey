import type { SourceCodeTransformer } from 'unocss'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'
import unoConfig, {
  maskInlineSourceMaps,
  transformerVariantGroupSkipSourcemaps,
} from '../uno.config.ts'

type MagicStringInstance = Parameters<SourceCodeTransformer['transform']>[0]
type MagicStringConstructor = new (code: string) => MagicStringInstance

let cachedMagicString: MagicStringConstructor | undefined

async function loadMagicString(): Promise<MagicStringConstructor> {
  if (!cachedMagicString) {
    const require = createRequire(import.meta.url)
    const unocssEntry = require.resolve('unocss')
    const mod = await import(
      require.resolve('magic-string', { paths: [unocssEntry] }),
    ) as { default: MagicStringConstructor }
    cachedMagicString = mod.default
  }
  return cachedMagicString
}

test('uno.config.ts registers custom variant-group transformer with enforce: pre', () => {
  const transformers = unoConfig.transformers ?? []
  const variantGroupTransformer = transformers.find(
    transformer => transformer.name === 'retypeset:transformer-variant-group-skip-sourcemaps',
  )
  assert.ok(variantGroupTransformer, 'Expected custom variant-group transformer in uno.config.ts')
  assert.equal(variantGroupTransformer.enforce, 'pre')

  const rawTransformer = transformers.find(
    transformer => transformer.name === '@unocss/transformer-variant-group',
  )
  assert.equal(rawTransformer, undefined, 'Raw @unocss/transformer-variant-group must not be registered')
})

test('expands variant groups while skipping 16,000-char inline sourcemap in under 50 ms', async () => {
  const MagicString = await loadMagicString()
  const transformer = transformerVariantGroupSkipSourcemaps()
  // Base64 payload with no whitespace or closing paren triggers O(L^2) backtracking in raw transformerVariantGroup.
  const base64Payload = 'eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbInRlc3QuYXN0cm8iXX0+'.repeat(320).slice(0, 16_000)
  const sourceMapLine = `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${base64Payload}`
  const input = [
    'const html = `<div class="mb-4.5 lg:(mb-6 w-11) hover:(text-primary underline)"></div>`',
    sourceMapLine,
  ].join('\n')

  const s = new MagicString(input)
  const start = performance.now()
  const result = await transformer.transform(s, 'Component.astro', {} as never)
  const elapsedMs = performance.now() - start

  assert.equal(s.hasChanged(), true)
  const output = s.toString()
  assert.ok(output.includes('mb-4.5 lg:mb-6 lg:w-11 hover:text-primary hover:underline'))
  assert.ok(output.endsWith(`\n${sourceMapLine}`), 'Inline sourcemap comment must remain intact')
  assert.ok(
    elapsedMs < 50,
    `Expected variant-group transform with 16,000-char inline sourcemap to finish in < 50 ms, took ${elapsedMs.toFixed(1)} ms`,
  )

  const annotations = result?.highlightAnnotations ?? []
  assert.deepEqual(
    annotations.map(item => item.className),
    ['lg:mb-6', 'lg:w-11', 'hover:text-primary', 'hover:underline'],
  )
})

test('preserves exact 1:1 character offsets around mid-file line and block inline sourcemaps', async () => {
  const MagicString = await loadMagicString()
  const transformer = transformerVariantGroupSkipSourcemaps()
  const lineMap = `//# sourceMappingURL=data:application/json;base64,${'A'.repeat(2000)}`
  const blockMap = `/*# sourceMappingURL=data:application/json;base64,${'B'.repeat(2000)} */`
  const input = [
    'const before = "sm:(px-2 py-1)"',
    lineMap,
    'const middle = "md:(px-4 py-2)"',
    blockMap,
    'const after = "lg:(mb-6 w-11)"',
  ].join('\n')

  const masked = maskInlineSourceMaps(input)
  assert.equal(masked.length, input.length, 'Mid-file masking must preserve exact string length')

  const s = new MagicString(input)
  await transformer.transform(s, 'Bundle.js', {} as never)

  assert.equal(s.hasChanged(), true)
  const output = s.toString()
  assert.ok(output.includes('const before = "sm:px-2 sm:py-1"'))
  assert.ok(output.includes(lineMap), 'Mid-file line sourcemap comment must remain intact')
  assert.ok(output.includes('const middle = "md:px-4 md:py-2"'))
  assert.ok(output.includes(blockMap), 'Mid-file block sourcemap comment must remain intact')
  assert.ok(output.includes('const after = "lg:mb-6 lg:w-11"'))
})

test('leaves MagicString unchanged when no variant groups exist', async () => {
  const MagicString = await loadMagicString()
  const transformer = transformerVariantGroupSkipSourcemaps()
  const sourceMapLine = `//# sourceMappingURL=data:application/json;base64,${'C'.repeat(4000)}`
  const input = `const html = '<div class="flex items-center gap-2"></div>'\n${sourceMapLine}`

  const s = new MagicString(input)
  const result = await transformer.transform(s, 'Plain.astro', {} as never)

  assert.equal(s.hasChanged(), false)
  assert.equal(s.toString(), input)
  assert.deepEqual(result?.highlightAnnotations ?? [], [])
})

test('handles trailing block inline sourcemap in CSS files', async () => {
  const MagicString = await loadMagicString()
  const transformer = transformerVariantGroupSkipSourcemaps()
  const blockMap = `/*# sourceMappingURL=data:application/json;base64,${'D'.repeat(4000)} */`
  const input = `.btn { @apply hover:(bg-primary text-background); }\n${blockMap}\n`

  const s = new MagicString(input)
  await transformer.transform(s, 'styles.css', {} as never)

  assert.equal(s.hasChanged(), true)
  assert.equal(
    s.toString(),
    `.btn { @apply hover:bg-primary hover:text-background; }\n${blockMap}\n`,
  )
})
