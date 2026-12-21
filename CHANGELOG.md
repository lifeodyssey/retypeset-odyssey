# Changelog

## 0.3.0 - 2026-12-21

### Upgrade & Deployment Notes

- **CSP-safe deferred stylesheets (no inline `onload` handlers)** (#58, #68): Deferred CJK font and KaTeX `<link rel="stylesheet" media="print">` tags no longer emit inline `onload="this.media='all'"` attributes. Instead, they carry `data-async-stylesheet` and are activated inside the existing deterministic `<head>` `<script is:inline>` block (including across Astro View Transitions via `astro:after-swap`, with `<noscript>` fallbacks intact; `#68` also gates `#post-content` soft-navigation animations in the same head script). Consumers enforcing strict SHA-256 `script-src` CSP policies (without `'unsafe-inline'`) can drop legacy `onload` bridges and hash the updated `<head>` inline script at build time; consumers keeping `'unsafe-inline'` require no changes.
- **Removed unused `Snell-Bold` font asset and moved build-only OG fonts out of `public/fonts`** (#52, #67): Deleted `public/fonts/Snell-Bold-SF.woff2` (47.8 KiB), its `@font-face` rule in `src/styles/font.css`, and its `<link rel="preload">` in `Head.astro` because `font-time` already resolves to `STIX` (#52). Moved build-only OG `.otf` fonts (`NotoSansSC-Bold.otf`, `NotoSansSC-Regular.otf`) to `assets/og-fonts/` (published in the npm tarball and resolved via `themeRoot`) and moved font-subsetting helper files to `tools/font-subset/` so they are no longer copied into `dist/fonts/` (#67).
- **New `color.{light,dark}.muted` config tokens & visible AA contrast lift** (#57): Added optional `color.light.muted` (default `oklch(52% 0.005 298)`, 4.91:1 on light bg) and `color.dark.muted` (default `oklch(64% 0.005 298)`, 5.14:1 on dark bg) to `default-config.yaml`, `src/config.ts`, and `ThemeConfigSchema`, migrating muted dates, TOC links/toggle, code line numbers, and comment placeholders from low-contrast alpha modifiers (`c-secondary/70`, `/65`, `/40`, `/25`) to full-opacity `c-muted`. Existing consumer YAML configs omitting `muted` remain fully backwards-compatible via schema defaults.
- **Automatic Markdown heading demotion on non-`about` content** (#63): `rehypeDemoteHeadings` shifts body headings (`h1`..`h5` -> `h2`..`h6`) whenever a post, note, journal, or dynamic collection document contains an `<h1>` (since templates already render `<h1 class="post-title">`). Files under `content/about/` are excluded so about pages keep their single `<h1>`.

### Security

- Remove inline `onload` event handlers from deferred CJK font and KaTeX stylesheet links in `src/layouts/Head.astro` and activate them via the existing head script (`data-async-stylesheet` + `astro:after-swap`) to support strict SHA-256 CSP without `'unsafe-inline'` (#58).
- Sanitize feed item titles and escape HTML in feed descriptions across Atom 1.0 and RSS 2.0 feeds (`src/utils/feed.ts`, `src/utils/feed-markdown.ts`, `src/utils/description.ts`), stripping raw/reconstructed HTML tags, keeping plain-text punctuation (`&`, `'`, `"`) intact in RSS CDATA titles, and emitting RFC 4287 plain-text Atom `<title>` nodes so neither RSS/Atom readers nor XSLT previews suffer HTML injection or literal `&amp;`/`&#39;` entity corruption (#53).
- Add explicit read-only `permissions: contents: read` to `.github/workflows/ci.yml` (#51).

### Performance

- Gate comment provider imports (`Giscus`, `Twikoo`, `Waline`) behind a build-time Vite virtual module (`virtual:retypeset/comment-providers` in `integration.ts`) so disabled providers and their static `?url` JS/CSS bundles (~1.32 MiB raw) never enter the Vite graph or `dist/_astro/` (#59).
- Remove the unused `Snell-Bold-SF.woff2` preload, `@font-face` rule, and binary asset, saving 47.8 KiB of initial font preload payload per page (#52).
- Move build-only OG `.otf` fonts to `assets/og-fonts/` and subsetting tools to `tools/font-subset/`, preventing ~16 MB of non-runtime assets from being copied into `dist/fonts/` (#67).
- Gate capped `#post-content` fade-in animations (first 7 blocks) to soft navigations (`html[data-soft-nav]`) so cold loads paint immediately at `opacity: 1` with no LCP animation delay (#68).
- Compute reading time synchronously from raw Markdown entry bodies (`src/utils/reading-time.ts`) in listing/taxonomy helpers without invoking full Astro `render()` (#70).
- Memoize feed generation per locale across RSS and Atom and parallelize per-post feed rendering while preserving deterministic item order (#65).
- Replace the wildcard `import.meta.glob('/content/posts/**/*.{jpeg,jpg,png,gif,webp}')` in `src/utils/feed.ts` with a referenced-only `virtual:retypeset/feed-images` module (`src/utils/feed-images.ts`) with dev-server invalidation and path-traversal/symlink guards (#69).
- Scope non-passive `wheel` listeners to `.gallery-container` elements via `AbortController` with `astro:before-swap` cleanup instead of registering a document-level scroll-blocking listener (#62).
- Batch `ImageZoom` image dimension reads before DOM trigger wrapping to eliminate per-image layout thrashing on multi-image posts (#66).

### SEO & Feeds

- Compute `noindex` (`noindexProp || shouldNoindex(...)`) before `omitHreflang` in `src/layouts/Head.astro` so auto-noindexed routes (`/search`, paginated pages, `/tags/<tag>`, `/categories/<cat>`) consistently omit `hreflang`, `x-default`, and `og:locale:alternate` while keeping `noindex, follow`, `og:locale`, and self-referencing `canonical` (#56).
- Add localized paginated homepage titles (`${posts} - ${page}`) for page 2+ in `src/pages/[...lang]/[...page].astro` to eliminate duplicate homepage `<title>` tags (#56).
- Derive deterministic feed-level `updated` / `lastBuildDate` timestamps from the newest post `updated ?? published` date and inject canonical BCP-47 `xml:lang` onto Atom `<feed>` elements (#61).

### Accessibility

- Add `rehypeDemoteHeadings` (`src/plugins/rehype-demote-headings.mjs`) before `rehypeSlug` to prevent duplicate `<h1>` elements on non-about articles while keeping TOC depth normalization intact (#63).
- Localize visible pagination labels (`Previous`/`Next`, `上一页`/`下一页`, `前のページ`/`次のページ`) in `src/components/Pagination.astro` and `src/i18n/ui.ts` to match accessible names (WCAG 2.2 SC 2.5.3 Label in Name) (#64).
- Migrate muted text, code line numbers, TOC labels, and Twikoo/Waline placeholders to the semantic `c-muted` token and enforce WCAG 2.2 AA (`>= 4.5:1`) via a static foreground-alpha regression guard in `tests/contrast-tokens.node.ts` (#57).
- Enforce `>= 24px` (`min-h-6`) TOC link target heights (WCAG 2.2 SC 2.5.8), mark hidden floating reading controls `inert` and `hidden` across scroll and `1280px` breakpoints, manage floating drawer open/close focus restoration, and respect `prefers-reduced-motion` / `.reduce-motion` (#54).
- Centralize a debounced `sr-only` `role="status"` `aria-live="polite"` region inside `src/utils/pagefind.ts` with transient-loading filtering, rAF re-announcement for identical counts, and View Transitions cleanup (`astro:before-swap`) (#55).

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
