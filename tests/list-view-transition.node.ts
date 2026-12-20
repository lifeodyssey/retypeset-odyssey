import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { parse } from 'node-html-parser'
import {
  applyItemTransitionNames,
  clearActiveTransitionNames,
  isTransitionTargetVisible,
  normalizePathname,
  resolveAnchorPathname,
} from '../src/utils/list-view-transition.ts'

const REPO_ROOT = new URL('..', import.meta.url)

async function readRepoFile(relativePath: string): Promise<string> {
  return readFile(new URL(relativePath, REPO_ROOT), 'utf8')
}

test('list components do not attach static transition:name directives inside list loops', async () => {
  const listComponents = [
    {
      path: 'src/components/PostList.astro',
      expectedPatterns: [/data-vt-name=\{`post-\$\{slug\}/, /data-vt-name=\{`time-\$\{slug\}/],
      requiresHiddenMedia: true,
    },
    {
      path: 'src/components/JournalList.astro',
      expectedPatterns: [/data-vt-name=\{`journal-\$\{slug\}/, /data-vt-name=\{`journal-time-\$\{slug\}/],
      requiresHiddenMedia: false,
    },
    {
      path: 'src/components/NoteList.astro',
      expectedPatterns: [/data-vt-name=\{`note-\$\{slug\}/, /data-vt-name=\{`note-time-\$\{slug\}/],
      requiresHiddenMedia: false,
    },
  ]

  for (const component of listComponents) {
    const source = await readRepoFile(component.path)
    assert.ok(
      !/\btransition:name\b/.test(source),
      `${component.path} must not contain static transition:name directives`,
    )
    assert.ok(
      source.includes('data-vt-item'),
      `${component.path} must mark list items with data-vt-item`,
    )
    assert.ok(
      source.includes('data-disable-theme-toggle-transition'),
      `${component.path} must keep data-disable-theme-toggle-transition`,
    )
    for (const pattern of component.expectedPatterns) {
      assert.match(
        source,
        pattern,
        `${component.path} must declare data-vt-name matching ${pattern}`,
      )
    }
    if (component.requiresHiddenMedia) {
      assert.ok(
        source.includes('data-vt-hidden-media="(min-width: 1024px)"'),
        `${component.path} must mark hidden desktop responsive date container with data-vt-hidden-media`,
      )
    }
  }
})

test('detail pages and site header preserve expected transition:name conventions', async () => {
  const expectedFiles = [
    {
      path: 'src/components/Header.astro',
      patterns: [/transition:name=\{`site-title-\$\{currentLang\}`\}/],
    },
    {
      path: 'src/pages/[...lang]/posts/[slug].astro',
      patterns: [
        /transition:name=\{`post-\$\{slug\}\$\{currentLang \? `-\$\{currentLang\}` : ''\}`\}/,
        /transition:name=\{`time-\$\{slug\}\$\{currentLang \? `-\$\{currentLang\}` : ''\}`\}/,
      ],
    },
    {
      path: 'src/pages/[...lang]/journals/[slug].astro',
      patterns: [
        /transition:name=\{`journal-\$\{slug\}\$\{currentLang \? `-\$\{currentLang\}` : ''\}`\}/,
        /transition:name=\{`journal-time-\$\{slug\}\$\{currentLang \? `-\$\{currentLang\}` : ''\}`\}/,
      ],
    },
    {
      path: 'src/pages/[...lang]/notes/[slug].astro',
      patterns: [
        /transition:name=\{`note-\$\{slug\}\$\{currentLang \? `-\$\{currentLang\}` : ''\}`\}/,
        /transition:name=\{`note-time-\$\{slug\}\$\{currentLang \? `-\$\{currentLang\}` : ''\}`\}/,
      ],
    },
  ]

  for (const file of expectedFiles) {
    const source = await readRepoFile(file.path)
    for (const pattern of file.patterns) {
      assert.match(source, pattern, `${file.path} must preserve ${pattern}`)
    }
  }
})

test('normalizePathname and resolveAnchorPathname normalize trailing slashes, .html, and encoding', () => {
  assert.equal(normalizePathname('/posts/hello/'), '/posts/hello')
  assert.equal(normalizePathname('/posts/hello.html'), '/posts/hello')
  assert.equal(normalizePathname('/en/journals/day-1/'), '/en/journals/day-1')
  assert.equal(normalizePathname('/posts/%E4%B8%AD%E6%96%87'), '/posts/中文')
  assert.equal(normalizePathname('/'), '/')

  const fakeAnchor = {
    getAttribute: (name: string) => (name === 'href' ? '/posts/hello-world' : null),
  } as unknown as Element
  assert.equal(
    resolveAnchorPathname(fakeAnchor, 'https://zhenjia.dev/categories/science'),
    '/posts/hello-world',
  )
})

test('applyItemTransitionNames skips hidden targets, deduplicates names, and clears cleanly', () => {
  function createMockElement(dataset: Record<string, string | undefined>) {
    const styles = new Map<string, string>()
    return {
      dataset,
      isConnected: false,
      ownerDocument: null,
      style: {
        setProperty(prop: string, value: string) {
          styles.set(prop, value)
        },
        removeProperty(prop: string) {
          styles.delete(prop)
        },
        getPropertyValue(prop: string) {
          return styles.get(prop) ?? ''
        },
      },
    } as unknown as HTMLElement
  }

  const titleEl = createMockElement({ vtName: 'post-demo-zh' })
  const dupTitleEl = createMockElement({ vtName: 'post-demo-zh' })
  const mobileDateEl = createMockElement({
    vtName: 'time-demo-zh',
    vtHiddenMedia: '(min-width: 1024px)',
  })

  const elements = [titleEl, dupTitleEl, mobileDateEl]
  const mockItem = {
    querySelectorAll: () => elements,
  } as unknown as Element
  const mockDoc = {
    querySelectorAll: () => elements.filter(el => 'vtActive' in el.dataset && el.dataset.vtActive !== undefined),
  } as unknown as ParentNode

  // Desktop viewport: mobileDateEl is hidden by (min-width: 1024px)
  const desktopMatcher = (query: string) => ({ matches: query === '(min-width: 1024px)' })
  assert.equal(isTransitionTargetVisible(mobileDateEl, desktopMatcher), false)
  const desktopAssigned = applyItemTransitionNames(mockItem, mockDoc, desktopMatcher)
  assert.deepEqual(desktopAssigned, ['post-demo-zh'])
  assert.equal(titleEl.style.getPropertyValue('view-transition-name'), 'post-demo-zh')
  assert.equal(dupTitleEl.style.getPropertyValue('view-transition-name'), '')
  assert.equal(mobileDateEl.style.getPropertyValue('view-transition-name'), '')

  // Mobile viewport: both title and mobile date are visible, duplicate still skipped
  const mobileMatcher = () => ({ matches: false })
  const mobileAssigned = applyItemTransitionNames(mockItem, mockDoc, mobileMatcher)
  assert.deepEqual(mobileAssigned, ['post-demo-zh', 'time-demo-zh'])
  assert.equal(mobileDateEl.style.getPropertyValue('view-transition-name'), 'time-demo-zh')

  // Cleanup clears all assigned names and data-vt-active markers
  clearActiveTransitionNames(mockDoc)
  assert.equal(titleEl.style.getPropertyValue('view-transition-name'), '')
  assert.equal(mobileDateEl.style.getPropertyValue('view-transition-name'), '')
  assert.equal(titleEl.dataset.vtActive, undefined)
  assert.equal(mobileDateEl.dataset.vtActive, undefined)
})

async function collectListingHtmlFiles(distDir: string): Promise<string[]> {
  const candidates: string[] = []
  const directPages = [
    'index.html',
    'en.html',
    'ja.html',
    'journals.html',
    'en/journals.html',
    'ja/journals.html',
    'notes.html',
    'en/notes.html',
    'ja/notes.html',
  ]

  for (const rel of directPages) {
    const full = path.join(distDir, rel)
    if (existsSync(full)) {
      candidates.push(full)
    }
  }

  for (const dirRel of ['categories', 'tags', 'en/categories', 'en/tags', 'ja/categories', 'ja/tags']) {
    const fullDir = path.join(distDir, dirRel)
    if (!existsSync(fullDir)) {
      continue
    }
    const entries = await readdir(fullDir)
    for (const entry of entries) {
      if (entry.endsWith('.html')) {
        candidates.push(path.join(fullDir, entry))
      }
    }
  }

  return candidates
}

test('built listing HTML emits at most one view-transition style block (site header only)', async () => {
  const distDir = path.resolve(new URL('../dist', import.meta.url).pathname)
  if (!existsSync(distDir)) {
    return
  }

  const listingFiles = await collectListingHtmlFiles(distDir)
  assert.ok(listingFiles.length > 0, 'Expected at least one built listing HTML file in dist/')

  for (const filePath of listingFiles) {
    const html = await readFile(filePath, 'utf8')
    const root = parse(html)
    const vtStyles = root
      .querySelectorAll('style')
      .filter(style => style.textContent.includes('view-transition-name'))

    assert.ok(
      vtStyles.length <= 1,
      `${path.relative(distDir, filePath)} should have at most 1 view-transition <style> block, found ${vtStyles.length}`,
    )

    for (const style of vtStyles) {
      assert.match(
        style.textContent,
        /view-transition-name:\s*site-title-/,
        `${path.relative(distDir, filePath)} view-transition <style> must only be for site-title`,
      )
      assert.doesNotMatch(
        style.textContent,
        /view-transition-name:\s*(?:post|time|journal|journal-time|note|note-time)-/,
        `${path.relative(distDir, filePath)} must not emit per-item list view-transition styles`,
      )
    }
  }
})
