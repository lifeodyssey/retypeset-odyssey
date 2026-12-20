import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unified } from '@astrojs/markdown-remark'
import { parse } from 'node-html-parser'
import remarkDirective from 'remark-directive'
import { rehypeImageProcessor } from '../src/plugins/rehype-image-processor.mjs'
import { remarkContainerDirectives } from '../src/plugins/remark-container-directives.mjs'

async function renderMarkdown(markdown: string): Promise<string> {
  const factory = unified({
    remarkPlugins: [remarkDirective, remarkContainerDirectives],
    rehypePlugins: [rehypeImageProcessor],
  })
  const renderer = await factory.createRenderer({})
  const result = await renderer.render(markdown)
  return result.code
}

test('single-image post sets eager, fetchpriority=high, and async decoding while preserving figure/figcaption', async () => {
  const html = await renderMarkdown('![Lead caption](https://example.com/lead.jpg)')
  const root = parse(html)

  const figures = root.querySelectorAll('figure')
  assert.equal(figures.length, 1)
  assert.equal(root.querySelector('figcaption')?.text, 'Lead caption')

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 1)
  assert.equal(imgs[0].getAttribute('loading'), 'eager')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'high')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')
})

test('multi-image post prioritizes only the first image and lazily loads subsequent images including unwrapped multi-image paragraphs', async () => {
  const html = await renderMarkdown([
    '![First](https://example.com/1.jpg)',
    '',
    '![_Second](https://example.com/2.jpg)',
    '',
    '![Third](https://example.com/3.jpg) ![Fourth](https://example.com/4.jpg)',
  ].join('\n'))
  const root = parse(html)

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 4)

  // First image: lead image
  assert.equal(imgs[0].getAttribute('loading'), 'eager')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'high')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')
  assert.equal(imgs[0].parentNode?.tagName, 'FIGURE')

  // Second image: underscore alt skips figure wrapper, lazy + async
  assert.equal(imgs[1].getAttribute('loading'), 'lazy')
  assert.equal(imgs[1].getAttribute('fetchpriority'), undefined)
  assert.equal(imgs[1].getAttribute('decoding'), 'async')
  assert.equal(imgs[1].parentNode?.tagName, 'P')

  // Third and fourth images: multi-image paragraph unwrapped, both lazy + async
  for (const img of [imgs[2], imgs[3]]) {
    assert.equal(img.getAttribute('loading'), 'lazy')
    assert.equal(img.getAttribute('fetchpriority'), undefined)
    assert.equal(img.getAttribute('decoding'), 'async')
    assert.notEqual(img.parentNode?.tagName, 'P')
  }
})

test('gallery blocks preserve figure.gallery-item structure and apply LCP-aware attributes in document order', async () => {
  const html = await renderMarkdown([
    ':::gallery',
    '![Gallery 1](https://example.com/g1.jpg)',
    '![_Gallery 2](https://example.com/g2.jpg)',
    ':::',
    '',
    '![After gallery](https://example.com/after.jpg)',
  ].join('\n'))
  const root = parse(html)

  const gallery = root.querySelector('div.gallery-container')
  assert.ok(gallery, 'gallery-container should be preserved')
  const galleryItems = gallery.querySelectorAll('figure.gallery-item')
  assert.equal(galleryItems.length, 2)
  assert.equal(galleryItems[0].querySelector('figcaption')?.text, 'Gallery 1')
  assert.equal(galleryItems[1].querySelector('figcaption'), null)

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 3)

  assert.equal(imgs[0].getAttribute('loading'), 'eager')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'high')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')

  for (const img of [imgs[1], imgs[2]]) {
    assert.equal(img.getAttribute('loading'), 'lazy')
    assert.equal(img.getAttribute('fetchpriority'), undefined)
    assert.equal(img.getAttribute('decoding'), 'async')
  }
})

test('nested container images (lists, blockquotes, tables, mixed-content paragraphs) receive LCP-aware attributes', async () => {
  const html = await renderMarkdown([
    '- List item with ![List img](https://example.com/list.jpg)',
    '',
    '> Blockquote with ![Quote img](https://example.com/quote.jpg)',
    '',
    '| Col |',
    '| --- |',
    '| ![Table img](https://example.com/table.jpg) |',
    '',
    'Inline text with ![Mixed img](https://example.com/mixed.jpg) inside a paragraph.',
  ].join('\n'))
  const root = parse(html)

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 4)

  // First encountered image (in list) is the lead image
  assert.equal(imgs[0].getAttribute('src'), 'https://example.com/list.jpg')
  assert.equal(imgs[0].getAttribute('loading'), 'eager')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'high')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')

  // Remaining container images (blockquote, table, mixed paragraph) are lazy + async
  for (const img of imgs.slice(1)) {
    assert.equal(img.getAttribute('loading'), 'lazy')
    assert.equal(img.getAttribute('fetchpriority'), undefined)
    assert.equal(img.getAttribute('decoding'), 'async')
  }
})

test('preserves explicit loading, decoding, and fetchpriority overrides on raw HTML images and fills missing defaults', async () => {
  const html = await renderMarkdown([
    '<!-- <img src="https://example.com/commented.jpg" alt="ignored" /> -->',
    '',
    '<figure>',
    '  <img src="https://example.com/raw-lead.jpg" alt="Raw lead" loading="lazy" fetchpriority="low" />',
    '  <figcaption>Custom figure</figcaption>',
    '</figure>',
    '',
    '<img src="https://example.com/raw-second.jpg" alt="Raw second" decoding="sync" />',
    '',
    '![Third markdown](https://example.com/third.jpg)',
  ].join('\n'))
  const root = parse(html)

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 3)

  // First image: preserves explicit loading="lazy" and fetchpriority="low", fills missing decoding="async"
  assert.equal(imgs[0].getAttribute('src'), 'https://example.com/raw-lead.jpg')
  assert.equal(imgs[0].getAttribute('loading'), 'lazy')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'low')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')

  // Second image: preserves explicit decoding="sync", fills missing loading="lazy"
  assert.equal(imgs[1].getAttribute('src'), 'https://example.com/raw-second.jpg')
  assert.equal(imgs[1].getAttribute('loading'), 'lazy')
  assert.equal(imgs[1].getAttribute('fetchpriority'), undefined)
  assert.equal(imgs[1].getAttribute('decoding'), 'sync')

  // Third image: Markdown image counted after raw HTML images
  assert.equal(imgs[2].getAttribute('src'), 'https://example.com/third.jpg')
  assert.equal(imgs[2].getAttribute('loading'), 'lazy')
  assert.equal(imgs[2].getAttribute('fetchpriority'), undefined)
  assert.equal(imgs[2].getAttribute('decoding'), 'async')
})

test('preserves existing HAST element overrides including camelCase fetchPriority', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'p',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'img',
            properties: {
              src: 'https://example.com/hast-lead.jpg',
              alt: '_Lead',
              fetchPriority: 'low',
              decoding: 'sync',
            },
            children: [],
          },
        ],
      },
      {
        type: 'element',
        tagName: 'p',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'img',
            properties: {
              src: 'https://example.com/hast-second.jpg',
              alt: '_Second',
              loading: 'eager',
            },
            children: [],
          },
        ],
      },
    ],
  }

  rehypeImageProcessor()(tree)

  const leadProps = tree.children[0].children[0].properties as Record<string, string | undefined>
  assert.equal(leadProps.loading, 'eager')
  assert.equal(leadProps.fetchPriority, 'low')
  assert.equal(leadProps.fetchpriority, undefined)
  assert.equal(leadProps.decoding, 'sync')

  const secondProps = tree.children[1].children[0].properties as Record<string, string | undefined>
  assert.equal(secondProps.loading, 'eager')
  assert.equal(secondProps.fetchpriority, undefined)
  assert.equal(secondProps.decoding, 'async')
})
