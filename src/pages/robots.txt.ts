import type { APIRoute } from 'astro'
import { base, themeConfig } from '@/config'
import { withBase } from '@/utils/base'

const RETRIEVAL_BOTS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
]

const TRAINING_BOTS = [
  'Amazonbot',
  'Applebot-Extended',
  'Bytespider',
  'CCBot',
  'ClaudeBot',
  'Google-Extended',
  'GPTBot',
  'meta-externalagent',
]

export const GET: APIRoute = ({ site }) => {
  const sitemapURL = new URL(withBase('/sitemap-index.xml', base), site)
  const partytown = withBase('/~partytown/', base)
  const lines = [
    'User-agent: *',
    'Content-Signal: search=yes, ai-input=yes, ai-train=no',
    'Allow: /',
    ...(themeConfig.seo?.umamiAnalyticsID ? [`Disallow: ${partytown}`] : []),
    '',
  ]

  for (const bot of RETRIEVAL_BOTS) {
    lines.push(`User-agent: ${bot}`, 'Allow: /', '')
  }

  for (const bot of TRAINING_BOTS) {
    lines.push(`User-agent: ${bot}`, 'Disallow: /', '')
  }

  lines.push(`Sitemap: ${sitemapURL.href}`, '')

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  })
}
