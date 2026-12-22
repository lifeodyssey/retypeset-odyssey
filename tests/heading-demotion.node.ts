import assert from 'node:assert/strict'
import test from 'node:test'
import { satteri } from '@astrojs/markdown-satteri'
import { parse } from 'node-html-parser'
import { isAboutContentFile, rehypeDemoteHeadings } from '../src/plugins/rehype-demote-headings.mjs'
import { satteriDemoteHeadings } from '../src/plugins/satteri-demote-headings.mjs'
import { satteriHeadingAnchor } from '../src/plugins/satteri-heading-anchor.mjs'

async function renderMarkdown(markdown: string, fileURL?: string) {
  const factory = satteri({
    hastPlugins: [
      satteriDemoteHeadings(),
      satteriHeadingAnchor({ defaultLocale: 'en' }),
    ],
  })
  const renderer = await factory.createRenderer({})
  const result = await renderer.render(markdown, {
    fileURL: fileURL ? new URL(`file://${fileURL}`) : undefined,
  })
  return {
    doc: parse(result.code),
    headings: result.metadata.headings,
  }
}

function makeHeadingTree(tags: string[]) {
  return {
    type: 'root',
    children: tags.map((tagName, index) => ({
      type: 'element',
      tagName,
      properties: {},
      children: [{ type: 'text', value: `Heading ${index + 1}` }],
    })),
  }
}

test('demotes h1 through h5 by one level and clamps h6 to h6 when document contains h1', () => {
  const tree = makeHeadingTree(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
  rehypeDemoteHeadings()(tree, { path: '/repo/content/posts/demo.md' })

  assert.deepEqual(
    tree.children.map(node => node.tagName),
    ['h2', 'h3', 'h4', 'h5', 'h6', 'h6'],
  )
})

test('demotes nested headings inside blockquotes or containers when document contains h1', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'h1',
        properties: {},
        children: [{ type: 'text', value: 'Top' }],
      },
      {
        type: 'element',
        tagName: 'blockquote',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'h2',
            properties: {},
            children: [{ type: 'text', value: 'Quoted' }],
          },
        ],
      },
    ],
  }

  rehypeDemoteHeadings()(tree, { path: '/repo/content/journals/entry.md' })

  assert.equal(tree.children[0].tagName, 'h2')
  assert.equal((tree.children[1].children[0] as any).tagName, 'h3')
})

test('leaves documents without h1 completely unchanged', () => {
  const tree = makeHeadingTree(['h2', 'h3', 'h4', 'h5', 'h6'])
  rehypeDemoteHeadings()(tree, { path: '/repo/content/posts/already-h2.md' })

  assert.deepEqual(
    tree.children.map(node => node.tagName),
    ['h2', 'h3', 'h4', 'h5', 'h6'],
  )
})

test('excludes about collection files across POSIX, relative, Windows, and history[0] paths', () => {
  const aboutFiles = [
    { path: '/repo/content/about/en.md' },
    { path: '/repo/content/about/zh.md' },
    { path: '/repo/content/about/ja.md' },
    { path: 'content/about/en.md' },
    { path: 'C:\\Users\\dev\\Blog-src\\content\\about\\en.md' },
    { history: ['/repo/content/about/en.md'] },
    { path: new URL('file:///repo/content/about/en.md') },
  ]

  for (const file of aboutFiles) {
    assert.equal(isAboutContentFile(file), true, `expected ${JSON.stringify(file)} to be excluded as about content`)
    const tree = makeHeadingTree(['h1', 'h2', 'h3'])
    rehypeDemoteHeadings()(tree, file)
    assert.deepEqual(
      tree.children.map(node => node.tagName),
      ['h1', 'h2', 'h3'],
      `expected headings to remain untouched for ${JSON.stringify(file)}`,
    )
  }
})

test('does not exclude non-about files whose names or folders contain "about"', () => {
  const nonAboutFiles = [
    { path: '/repo/content/posts/about-me.md' },
    { path: '/repo/content/posts/about/intro.md' },
    { path: '/repo/content/about-us/index.md' },
    { path: '/repo/content/notes/talking-about-ai.md' },
    { path: '/repo/content/journals/My-grind.md' },
    {},
    undefined,
  ]

  for (const file of nonAboutFiles) {
    assert.equal(isAboutContentFile(file), false, `expected ${JSON.stringify(file)} not to be excluded`)
    const tree = makeHeadingTree(['h1', 'h2'])
    rehypeDemoteHeadings()(tree, file)
    assert.deepEqual(
      tree.children.map(node => node.tagName),
      ['h2', 'h3'],
      `expected headings to be demoted for ${JSON.stringify(file)}`,
    )
  }
})

test('full markdown pipeline updates slugs, anchor links, and Astro headings metadata for TOC', async () => {
  const markdown = [
    '# Section One',
    '',
    '## Subsection A',
    '',
    '### Detail',
    '',
    '#### Deep Note',
    '',
    '##### Very Deep',
    '',
    '###### Max Depth',
  ].join('\n')

  const { doc, headings } = await renderMarkdown(markdown, '/repo/content/posts/agentalization.md')

  assert.equal(doc.querySelectorAll('h1').length, 0, 'rendered body must contain zero <h1> elements')

  const renderedTags = doc.querySelectorAll('h1, h2, h3, h4, h5, h6').map(el => ({
    tag: el.tagName.toLowerCase(),
    id: el.getAttribute('id'),
    anchorHref: el.querySelector('a.heading-anchor-link')?.getAttribute('href'),
  }))

  assert.deepEqual(renderedTags, [
    { tag: 'h2', id: 'section-one', anchorHref: '#section-one' },
    { tag: 'h3', id: 'subsection-a', anchorHref: '#subsection-a' },
    { tag: 'h4', id: 'detail', anchorHref: '#detail' },
    { tag: 'h5', id: 'deep-note', anchorHref: undefined },
    { tag: 'h6', id: 'very-deep', anchorHref: undefined },
    { tag: 'h6', id: 'max-depth', anchorHref: undefined },
  ])

  assert.deepEqual(
    headings.map(h => ({ depth: h.depth, slug: h.slug, text: h.text })),
    [
      { depth: 2, slug: 'section-one', text: 'Section One' },
      { depth: 3, slug: 'subsection-a', text: 'Subsection A' },
      { depth: 4, slug: 'detail', text: 'Detail' },
      { depth: 5, slug: 'deep-note', text: 'Deep Note' },
      { depth: 6, slug: 'very-deep', text: 'Very Deep' },
      { depth: 6, slug: 'max-depth', text: 'Max Depth' },
    ],
  )

  // Verify TOC.astro relative depth normalization remains identical (0, 1, 2, 3, 4, 4)
  const minDepth = headings.reduce((min, heading) => Math.min(min, heading.depth), 7)
  assert.deepEqual(
    headings.map(heading => heading.depth - minDepth),
    [0, 1, 2, 3, 4, 4],
  )
})

test('full markdown pipeline keeps about page h1 intact', async () => {
  const markdown = [
    '# About Me',
    '',
    '## Privacy & Analytics',
  ].join('\n')

  const { doc, headings } = await renderMarkdown(markdown, '/repo/content/about/en.md')

  assert.equal(doc.querySelectorAll('h1').length, 1, 'about page should retain its single <h1>')
  assert.equal(doc.querySelector('h1')?.getAttribute('id'), 'about-me')
  assert.equal(doc.querySelector('h2')?.getAttribute('id'), 'privacy--analytics')
  assert.deepEqual(
    headings.map(h => ({ depth: h.depth, slug: h.slug })),
    [
      { depth: 1, slug: 'about-me' },
      { depth: 2, slug: 'privacy--analytics' },
    ],
  )
})
