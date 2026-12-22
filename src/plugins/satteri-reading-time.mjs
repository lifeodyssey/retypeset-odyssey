import { countWords, estimateReadingTime } from './remark-reading-time.mjs'

export function satteriReadingTime() {
  return {
    name: 'satteri-reading-time',
    after(root, ctx) {
      const frontmatter = ctx.data?.astro?.frontmatter
      if (!frontmatter) {
        return
      }

      const textOnPage = ctx.textContent(root)
      frontmatter.minutes = estimateReadingTime(textOnPage)
      frontmatter.words = countWords(textOnPage)
    },
  }
}
