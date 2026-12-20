# Changelog

## 0.2.0 - 2026-12-20

### Breaking Changes

- **Decouple image `alt` text from visible `<figcaption>`** (#31): Markdown images `![Alt text](url)` no longer auto-render a visible `<figcaption>` duplicating the `alt` attribute (WCAG 2.2 SC 1.1.1). To display a visible caption, pass a Markdown image title: `![Alt text](url "Visible caption")` (the `title` attribute is moved to `<figcaption>` and removed from `<img>`). Legacy `![_Alt text](url)` images have their leading `_` stripped from `alt` automatically.

### Upgrade & Deployment Notes

- **Giscus self-hosted theme CSS requires CORS headers** (#43): Giscus now loads theme stylesheets from `${site.url}${base}/giscus/theme-{light,dark}.css` instead of `cdn.jsdelivr.net/.../@master` (falling back to built-in `light`/`dark` on non-HTTPS origins). If you enable `comment.giscus`, configure your static host to send `Access-Control-Allow-Origin: https://giscus.app` for `/giscus/*` (for example in `public/_headers` on Cloudflare Pages or Netlify).
- **Removed `astro-compress`** (#40): Rely on Astro's built-in `compressHTML: true` and Vite production CSS/JS minification instead of post-processing `dist/` with `astro-compress`. Also replaced the undeclared runtime `fast-glob` import in `src/utils/sitemap-lastmod.ts` with `node:fs`.
- **Deprecated `seo.apiflashKey`** (#38): Existing consumer configs containing `seo.apiflashKey` continue to parse with a build-time deprecation warning, but the key is stripped and ignored; non-post pages always use build-time `/og/site.png`.

### Security

- Replace raw HTML string interpolation with HAST nodes, `Object.hasOwn` lookups, and strict URL/ID allowlists in container and leaf directive plugins (#20).
- Stop embedding `seo.apiflashKey` credentials in public HTML `og:image` / `twitter:image` meta tags (#38).
- Serve Giscus theme CSS from the site origin instead of a mutable third-party `@master` CDN URL (#43).
- Exclude `draft: true` posts, notes, and journals from build-time `/og/*.png` generation so unpublished titles/excerpts are never emitted (#47).

### Performance

- Hoist all regular expressions and add two-tier content-hashed memoization in `src/utils/description.ts` (#18).
- Gate KaTeX stylesheet loading on per-page math detection (`remark-has-math.mjs`) (#21).
- Split 69 `EarlySummer` CJK `@font-face` rules into async `font-cjk.css` and scope `EarlySummer-VF-Subset.woff2` preload to CJK locales (#26).
- Defer `/sounds/*.wav` preloading until first qualifying desktop user interaction and guard automated/muted/non-OK responses (#34).
- Pre-index taxonomy lookups and share memoized published-post and science-post loaders in `src/utils/content.ts` (#36).
- Remove `astro-compress` and replace `fast-glob` in `sitemap-lastmod.ts` (#40).
- Apply LCP-aware `loading="eager" fetchpriority="high"` to the first image, `loading="lazy"` to subsequent images, and `decoding="async"` to all Markdown/raw HTML images (#42).
- Add persistent SHA-256 content-hashed OG image caching (`.astro/og-cache`) with automatic stale-entry pruning (#47).
- Assign list `view-transition-name` dynamically on navigation instead of emitting static per-item `<style>` blocks (#49).

### SEO & Feeds

- Track GA4 SPA pageviews via `astro:page-load` with `send_page_view: false` (#28).
- Render Markdown footnotes in RSS/Atom feeds via `markdown-it-footnote` and exclude `/experiments` / `/experiments/*` from `sitemap-0.xml` (#39).
- Add Schema.org `BreadcrumbList`, `ProfilePage`, `wordCount`, `articleSection`, `publisher`, and `og:image:width`/`height` (`1200×630`); unify single-`<h1>` heading hierarchy across pages; fix `isHomePage('/404')` false positive (#45).
- Compute per-page `hreflang` alternates for paginated and category routes, `noindex` empty collection indexes, and align sitemap `hreflang` codes with canonical BCP-47 + `x-default` (#46).
- Strip bare HTTP(S) URLs, autolinks, and Markdown images/reference defs from auto-excerpts with post-`<!-- more -->` fallback (#48).

### Accessibility

- Decouple image `alt` text from `<figcaption>` (#31).
- Centralize localized ARIA labels in `src/i18n/aria.mjs` / `src/i18n/ui.ts` (`getUI`) and fix pagination button semantics and keyboard focus (#33).
- Add WCAG 2.2 SC 4.1.3 live-region status announcements to the code copy button (#35).
- Restore `:focus-visible` outline, close-focus restoration, and localized `aria-label` on Pagefind search inputs (#37).
- Replace `<aside>` rail wrapper with neutral `<div>` so `<header>`, `<nav>`, and `<footer>` remain top-level landmarks; default list titles to `<h2>`; wrap Markdown tables and display equations in keyboard-focusable scrollable regions (#41).
- Increase header/rail icon button layout boxes to `24×24px` (`min-w-6 min-h-6`) to meet WCAG 2.2 SC 2.5.8 (#44).
- Mark active tag filter with `aria-current="page"` in `TagList.astro` (#45).

### CI & Maintenance

- Wire all 24 Node test suites (including directive security, contrast tokens, UI polish, ARIA labels, layout semantics, and production HTML audit checks) into `package.json` and `.github/workflows/ci.yml`.

## 0.1.25 - 2026-11-28

### Fixes

- Preserve explicit consumer `prefetch` configuration (including `prefetch: false`) instead of unconditionally overriding it with viewport prefetching (#16).
- Fix production footer RSS link rendering so localized feed URLs keep their full `/atom.xml` extension (instead of truncating to `/atom.xm`) and opt feed links out of Astro prefetching (#16).

### Security and validation

- Migrate configuration schema validation to patched Zod 4 with compatible defaults and regression tests (#15).

## 0.1.24 - 2026-10-08

### Compatibility

- Requires Astro 7 and Node.js 22.12.0 or newer. The theme configures the Unified Markdown processor, preserving the existing remark/rehype pipeline and HTML whitespace behavior.

### Features

- Preserve the consuming blog's `publicDir` so independently owned HTML documents can ship with CSS, JavaScript, and images. Consumer files override theme defaults in development and static builds.
- Support custom public directories and deployment bases; reject generated-route collisions and prevent theme asset path escapes.

### Security and validation

- Update Astro, MDX, image processing, Markdown rendering, and affected transitive dependencies. Pin KaTeX to the fixed, non-deprecated 0.18.10 release.
- Add five static-asset regression tests and run them in CI and the npm publishing workflow.
- The unresolved `braces@3.0.3` advisory remains visible. Consumer projects still need transitive security overrides because package-local pnpm overrides do not propagate to consumers.
