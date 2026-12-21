/// <reference types="astro/client" />
/// <reference path="../.astro/types.d.ts" />

// Pagefind UI type declaration
interface PagefindUIOptions {
  element: string
  showImages?: boolean
  showSubResults?: boolean
  showEmptyFilters?: boolean
  resetStyles?: boolean
  bundlePath?: string
  debounceTimeoutMs?: number
  mergeIndex?: Array<{ bundlePath: string }>
}

interface PagefindUIConstructor {
  new (options: PagefindUIOptions): PagefindUIInstance
}

interface PagefindUIInstance {
  triggerSearch(term: string): void
  destroy(): void
}

declare const PagefindUI: PagefindUIConstructor

declare module 'virtual:retypeset/feed-images' {
  export const feedImages: Record<string, () => Promise<{ default: import('astro').ImageMetadata }>>
}

declare module 'virtual:retypeset/comment-providers' {
  import type { AstroComponentFactory } from 'astro/runtime/server/index.js'

  export const commentProviders: readonly AstroComponentFactory[]
}
