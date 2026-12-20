import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split('\n')
  const out: string[] = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  for (const line of lines) {
    if (!inFence) {
      const open = line.match(/^\s*(`{3,}|~{3,})/)
      if (open) {
        inFence = true
        fenceChar = open[1][0]
        fenceLen = open[1].length
        continue
      }
      out.push(line)
    }
    else {
      const close = line.match(/^\s*(`{3,}|~{3,})\s*$/)
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
        inFence = false
        fenceChar = ''
        fenceLen = 0
      }
    }
  }

  return out.join('\n')
}

test('root llms.txt acts as a trilingual hub with core site and localized index links', async () => {
  const content = await readFile(new URL('../dist/llms.txt', import.meta.url), 'utf8')
  assert.match(content, /\/en\/llms\.txt/)
  assert.match(content, /\/ja\/llms\.txt/)
  assert.match(content, /\/llms-full\.txt/)
  assert.match(content, /\/about/)
  assert.match(content, /\/rss\.xml/)
  assert.match(content, /\/sitemap-index\.xml/)
})

for (const locale of ['en', 'ja']) {
  test(`/${locale}/llms.txt links to localized resources and only ${locale} post URLs`, async () => {
    const content = await readFile(new URL(`../dist/${locale}/llms.txt`, import.meta.url), 'utf8')
    assert.match(content, new RegExp(`/${locale}/llms-full\\.txt`))
    assert.match(content, new RegExp(`/${locale}/rss\\.xml`))
    assert.match(content, new RegExp(`/${locale}/about`))

    const postUrls = [...content.matchAll(/https?:\/\/[^\s)]+\/posts\/[^\s)]+/g)].map(m => m[0])
    for (const url of postUrls) {
      assert.ok(url.includes(`/${locale}/posts/`), `Expected /${locale}/posts/ URL, got ${url}`)
    }
  })
}

for (const file of ['llms-full.txt', 'en/llms-full.txt', 'ja/llms-full.txt']) {
  test(`dist/${file} has clean Markdown without raw comments, footnotes, or colliding ## headings`, async () => {
    const content = await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8')
    const outsideCode = stripFencedCodeBlocks(content).replace(/`[^`]+`/g, '')

    assert.ok(!outsideCode.includes('<!-- more -->'), `${file} must not contain <!-- more -->`)
    assert.doesNotMatch(outsideCode, /<!--[\s\S]*?-->/, `${file} must not contain HTML comments outside code fences`)
    assert.doesNotMatch(outsideCode, /\[\^[^\]]+\]/, `${file} must not contain raw footnote markers outside code`)

    // Each article starts with `## <Title>` followed by `URL: ...`.
    // Verify no `#` or `##` headings appear inside article bodies.
    const h1Lines = outsideCode.split('\n').filter(line => /^#\s+/.test(line))
    const h2Lines = outsideCode.split('\n').filter(line => /^##(?:\s|$)/.test(line))
    const urlLines = outsideCode.split('\n').filter(line => /^URL:\s+/.test(line))
    assert.equal(h1Lines.length, 1, `${file} should have exactly 1 top-level # heading`)
    assert.equal(h2Lines.length, urlLines.length, `${file} H2 count (${h2Lines.length}) must match article count (${urlLines.length})`)
  })
}
