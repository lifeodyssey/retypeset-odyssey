import type { Preset, SourceCodeTransformer } from 'unocss'
import {
  defineConfig,
  parseVariantGroup,
  presetAttributify,
  presetWind3,
  transformerDirectives,
} from 'unocss'
import presetTheme from 'unocss-preset-theme'
import { themeConfig } from './src/config.ts'

const { light, dark } = themeConfig.color

const INLINE_SOURCEMAP_MARKER = 'sourceMappingURL=data:'

/**
 * Strip trailing or mask mid-file inline `sourceMappingURL=data:` comments so
 * UnoCSS's `parseVariantGroup` regex never scans multi-KB base64 payloads,
 * while preserving exact 1:1 character offsets with the original `MagicString`.
 */
export function maskInlineSourceMaps(code: string): string {
  let cursor = code.indexOf(INLINE_SOURCEMAP_MARKER)
  if (cursor === -1) {
    return code
  }

  let chunks: string[] | undefined
  let lastEnd = 0

  while (cursor !== -1) {
    let prefixStart = cursor
    while (prefixStart > 0 && (code[prefixStart - 1] === ' ' || code[prefixStart - 1] === '\t')) {
      prefixStart -= 1
    }

    const isLineComment = prefixStart >= 3 && code.startsWith('//#', prefixStart - 3)
    const isBlockComment = !isLineComment && prefixStart >= 3 && code.startsWith('/*#', prefixStart - 3)

    if (!isLineComment && !isBlockComment) {
      cursor = code.indexOf(INLINE_SOURCEMAP_MARKER, cursor + INLINE_SOURCEMAP_MARKER.length)
      continue
    }

    const commentStart = prefixStart - 3
    let commentEnd = code.length
    if (isLineComment) {
      const nl = code.indexOf('\n', cursor + INLINE_SOURCEMAP_MARKER.length)
      const cr = code.indexOf('\r', cursor + INLINE_SOURCEMAP_MARKER.length)
      if (nl !== -1 && cr !== -1) {
        commentEnd = Math.min(nl, cr)
      }
      else if (nl !== -1) {
        commentEnd = nl
      }
      else if (cr !== -1) {
        commentEnd = cr
      }
    }
    else {
      const closeIdx = code.indexOf('*/', cursor + INLINE_SOURCEMAP_MARKER.length)
      if (closeIdx !== -1) {
        commentEnd = closeIdx + 2
      }
    }

    let trailingIdx = commentEnd
    while (
      trailingIdx < code.length
      && (code[trailingIdx] === '\n'
        || code[trailingIdx] === '\r'
        || code[trailingIdx] === ' '
        || code[trailingIdx] === '\t')
    ) {
      trailingIdx += 1
    }

    if (trailingIdx === code.length) {
      if (!chunks) {
        return code.slice(0, commentStart)
      }
      chunks.push(code.slice(lastEnd, commentStart))
      return chunks.join('')
    }

    chunks ??= []
    chunks.push(code.slice(lastEnd, commentStart))
    chunks.push(' '.repeat(commentEnd - commentStart))
    lastEnd = commentEnd
    cursor = code.indexOf(INLINE_SOURCEMAP_MARKER, commentEnd)
  }

  if (!chunks) {
    return code
  }
  chunks.push(code.slice(lastEnd))
  return chunks.join('')
}

export function transformerVariantGroupSkipSourcemaps(
  options: { separators?: (':' | '-')[] } = {},
): SourceCodeTransformer {
  return {
    name: 'retypeset:transformer-variant-group-skip-sourcemaps',
    enforce: 'pre',
    transform(s) {
      const scannable = maskInlineSourceMaps(s.toString())
      const result = parseVariantGroup(scannable, options.separators)

      if (result.groupsByOffset.size > 0) {
        for (const [offset, group] of result.groupsByOffset) {
          s.overwrite(
            offset,
            offset + group.length,
            group.items.map(item => item.className).join(' '),
          )
        }
      }

      return {
        get highlightAnnotations() {
          return [...result.groupsByOffset.values()].flatMap(group => group.items)
        },
      }
    },
  }
}

export default defineConfig({
  presets: [
    presetWind3(),
    presetAttributify(),
    presetTheme({
      theme: {
        dark: {
          colors: {
            ...dark,
            note: 'oklch(70.7% 0.165 254.624)', // blue-400 (6.57:1)
            tip: 'oklch(76.5% 0.177 163.223)', // emerald-400 (8.96:1)
            important: 'oklch(71.4% 0.203 305.504)', // purple-400 (6.21:1)
            warning: 'oklch(82.8% 0.189 84.429)', // amber-400 (10.09:1)
            caution: 'oklch(70.4% 0.191 22.216)', // red-400 (5.99:1)
          },
        },
      },
    }) as Preset<object>,
  ],
  theme: {
    colors: {
      ...light,
      note: 'oklch(48.8% 0.243 264.376)', // blue-700 (6.07:1)
      tip: 'oklch(48% 0.118 165.612)', // emerald (5.34:1)
      important: 'oklch(49.6% 0.265 301.924)', // purple-700 (6.29:1)
      warning: 'oklch(50% 0.15 48.998)', // amber (5.65:1)
      caution: 'oklch(50.5% 0.213 27.518)', // red-700 (5.71:1)
    },
    fontFamily: {
      title: ['Snell-Black', 'EarlySummer-Subset', 'EarlySummer', 'ui-serif', 'Georgia', 'Cambria', 'Times New Roman', 'Times', 'serif'],
      navbar: ['STIX-Italic', 'EarlySummer-Subset', 'EarlySummer', 'ui-serif', 'Georgia', 'Cambria', 'Times New Roman', 'Times', 'serif'],
      time: ['STIX', 'EarlySummer', 'ui-serif', 'Georgia', 'Cambria', 'Times New Roman', 'Times', 'serif'],
      serif: ['STIX', 'EarlySummer', 'ui-serif', 'Georgia', 'Cambria', 'Times New Roman', 'Times', 'serif'],
    },
  },
  rules: [
    ['scrollbar-hidden', {
      'scrollbar-width': 'none',
      '-ms-overflow-style': 'none',
    }],
  ],
  shortcuts: {
    // Legacy: kept for backwards-compatibility with any consumer override.
    // Internal chrome (Header/Navbar/Button/Footer) now uses `uno-desktop-rail`
    // on the shared parent <aside>, not this on each item.
    'uno-desktop-column': 'fixed right-[max(5rem,calc(50vw-35rem))] w-14rem',
    // The right-rail container. ONE fixed-positioned flex column on desktop
    // holding Header, Navbar, Button as flow children; Footer is fixed to the
    // same right/bottom column geometry after main in DOM. `bottom` stops at
    // the fixed Footer's top edge (5rem bottom offset + 4.078125rem measured
    // 3-paragraph footer height at 14rem width) so rail content can never
    // overlap Footer on short viewports. `min-h-0` lets the flex children
    // shrink; `overflow-y-auto` + `scrollbar-hidden` keeps the column
    // scrollable on very short viewports without a visible scrollbar.
    // NO lg: prefix here — apply via `lg:uno-desktop-rail` at the call site.
    'uno-desktop-rail': 'fixed top-20 bottom-[calc(5rem+4.078125rem)] right-[max(5rem,calc(50vw-35rem))] w-14rem flex flex-col min-h-0 overflow-y-auto scrollbar-hidden',
    'uno-decorative-line': 'mb-4.5 h-0.25 w-10 bg-secondary/25 lg:(mb-6 w-11)',
    'uno-round-border': 'border border-secondary/5 rounded border-solid',
  },
  variants: [
    (matcher) => {
      if (!matcher.startsWith('cjk:')) {
        return matcher
      }
      return {
        matcher: matcher.slice(4),
        selector: s => `${s}:is(:lang(zh), :lang(ja), :lang(ko))`,
      }
    },
  ],
  transformers: [
    transformerDirectives(),
    transformerVariantGroupSkipSourcemaps(),
  ],
})
