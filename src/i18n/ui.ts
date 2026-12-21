import type { Language } from '@/i18n/config'
import { ariaLabels } from './aria.mjs'

export interface AriaLabels {
  ariaSiteChrome: string
  ariaSiteNavigation: string
  ariaSkipToContent: string
  ariaSwitchLanguage: string
  ariaToggleTheme: string
  ariaGoBack: string
  ariaBackToTop: string
  ariaClose: string
  ariaImageViewer: string
  ariaZoomImage: string
  ariaZoomImageWithAlt: string
  ariaYearNavigation: string
  ariaPagination: string
  ariaPreviousPage: string
  ariaNextPage: string
  ariaJumpToPage: string
  ariaEnterPageNumber: string
  ariaCopyCode: string
  ariaLinkToHeading: string
}

export interface Translation extends AriaLabels {
  title: string
  subtitle: string
  description: string
  posts: string
  notes?: string
  notesIntro?: string
  notesEmpty?: string
  journals?: string
  journalsIntro?: string
  journalsEmpty?: string
  tags: string
  about: string
  search: string
  searchPlaceholder: string
  searchLoading: string
  searchError: string
  searchNoResults: string
  searchResultsFound: string
  toc: string
  tech?: string
  life?: string
  science?: string
  categories?: string
  categoriesInTotal?: string
  postsInTotal?: string
  tagsInTotal?: string
  timeline?: string
  entriesInTotal?: string
  copyCode?: string
  codeCopied?: string
  codeCopyFailed?: string
  previousPage?: string
  nextPage?: string
  timelineDescription?: string
  tagsDescription?: string
  categoriesDescription?: string
  tagTitle?: string
  tagDescription?: string
  categoryDescription?: string
}

export const ui: Record<Language, Translation> = {
  'de': {
    ...ariaLabels.en,
    title: 'Neusatz',
    subtitle: 'Die Schönheit der Typografie wiederbeleben',
    description: 'Retypeset ist ein statisches Blog-Theme basierend auf dem Astro-Framework, auf Deutsch bekannt als "Neusatz". Dieses Theme, inspiriert von traditioneller Typografie, etabliert einen neuen visuellen Standard und gestaltet alle Seiten neu, um ein Leseerlebnis ähnlich dem gedruckter Bücher zu schaffen und die Schönheit des Satzes wiederzubeleben. Jedes Element ist bis ins kleinste Detail durchdacht, Eleganz zeigt sich auch im kleinsten Raum.',
    posts: 'Beiträge',
    tags: 'Schlagwörter',
    about: 'Über',
    search: 'Suche',
    searchPlaceholder: 'Suchbegriff eingeben...',
    searchLoading: 'Suche wird geladen…',
    searchError: 'Die Suche ist derzeit nicht verfügbar. Bitte versuche es später erneut.',
    searchNoResults: 'Keine Ergebnisse gefunden',
    searchResultsFound: 'Ergebnisse gefunden',
    toc: 'Inhaltsverzeichnis',
  },
  'en': {
    ...ariaLabels.en,
    title: 'Life Odyssey',
    subtitle: 'A journey through life, technology, and reflections',
    description: 'A personal blog about life, technology, and reflections.',
    posts: 'Posts',
    notes: 'Notes',
    notesIntro: 'Personal study notes (often rough, incomplete, and subject to change).',
    notesEmpty: 'No notes yet.',
    journals: 'Journal',
    journalsIntro: 'Personal journal entries (diary-like and unpolished).',
    journalsEmpty: 'No journal entries yet.',
    tags: 'Tags',
    about: 'About',
    search: 'Search',
    searchPlaceholder: 'Type to search...',
    searchLoading: 'Loading search…',
    searchError: 'Search is unavailable right now. Please try again later.',
    searchNoResults: 'No results found',
    searchResultsFound: 'results found',
    toc: 'Table of Contents',
    tech: 'Tech',
    life: 'Life',
    science: 'Science',
    categories: 'Categories',
    categoriesInTotal: 'categories in total',
    postsInTotal: 'posts in total',
    tagsInTotal: 'tags in total',
    timeline: 'Timeline',
    entriesInTotal: 'entries in total',
    copyCode: 'Copy code',
    codeCopied: 'Code copied to clipboard',
    codeCopyFailed: 'Failed to copy code',
    previousPage: 'Previous',
    nextPage: 'Next',
    timelineDescription: 'Browse all posts, study notes, and journal entries chronologically by year.',
    tagsDescription: 'Browse all blog posts and notes organized by topic tags.',
    categoriesDescription: 'Browse blog posts grouped by system and custom categories.',
    tagTitle: 'Tag: {tag}',
    tagDescription: 'Browse all posts and notes tagged with "{tag}".',
    categoryDescription: 'Browse all posts in the "{category}" category.',
  },
  'es': {
    ...ariaLabels.en,
    title: 'Retipografía',
    subtitle: 'Reviviendo la belleza tipográfica',
    description: 'Retypeset es un tema de blog estático basado en el framework Astro. Inspirado por Typography, Retypeset establece un nuevo estándar visual y reimagina el diseño de todas las páginas, creando una experiencia de lectura similar a la de los libros impresos, reviviendo la belleza de la tipografía. Detalles en cada mirada, elegancia en cada espacio.',
    posts: 'Artículos',
    tags: 'Etiquetas',
    about: 'Sobre',
    search: 'Buscar',
    searchPlaceholder: 'Escribe para buscar...',
    searchLoading: 'Cargando búsqueda…',
    searchError: 'La búsqueda no está disponible en este momento. Inténtalo de nuevo más tarde.',
    searchNoResults: 'No se encontraron resultados',
    searchResultsFound: 'resultados encontrados',
    toc: 'Índice',
  },
  'fr': {
    ...ariaLabels.en,
    title: 'Retypographie',
    subtitle: 'Raviver la beauté de la typographie',
    description: 'Retypeset est un thème de blog statique basé sur le framework Astro, connu en français sous le nom de "Retypographie". Ce thème, inspiré par la typographie traditionnelle, établit une nouvelle norme visuelle et réorganise toutes les pages pour créer une expérience de lecture semblable à celle des livres imprimés, ravivant ainsi la beauté de la mise en page. Chaque élément est soigné dans les moindres détails, l\'élégance se manifeste dans les plus petits espaces.',
    posts: 'Articles',
    tags: 'Étiquettes',
    about: 'À propos',
    search: 'Recherche',
    searchPlaceholder: 'Tapez pour rechercher...',
    searchLoading: 'Chargement de la recherche…',
    searchError: 'La recherche est indisponible pour le moment. Veuillez réessayer plus tard.',
    searchNoResults: 'Aucun résultat trouvé',
    searchResultsFound: 'résultats trouvés',
    toc: 'Table des matières',
  },
  'ja': {
    ...ariaLabels.ja,
    title: 'Life Odyssey',
    subtitle: '人生、技術、そして思索の旅',
    description: '人生、技術、思索についての個人ブログ。',
    posts: '記事',
    notes: 'ノート',
    notesIntro: '学習・問題演習中の個人メモです。未整理・未完成の内容が含まれ、予告なく更新されます。',
    notesEmpty: 'ノートはまだありません。',
    journals: '日記',
    journalsIntro: '日々の記録です（私的な内容を含み、未整理なことがあります）。',
    journalsEmpty: '日記はまだありません。',
    tags: 'タグ',
    about: '概要',
    search: '検索',
    searchPlaceholder: '検索キーワードを入力...',
    searchLoading: '検索を読み込んでいます…',
    searchError: '検索を読み込めませんでした。しばらくしてからもう一度お試しください。',
    searchNoResults: '結果が見つかりません',
    searchResultsFound: '件の結果',
    toc: '目次',
    tech: '技術',
    life: '生活',
    science: '科学',
    categories: 'カテゴリー',
    categoriesInTotal: '件のカテゴリー',
    postsInTotal: '件の記事',
    tagsInTotal: '個のタグ',
    timeline: 'タイムライン',
    entriesInTotal: '件のエントリー',
    copyCode: 'コードをコピー',
    codeCopied: 'コードをクリップボードにコピーしました',
    codeCopyFailed: 'コードのコピーに失敗しました',
    previousPage: '前のページ',
    nextPage: '次のページ',
    timelineDescription: 'すべての記事、ノート、日記を年別のタイムラインで一覧表示します。',
    tagsDescription: 'トピック別のタグからすべての記事やノートを探索できます。',
    categoriesDescription: '技術・科学・生活などのカテゴリー別に記事を一覧表示します。',
    tagTitle: 'タグ：{tag}',
    tagDescription: 'タグ「{tag}」が付いた記事とノートの一覧。',
    categoryDescription: 'カテゴリー「{category}」に属する記事の一覧。',
  },
  'ko': {
    ...ariaLabels.en,
    title: '재조판',
    subtitle: '판형의 아름다움을 재현하다',
    description: 'Retypeset은 Astro 프레임워크를 기반으로 한 정적 블로그 테마로, 한국어로는 "재조판"이라고 합니다. 이 테마는 활판 인쇄에서 디자인 영감을 얻어, 새로운 시각적 기준을 확립하고 모든 페이지를 재구성하여 종이책과 같은 독서 경험을 제공하며 판형의 아름다움을 되살립니다. 모든 것이 세부적인 디테일이며, 작은 공간에서도 우아함이 느껴집니다.',
    posts: '게시물',
    tags: '태그',
    about: '소개',
    search: '검색',
    searchPlaceholder: '검색어를 입력하세요...',
    searchLoading: '검색을 불러오는 중…',
    searchError: '지금은 검색을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.',
    searchNoResults: '결과를 찾을 수 없습니다',
    searchResultsFound: '개의 결과',
    toc: '목차',
  },
  'pl': {
    ...ariaLabels.en,
    title: 'Przeskład',
    subtitle: 'Ożywiając piękno typografii',
    description: 'Retypeset to statyczny motyw bloga oparty na frameworku Astro, w języku polskim znany jako "Przeskład". Ten motyw, inspirowany typografią drukarską, ustanawia nowy standard wizualny i reorganizuje wszystkie strony, tworząc doświadczenie czytelnicze przypominające papierowe książki, przywracając piękno układu tekstu. Każdy element jest dopracowany w szczegółach, elegancja zawarta w najmniejszej przestrzeni.',
    posts: 'Artykuły',
    tags: 'Tagi',
    about: 'O stronie',
    search: 'Szukaj',
    searchPlaceholder: 'Wpisz, aby wyszukać...',
    searchLoading: 'Ładowanie wyszukiwania…',
    searchError: 'Wyszukiwanie jest chwilowo niedostępne. Spróbuj ponownie później.',
    searchNoResults: 'Nie znaleziono wyników',
    searchResultsFound: 'wyników',
    toc: 'Spis treści',
  },
  'pt': {
    ...ariaLabels.en,
    title: 'Retipografia',
    subtitle: 'Reviva a beleza da tipografia',
    description: 'Retypeset é um tema de blog estático baseado no framework Astro. Inspirado pela tipografia, o Retypeset estabelece um novo padrão visual e reimagina o layout de todas as páginas, criando uma experiência de leitura reminiscente de livros físicos, revivendo a beleza da tipografia. Cada detalhe é visível, elegância em cada espaço.',
    posts: 'Artigos',
    tags: 'Tags',
    about: 'Sobre',
    search: 'Pesquisar',
    searchPlaceholder: 'Digite para pesquisar...',
    searchLoading: 'Carregando busca…',
    searchError: 'A busca está indisponível no momento. Tente novamente mais tarde.',
    searchNoResults: 'Nenhum resultado encontrado',
    searchResultsFound: 'resultados encontrados',
    toc: 'Sumário',
  },
  'ru': {
    ...ariaLabels.en,
    title: 'Переверстка',
    subtitle: 'Возрождая красоту типографики',
    description: 'Retypeset — это статическая тема блога, основанная на фреймворке Astro. Вдохновленная Typography, Retypeset устанавливает новый визуальный стандарт и переосмысливает компоновку всех страниц, создавая опыт чтения, напоминающий печатные книги, возрождая красоту типографики. Детали в каждом взгляде, элегантность в каждом пространстве.',
    posts: 'Посты',
    tags: 'Теги',
    about: 'О себе',
    search: 'Поиск',
    searchPlaceholder: 'Введите для поиска...',
    searchLoading: 'Загрузка поиска…',
    searchError: 'Поиск сейчас недоступен. Попробуйте позже.',
    searchResultsFound: 'результатов',
    searchNoResults: 'Результаты не найдены',
    toc: 'Оглавление',
  },
  'zh': {
    ...ariaLabels.zh,
    title: 'Life Odyssey',
    subtitle: '记录生活、技术与思考的个人博客',
    description: '关于生活、技术与思考的个人博客。',
    posts: '文章',
    notes: '笔记',
    notesIntro: '个人学习笔记（粗糙、不完整，可能随时更新）。',
    notesEmpty: '还没有笔记。',
    journals: '日记',
    journalsIntro: '个人日记（未整理的随笔）。',
    journalsEmpty: '还没有日记。',
    tags: '标签',
    about: '关于',
    search: '搜索',
    searchPlaceholder: '输入关键词搜索...',
    searchLoading: '正在加载搜索…',
    searchError: '搜索暂时无法使用，请稍后重试。',
    searchNoResults: '没有找到结果',
    searchResultsFound: '个结果',
    toc: '目录',
    tech: '技术',
    life: '生活',
    science: '科研',
    categories: '分类',
    categoriesInTotal: '个分类',
    postsInTotal: '篇文章',
    tagsInTotal: '个标签',
    timeline: '时间线',
    entriesInTotal: '条记录',
    copyCode: '复制代码',
    codeCopied: '代码已复制到剪贴板',
    codeCopyFailed: '复制代码失败',
    previousPage: '上一页',
    nextPage: '下一页',
    timelineDescription: '按年份浏览所有文章、笔记与日记的时间线归档。',
    tagsDescription: '按标签浏览博客中的所有技术、科研与生活主题文章。',
    categoriesDescription: '按分类浏览博客中的技术、科研与生活等主题专栏。',
    tagTitle: '标签：{tag}',
    tagDescription: '浏览标签「{tag}」下的全部文章与相关内容。',
    categoryDescription: '浏览「{category}」分类下的全部文章。',
  },
  'zh-tw': {
    ...ariaLabels.en,
    title: '重新編排',
    subtitle: '再現版式之美',
    description: 'Retypeset是一款基於Astro框架的靜態部落格主題，中文名為重新編排。本主題以活版印字為設計靈感，通過建立全新的視覺規範，對所有頁面進行重新編排，打造紙質書頁般的閱讀體驗，再現版式之美。所見皆為細節，方寸盡顯優雅。',
    posts: '文章',
    tags: '標籤',
    about: '關於',
    search: '搜尋',
    searchPlaceholder: '輸入關鍵字搜尋...',
    searchLoading: '正在載入搜尋…',
    searchError: '搜尋暫時無法使用，請稍後重試。',
    searchNoResults: '沒有找到結果',
    searchResultsFound: '個結果',
    toc: '目錄',
    tech: '技術',
    life: '生活',
    science: '科研',
    categories: '分類',
    categoriesInTotal: '個分類',
    postsInTotal: '篇文章',
    tagsInTotal: '個標籤',
    timeline: '時間線',
    entriesInTotal: '條記錄',
    copyCode: '複製程式碼',
    codeCopied: '程式碼已複製到剪貼簿',
    codeCopyFailed: '複製程式碼失敗',
    timelineDescription: '按年份瀏覽所有文章、筆記與日記的時間線歸檔。',
    tagsDescription: '按標籤瀏覽部落格中的所有技術、科研與生活主題文章。',
    categoriesDescription: '按分類瀏覽部落格中的技術、科研與生活等主題專欄。',
    tagTitle: '標籤：{tag}',
    tagDescription: '瀏覽標籤「{tag}」下的全部文章與相關內容。',
    categoryDescription: '瀏覽「{category}」分類下的全部文章。',
  },
}

export function getUI(lang: string): Translation {
  return ui[lang as Language] ?? ui.en
}
