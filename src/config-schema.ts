import { z } from 'zod'

/**
 * Theme configuration schema.
 *
 * Mirrors the structure of `default-config.yaml`. Both the default YAML and
 * any user-provided `retypeset.config.yaml` are deep-merged and validated
 * against this schema before being exposed to the theme via the
 * `virtual:retypeset/config` module.
 *
 * Optional groups use pre-parse defaults so their nested fields are populated
 * when the group is omitted, preserving the Zod 3 configuration behavior.
 */

const LanguageCode = z.enum([
  'de',
  'en',
  'es',
  'fr',
  'ja',
  'ko',
  'pl',
  'pt',
  'ru',
  'zh',
  'zh-tw',
])

// A string that can either be a single value (used for all languages) or a
// per-language map. When a map is given, the value for the current locale is
// preferred; missing locales fall back to the i18n defaults in src/i18n/ui.ts.
const LocalizedString = z.union([
  z.string(),
  z.partialRecord(LanguageCode, z.string()),
])

export const ThemeConfigSchema = z.object({
  site: z.object({
    title: z.string(),
    subtitle: LocalizedString.optional().default(''),
    description: z.string().optional().default(''),
    i18nTitle: z.boolean().default(true),
    author: z.string(),
    url: z.string().url(),
    base: z.string().default('/'),
    favicon: z.string().default('/icons/favicon.svg'),
  }),
  color: z.object({
    mode: z.enum(['light', 'dark', 'auto']).default('light'),
    light: z.object({
      primary: z.string(),
      secondary: z.string(),
      muted: z.string().optional().default('oklch(52% 0.005 298)'),
      background: z.string(),
      highlight: z.string(),
    }),
    dark: z.object({
      primary: z.string(),
      secondary: z.string(),
      muted: z.string().optional().default('oklch(64% 0.005 298)'),
      background: z.string(),
      highlight: z.string(),
    }),
  }),
  global: z.object({
    locale: LanguageCode,
    moreLocales: z.array(LanguageCode).default([]),
    fontStyle: z.enum(['sans', 'serif']).default('sans'),
    dateFormat: z
      .enum(['YYYY-MM-DD', 'MM-DD-YYYY', 'DD-MM-YYYY', 'MMM D YYYY', 'D MMM YYYY'])
      .default('YYYY-MM-DD'),
    toc: z.boolean().default(true),
    katex: z.boolean().default(true),
    reduceMotion: z.boolean().default(false),
  }),
  comment: z
    .object({
      enabled: z.boolean().default(false),
      giscus: z
        .object({
          repo: z.string().optional().default(''),
          repoId: z.string().optional().default(''),
          category: z.string().optional().default(''),
          categoryId: z.string().optional().default(''),
          mapping: z
            .enum(['pathname', 'url', 'title', 'og:title'])
            .optional()
            .default('pathname'),
          strict: z.enum(['0', '1']).optional().default('0'),
          reactionsEnabled: z.enum(['0', '1']).optional().default('1'),
          emitMetadata: z.enum(['0', '1']).optional().default('0'),
          inputPosition: z.enum(['top', 'bottom']).optional().default('bottom'),
        })
        .prefault({}),
      twikoo: z
        .object({
          envId: z.string().optional().default(''),
        })
        .prefault({}),
      waline: z
        .object({
          serverURL: z.string().optional().default(''),
          emoji: z.array(z.string()).optional().default([]),
          search: z.boolean().optional().default(false),
          imageUploader: z.boolean().optional().default(false),
        })
        .prefault({}),
    })
    .prefault({}),
  seo: z
    .object({
      twitterID: z.string().optional().default(''),
      verification: z
        .object({
          google: z.string().optional().default(''),
          bing: z.string().optional().default(''),
          yandex: z.string().optional().default(''),
          baidu: z.string().optional().default(''),
        })
        .prefault({}),
      googleAnalyticsID: z.string().optional().default(''),
      umamiAnalyticsID: z.string().optional().default(''),
      cloudflareAnalyticsToken: z.string().optional().default(''),
      follow: z
        .object({
          feedID: z.string().optional().default(''),
          userID: z.string().optional().default(''),
        })
        .prefault({}),
      // Deprecated and ignored: kept for backward-compatible parsing of existing
      // consumer YAML files; never emitted into HTML or client bundles.
      apiflashKey: z.string().optional().default(''),
      person: z
        .object({
          // Overrides `site.author` for the JSON-LD Person name when set.
          name: z.string().optional().default(''),
          alternateName: z.array(z.string()).optional().default([]),
          description: z.string().optional().default(''),
          jobTitle: z.string().optional().default(''),
          email: z.string().optional().default(''),
          // Absolute URL or site-relative path (e.g. `/avatar.png`).
          image: z.string().optional().default(''),
          knowsAbout: z.array(z.string()).optional().default([]),
          alumniOf: z.array(z.string()).optional().default([]),
          worksFor: z.string().optional().default(''),
          sameAs: z.array(z.string().url()).optional().default([]),
        })
        .prefault({}),
      llms: z
        .object({
          // Post slugs listed first in /llms.txt. Empty = recent posts only.
          featured: z.array(z.string()).optional().default([]),
          // Number of recent non-featured posts included after featured posts.
          recentCount: z.number().int().min(0).optional().default(10),
        })
        .prefault({}),
    })
    .prefault({}),
  footer: z.object({
    links: z
      .array(
        z.object({
          name: z.string(),
          url: z.string(),
        }),
      )
      .default([]),
    startYear: z.number().int(),
  }),
  preload: z
    .object({
      imageHostURL: z.string().optional().default(''),
      customGoogleAnalyticsJS: z.string().optional().default(''),
      customUmamiAnalyticsJS: z.string().optional().default(''),
    })
    .prefault({}),
  // Collection settings. Keys are collection names (built-in or auto-discovered
  // folders under `content/`). `enabled` controls whether the collection is
  // built and routed (folders not listed here default to `enabled: true`).
  // `intro` is an optional per-language tagline shown under the collection
  // title on its list page; when omitted, the page falls back to the i18n
  // defaults in src/i18n/ui.ts (e.g. notesIntro, journalsIntro).
  collections: z
    .record(
      z.string(),
      z
        .object({
          enabled: z.boolean().optional().default(true),
          intro: z.partialRecord(LanguageCode, z.string()).optional(),
        })
        .passthrough(),
    )
    .optional()
    .default({}),
  // Rail-quote poem pool. Each language has its own array of short poems
  // shown in the right-rail "marginalia" slot. A stable `id` is required —
  // the RailQuote component's client-side script uses it to track which
  // poems the visitor has already seen via localStorage (per-language),
  // so they don't see the same poem twice until the pool is exhausted.
  // Loaded from default-poems.yaml by the integration; consumers can add
  // or override entries in their own retypeset.config.yaml.
  poems: z
    .partialRecord(
      LanguageCode,
      z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          author: z.string(),
          lines: z.array(z.string()),
        }),
      ),
    )
    .optional()
    .default({}),
})

export type ThemeConfig = z.infer<typeof ThemeConfigSchema>
