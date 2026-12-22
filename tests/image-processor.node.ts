import assert from 'node:assert/strict'
import { test } from 'node:test'
import { satteri } from '@astrojs/markdown-satteri'
import { parse } from 'node-html-parser'
import { rehypeImageProcessor } from '../src/plugins/rehype-image-processor.mjs'
import { satteriContainerDirectives } from '../src/plugins/satteri-container-directives.mjs'
import { satteriImageProcessor } from '../src/plugins/satteri-image-processor.mjs'

async function renderMarkdown(markdown: string) {
  const factory = satteri({
    features: { directive: true },
    mdastPlugins: [satteriContainerDirectives()],
    hastPlugins: [satteriImageProcessor()],
  })
  const renderer = await factory.createRenderer({})
  const result = await renderer.render(markdown)
  return parse(result.code)
}

test('renders standard image with alt text without figure or figcaption and sets LCP lead attributes', async () => {
  const doc = await renderMarkdown('![Architecture diagram](https://example.com/arch.png)')
  const img = doc.querySelector('img')
  assert.ok(img, 'should render an <img> element')
  assert.equal(img.getAttribute('alt'), 'Architecture diagram')
  assert.equal(img.getAttribute('title'), undefined)
  assert.equal(img.getAttribute('loading'), 'eager')
  assert.equal(img.getAttribute('fetchpriority'), 'high')
  assert.equal(img.getAttribute('decoding'), 'async')
  assert.equal(doc.querySelector('figure'), null, 'should not wrap uncaptioned image in <figure>')
  assert.equal(doc.querySelector('figcaption'), null, 'should not render <figcaption> from alt text')
})

test('renders figure and figcaption from markdown title, removes title attribute, and sets LCP lead attributes', async () => {
  const doc = await renderMarkdown('![Architecture diagram](https://example.com/arch.png "Figure 1: System architecture")')
  const figure = doc.querySelector('figure')
  const img = figure?.querySelector('img')
  const figcaption = figure?.querySelector('figcaption')

  assert.ok(figure, 'should wrap captioned image in <figure>')
  assert.ok(img, 'should render <img> inside <figure>')
  assert.equal(img.getAttribute('alt'), 'Architecture diagram')
  assert.equal(img.getAttribute('title'), undefined, 'should remove title attribute from <img> to avoid duplicate tooltip')
  assert.equal(img.getAttribute('loading'), 'eager')
  assert.equal(img.getAttribute('fetchpriority'), 'high')
  assert.equal(img.getAttribute('decoding'), 'async')
  assert.ok(figcaption, 'should render <figcaption> from title')
  assert.equal(figcaption.textContent, 'Figure 1: System architecture')
})

test('strips leading underscore from legacy alt attributes without rendering figcaption', async () => {
  const doc = await renderMarkdown('![_Legacy uncaptioned image](https://example.com/legacy.png)')
  const img = doc.querySelector('img')
  assert.ok(img)
  assert.equal(img.getAttribute('alt'), 'Legacy uncaptioned image')
  assert.equal(doc.querySelector('figure'), null)
  assert.equal(doc.querySelector('figcaption'), null)
})

test('strips leading underscore from legacy alt attributes even when title caption is present or image is inline', async () => {
  const captionedDoc = await renderMarkdown('![_Workflow diagram](https://example.com/flow.png "Agent workflow")')
  const captionedImg = captionedDoc.querySelector('figure > img')
  assert.equal(captionedImg?.getAttribute('alt'), 'Workflow diagram')
  assert.equal(captionedImg?.getAttribute('title'), undefined)
  assert.equal(captionedDoc.querySelector('figure > figcaption')?.textContent, 'Agent workflow')

  const inlineDoc = await renderMarkdown('Inline icon ![_Status icon](https://example.com/icon.png) in text.')
  assert.equal(inlineDoc.querySelector('img')?.getAttribute('alt'), 'Status icon')
  assert.equal(inlineDoc.querySelector('figcaption'), null)

  const multiDoc = await renderMarkdown('![_First](https://example.com/1.png) ![_Second](https://example.com/2.png)')
  const imgs = multiDoc.querySelectorAll('img')
  assert.equal(imgs.length, 2)
  assert.equal(imgs[0].getAttribute('alt'), 'First')
  assert.equal(imgs[1].getAttribute('alt'), 'Second')
})

test('handles decorative empty-alt images and whitespace-only titles cleanly', async () => {
  const decorativeDoc = await renderMarkdown('![](https://example.com/divider.svg)')
  const decorativeImg = decorativeDoc.querySelector('img')
  assert.equal(decorativeImg?.getAttribute('alt'), '')
  assert.equal(decorativeDoc.querySelector('figure'), null)
  assert.equal(decorativeDoc.querySelector('figcaption'), null)

  const blankTitleDoc = await renderMarkdown('![Diagram](https://example.com/diagram.png "   ")')
  const blankTitleImg = blankTitleDoc.querySelector('img')
  assert.equal(blankTitleImg?.getAttribute('alt'), 'Diagram')
  assert.equal(blankTitleImg?.getAttribute('title'), undefined)
  assert.equal(blankTitleDoc.querySelector('figure'), null)
  assert.equal(blankTitleDoc.querySelector('figcaption'), null)
})

test('multi-image post prioritizes only the first image and lazily loads subsequent images including unwrapped multi-image paragraphs', async () => {
  const root = await renderMarkdown([
    '![First](https://example.com/1.jpg "Lead caption")',
    '',
    '![_Second](https://example.com/2.jpg)',
    '',
    '![Third](https://example.com/3.jpg) ![Fourth](https://example.com/4.jpg)',
  ].join('\n'))

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 4)

  // First image: lead image wrapped in figure because of title caption
  assert.equal(imgs[0].getAttribute('loading'), 'eager')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'high')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')
  assert.equal(imgs[0].parentNode?.tagName, 'FIGURE')

  // Second image: legacy underscore stripped, stays in paragraph, lazy + async
  assert.equal(imgs[1].getAttribute('alt'), 'Second')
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

test('gallery blocks preserve figure.gallery-item structure, caption only from title, and apply LCP-aware attributes', async () => {
  const root = await renderMarkdown([
    ':::gallery',
    '![First photo](https://example.com/g1.jpg)',
    '![Second photo](https://example.com/g2.jpg "Kyoto street view")',
    ':::',
    '',
    '![After gallery](https://example.com/after.jpg)',
  ].join('\n'))

  const gallery = root.querySelector('div.gallery-container')
  assert.ok(gallery, 'gallery-container should be preserved')
  const galleryItems = gallery.querySelectorAll('figure.gallery-item')
  assert.equal(galleryItems.length, 2)
  assert.equal(galleryItems[0].querySelector('img')?.getAttribute('alt'), 'First photo')
  assert.equal(galleryItems[0].querySelector('figcaption'), null)
  assert.equal(galleryItems[1].querySelector('img')?.getAttribute('alt'), 'Second photo')
  assert.equal(galleryItems[1].querySelector('img')?.getAttribute('title'), undefined)
  assert.equal(galleryItems[1].querySelector('figcaption')?.textContent, 'Kyoto street view')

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
  const root = await renderMarkdown([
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

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 4)

  assert.equal(imgs[0].getAttribute('src'), 'https://example.com/list.jpg')
  assert.equal(imgs[0].getAttribute('loading'), 'eager')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'high')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')

  for (const img of imgs.slice(1)) {
    assert.equal(img.getAttribute('loading'), 'lazy')
    assert.equal(img.getAttribute('fetchpriority'), undefined)
    assert.equal(img.getAttribute('decoding'), 'async')
  }
})

test('preserves explicit loading, decoding, and fetchpriority overrides on raw HTML images and fills missing defaults', async () => {
  const root = await renderMarkdown([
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

  const imgs = root.querySelectorAll('img')
  assert.equal(imgs.length, 3)

  assert.equal(imgs[0].getAttribute('src'), 'https://example.com/raw-lead.jpg')
  assert.equal(imgs[0].getAttribute('loading'), 'lazy')
  assert.equal(imgs[0].getAttribute('fetchpriority'), 'low')
  assert.equal(imgs[0].getAttribute('decoding'), 'async')

  assert.equal(imgs[1].getAttribute('src'), 'https://example.com/raw-second.jpg')
  assert.equal(imgs[1].getAttribute('loading'), 'lazy')
  assert.equal(imgs[1].getAttribute('fetchpriority'), undefined)
  assert.equal(imgs[1].getAttribute('decoding'), 'sync')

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
  assert.equal(leadProps.alt, 'Lead')
  assert.equal(leadProps.loading, 'eager')
  assert.equal(leadProps.fetchPriority, 'low')
  assert.equal(leadProps.fetchpriority, undefined)
  assert.equal(leadProps.decoding, 'sync')

  const secondProps = tree.children[1].children[0].properties as Record<string, string | undefined>
  assert.equal(secondProps.alt, 'Second')
  assert.equal(secondProps.loading, 'eager')
  assert.equal(secondProps.fetchpriority, undefined)
  assert.equal(secondProps.decoding, 'async')
})
