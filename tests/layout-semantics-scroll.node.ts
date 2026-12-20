import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'node-html-parser'
import { rehypeScrollableRegions } from '../src/plugins/rehype-scrollable-regions.mjs'

test('rehypeScrollableRegions wraps tables in focusable region div and avoids double-wrapping', () => {
  const tableNode = {
    type: 'element',
    tagName: 'table',
    properties: {},
    children: [
      {
        type: 'element',
        tagName: 'tbody',
        properties: {},
        children: [],
      },
    ],
  }

  const tree = {
    type: 'root',
    children: [tableNode],
  }

  const transform = rehypeScrollableRegions()
  transform(tree)
  // Running a second time must be idempotent
  transform(tree)

  assert.equal(tree.children.length, 1)
  const wrapper = tree.children[0] as any
  assert.equal(wrapper.tagName, 'div')
  assert.deepEqual(wrapper.properties.className, ['table-scroll-wrapper'])
  assert.equal(wrapper.properties.tabIndex, 0)
  assert.equal(wrapper.properties.role, 'region')
  assert.equal(wrapper.properties['aria-label'], 'Scrollable table')
  assert.equal(wrapper.children.length, 1)
  assert.equal(wrapper.children[0].tagName, 'table')
})

test('rehypeScrollableRegions annotates .katex-display blocks with tabindex and role="region"', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'span',
        properties: { className: ['katex-display'] },
        children: [
          {
            type: 'element',
            tagName: 'span',
            properties: { className: ['katex'] },
            children: [],
          },
        ],
      },
    ],
  }

  const transform = rehypeScrollableRegions()
  transform(tree)

  const katexDisplay = tree.children[0] as any
  assert.equal(katexDisplay.properties.tabIndex, 0)
  assert.equal(katexDisplay.properties.role, 'region')
  assert.equal(katexDisplay.properties['aria-label'], 'Scrollable equation')
})

test('built pages expose top-level landmarks without enclosing aside and maintain valid heading outlines', async () => {
  const distDir = new URL('../dist/', import.meta.url)
  const candidateFiles = [
    'index.html',
    'en.html',
    'ja.html',
    'categories.html',
    'tags.html',
    'timeline.html',
    'notes.html',
    'journals.html',
    'search.html',
    '404.html',
  ]

  for (const file of candidateFiles) {
    const fileUrl = new URL(file, distDir)
    if (!existsSync(fileUrl)) {
      continue
    }

    const html = parse(await readFile(fileUrl, 'utf8'))

    // Requirement 1: Header, Navbar, and Footer must not be nested inside <aside>
    assert.equal(
      html.querySelector('aside[aria-label="Site chrome"]'),
      null,
      `${file} must not wrap site chrome in <aside aria-label="Site chrome">`,
    )
    assert.equal(html.querySelector('aside header'), null, `${file} must not nest <header> inside <aside>`)
    assert.equal(html.querySelector('aside footer'), null, `${file} must not nest <footer> inside <aside>`)
    assert.ok(html.querySelector('body > div > header'), `${file} must render top-level <header> in neutral div`)
    assert.ok(html.querySelector('body > div > nav'), `${file} must render top-level <nav> in neutral div`)
    assert.ok(html.querySelector('body > div > footer'), `${file} must render top-level <footer> in neutral div`)
    assert.ok(html.querySelector('main#main-content'), `${file} must render <main id="main-content">`)

    // Requirement 2 & 3: Exactly one <h1> and no skipped heading levels
    const headings = html.querySelectorAll('h1, h2, h3, h4, h5, h6')
    const h1s = html.querySelectorAll('h1')
    assert.equal(h1s.length, 1, `${file} must have exactly one <h1>, found ${h1s.length}`)

    let previousLevel = 0
    for (const heading of headings) {
      const level = Number(heading.tagName.slice(1))
      if (previousLevel > 0) {
        assert.ok(
          level <= previousLevel + 1,
          `${file} skipped heading level from h${previousLevel} to h${level}`,
        )
      }
      else {
        assert.equal(level, 1, `${file} first heading must be h1, got h${level}`)
      }
      previousLevel = level
    }
  }
})
