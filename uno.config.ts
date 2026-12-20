import type { Preset } from 'unocss'
import {
  defineConfig,
  presetAttributify,
  presetWind3,
  transformerDirectives,
  transformerVariantGroup,
} from 'unocss'
import presetTheme from 'unocss-preset-theme'
import { themeConfig } from './src/config.ts'

const { light, dark } = themeConfig.color

export default defineConfig({
  presets: [
    presetWind3(),
    presetAttributify(),
    presetTheme({
      theme: {
        dark: {
          colors: {
            ...dark,
            muted: 'oklch(64% 0.005 298)', // 5.14:1 on dark background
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
      muted: 'oklch(52% 0.005 298)', // 4.91:1 on light background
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
    // holding Header, Navbar, Button, Footer as flow children. Replaces the
    // old pattern where each chrome element independently `fixed top-X` or
    // `bottom-Y` to the same column with hand-tuned offsets that collided.
    // `min-h-0` lets the flex children shrink if the viewport is short.
    // `scrollbar-hidden` (defined in `rules`) hides the overflow scrollbar
    // while keeping the column scrollable on very short viewports.
    // NO lg: prefix here — apply via `lg:uno-desktop-rail` at the call site.
    'uno-desktop-rail': 'fixed top-20 bottom-20 right-[max(5rem,calc(50vw-35rem))] w-14rem flex flex-col min-h-0 overflow-y-auto scrollbar-hidden',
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
    transformerVariantGroup(),
  ],
})
