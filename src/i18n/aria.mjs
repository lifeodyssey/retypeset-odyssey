const KNOWN_LOCALES = new Set([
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

const FILENAME_LOCALE_REGEX = /[.-](zh-tw|zh|en|ja|de|es|fr|ko|pl|pt|ru)\.(?:md|mdx)$/i

export const ariaLabels = {
  en: {
    ariaSiteChrome: 'Site chrome',
    ariaSiteNavigation: 'Site navigation',
    ariaSkipToContent: 'Skip to main content',
    ariaSwitchLanguage: 'Switch website language',
    ariaToggleTheme: 'Switch light/dark theme',
    ariaGoBack: 'Go back',
    ariaBackToTop: 'Back to top',
    ariaClose: 'Close',
    ariaImageViewer: 'Image Viewer',
    ariaZoomImage: 'Zoom image',
    ariaZoomImageWithAlt: 'Zoom image: {alt}',
    ariaYearNavigation: 'Year navigation',
    ariaPagination: 'Pagination',
    ariaPreviousPage: 'Previous page',
    ariaNextPage: 'Next page',
    ariaJumpToPage: 'Jump to page',
    ariaEnterPageNumber: 'Enter page number',
    ariaCopyCode: 'Copy code',
    ariaLinkToHeading: 'Link to {heading}',
  },
  zh: {
    ariaSiteChrome: '站点侧边栏',
    ariaSiteNavigation: '站点导航',
    ariaSkipToContent: '跳至正文',
    ariaSwitchLanguage: '切换网站语言',
    ariaToggleTheme: '切换浅色/深色主题',
    ariaGoBack: '返回上一页',
    ariaBackToTop: '返回顶部',
    ariaClose: '关闭',
    ariaImageViewer: '图片预览',
    ariaZoomImage: '放大查看图片',
    ariaZoomImageWithAlt: '放大查看图片：{alt}',
    ariaYearNavigation: '年份导航',
    ariaPagination: '分页导航',
    ariaPreviousPage: '上一页',
    ariaNextPage: '下一页',
    ariaJumpToPage: '跳转到指定页',
    ariaEnterPageNumber: '输入页码',
    ariaCopyCode: '复制代码',
    ariaLinkToHeading: '链接到 {heading}',
  },
  ja: {
    ariaSiteChrome: 'サイトサイドバー',
    ariaSiteNavigation: 'サイトナビゲーション',
    ariaSkipToContent: '本文へスキップ',
    ariaSwitchLanguage: 'サイトの言語を切り替え',
    ariaToggleTheme: 'ライト/ダークテーマを切り替え',
    ariaGoBack: '前のページへ戻る',
    ariaBackToTop: 'トップへ戻る',
    ariaClose: '閉じる',
    ariaImageViewer: '画像ビューアー',
    ariaZoomImage: '画像を拡大表示',
    ariaZoomImageWithAlt: '画像を拡大表示：{alt}',
    ariaYearNavigation: '年別ナビゲーション',
    ariaPagination: 'ページネーション',
    ariaPreviousPage: '前のページ',
    ariaNextPage: '次のページ',
    ariaJumpToPage: 'ページを指定して移動',
    ariaEnterPageNumber: 'ページ番号を入力',
    ariaCopyCode: 'コードをコピー',
    ariaLinkToHeading: '{heading} へのリンク',
  },
}

/**
 * Normalize a locale string (e.g. 'zh-CN', 'ja-JP', 'en-US') to a lowercase
 * theme locale code.
 */
export function normalizeLocale(locale) {
  if (typeof locale !== 'string') {
    return ''
  }
  const normalized = locale.trim().toLowerCase().replace(/_/g, '-')
  if (!normalized) {
    return ''
  }
  if (normalized === 'zh-tw' || normalized === 'zh-hant' || normalized.startsWith('zh-hant-')) {
    return 'zh-tw'
  }
  if (KNOWN_LOCALES.has(normalized)) {
    return normalized
  }
  const base = normalized.split('-')[0]
  return KNOWN_LOCALES.has(base) ? base : normalized
}

/**
 * Return the localized ARIA label dictionary for a given locale, falling back
 * safely to English for unsupported locales.
 */
export function getAriaLabels(locale) {
  const normalized = normalizeLocale(locale)
  if (normalized && Object.hasOwn(ariaLabels, normalized)) {
    return ariaLabels[normalized]
  }
  const base = normalized.split('-')[0]
  if (base && Object.hasOwn(ariaLabels, base)) {
    return ariaLabels[base]
  }
  return ariaLabels.en
}

/**
 * Format a localized accessible label for a heading anchor link.
 */
export function formatHeadingAnchorLabel(locale, headingText) {
  const template = getAriaLabels(locale).ariaLinkToHeading
  return template.replace('{heading}', headingText)
}

/**
 * Resolve the document locale from a unified/rehype VFile's frontmatter or
 * file path, falling back to `defaultLocale`.
 */
export function resolveVFileLocale(file, defaultLocale = 'en') {
  const frontmatterLang = file?.data?.astro?.frontmatter?.lang
    ?? file?.data?.frontmatter?.lang
  if (typeof frontmatterLang === 'string' && frontmatterLang.trim()) {
    return normalizeLocale(frontmatterLang)
  }

  const filePath = file?.path || file?.history?.[0] || ''
  if (typeof filePath === 'string' && filePath) {
    const match = filePath.match(FILENAME_LOCALE_REGEX)
    if (match?.[1]) {
      return normalizeLocale(match[1])
    }
  }

  return normalizeLocale(defaultLocale) || 'en'
}
