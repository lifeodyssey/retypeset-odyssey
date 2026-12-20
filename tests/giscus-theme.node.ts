import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import vm from 'node:vm'
import { parse } from 'node-html-parser'

const execFile = promisify(execFileCallback)

async function extractGiscusScript(html: string, outDir: string, basePrefix: string): Promise<string> {
  const doc = parse(html)
  const scripts = doc.querySelectorAll('script')

  for (const script of scripts) {
    const src = script.getAttribute('src')
    let code = script.textContent
    if (src) {
      const relativeSrc = basePrefix && src.startsWith(basePrefix)
        ? src.slice(basePrefix.length)
        : src
      const filePath = join(outDir, relativeSrc.replace(/^\/+/, ''))
      try {
        code = await readFile(filePath, 'utf8')
      }
      catch {
        continue
      }
    }
    if (code.includes('https://giscus.app/client.js')) {
      return code
    }
  }

  throw new Error('Could not find compiled Giscus client script in built HTML page')
}

function executeGiscusScript(
  scriptCode: string,
  containerDataset: Record<string, string>,
  locationUrl?: string,
) {
  const listeners = new Map<string, Array<() => void>>()
  let isDark = false
  const appendedScripts: Array<{
    dataset: Record<string, string>
    src: string
    crossOrigin: string
    async: boolean
  }> = []
  const postedMessages: Array<{
    payload: { giscus?: { setConfig?: { theme?: string } } }
    targetOrigin: string
  }> = []

  const fakeContainer = {
    dataset: { ...containerDataset },
    innerHTML: '',
    appendChild(el: { dataset: Record<string, string>, src: string, crossOrigin: string, async: boolean }) {
      appendedScripts.push(el)
    },
    querySelector(selector: string) {
      if (selector !== 'iframe.giscus-frame')
        return null
      return {
        contentWindow: {
          postMessage(payload: { giscus?: { setConfig?: { theme?: string } } }, targetOrigin: string) {
            postedMessages.push({ payload, targetOrigin })
          },
        },
      }
    },
  }

  const fakeDocument = {
    documentElement: {
      classList: {
        contains(cls: string) {
          return cls === 'dark' && isDark
        },
      },
    },
    getElementById(id: string) {
      return id === 'giscus' ? fakeContainer : null
    },
    createElement() {
      return {
        dataset: {} as Record<string, string>,
        src: '',
        crossOrigin: '',
        async: false,
      }
    },
    addEventListener(event: string, fn: () => void) {
      const existing = listeners.get(event) ?? []
      existing.push(fn)
      listeners.set(event, existing)
    },
    dispatchEvent(event: string) {
      for (const fn of listeners.get(event) ?? []) {
        fn()
      }
    },
  }

  const sandbox: Record<string, unknown> = {
    document: fakeDocument,
    console,
  }
  if (locationUrl) {
    sandbox.window = { location: new URL(locationUrl) }
  }

  vm.runInNewContext(scriptCode, sandbox)

  fakeDocument.dispatchEvent('astro:page-load')
  isDark = true
  fakeDocument.dispatchEvent('theme-changed')

  return {
    lightTheme: appendedScripts[0]?.dataset.theme,
    darkTheme: postedMessages[0]?.payload?.giscus?.setConfig?.theme,
    targetOrigin: postedMessages[0]?.targetOrigin,
    appendedScripts,
    postedMessages,
  }
}

function assertNoUntrustedCdnTheme(theme: string | undefined) {
  assert.ok(theme, 'theme must be non-empty')
  assert.ok(!theme.includes('cdn.jsdelivr.net'), `theme must not reference cdn.jsdelivr.net: ${theme}`)
  assert.ok(!theme.includes('@master'), `theme must not reference @master branch: ${theme}`)
  assert.ok(!theme.includes('@main'), `theme must not reference @main branch: ${theme}`)
}

test('Giscus build serves self-hosted theme CSS under configured site.url and base, with localhost fallback', async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), 'retypeset-giscus-build-'))
  t.after(() => rm(tempDir, { recursive: true, force: true }))

  const configPath = join(tempDir, 'retypeset.config.yaml')
  const astroConfigPath = join(tempDir, 'astro.config.mjs')
  const fixturePagePath = join(tempDir, 'giscus-fixture.astro')
  const outDir = join(tempDir, 'dist')
  const repoRoot = fileURLToPath(new URL('../', import.meta.url))
  const integrationUrl = new URL('../integration.ts', import.meta.url).href

  await writeFile(
    fixturePagePath,
    [
      '---',
      'import Comment from \'@/components/Comment/Index.astro\'',
      '---',
      '<!doctype html>',
      '<html><body><Comment /></body></html>',
      '',
    ].join('\n'),
    'utf8',
  )

  await writeFile(
    configPath,
    [
      'site:',
      '  url: https://example.com',
      '  base: /blog/',
      'comment:',
      '  enabled: true',
      '  giscus:',
      '    repo: owner/repo',
      '    repoId: R_test123',
      '    category: Announcements',
      '    categoryId: DIC_test456',
      '',
    ].join('\n'),
    'utf8',
  )

  await writeFile(
    astroConfigPath,
    [
      `import retypeset from ${JSON.stringify(integrationUrl)}`,
      'export default {',
      `  outDir: ${JSON.stringify(outDir)},`,
      '  integrations: [',
      `    retypeset({ config: ${JSON.stringify(configPath)} }),`,
      '    {',
      '      name: \'giscus-fixture-route\',',
      '      hooks: {',
      '        \'astro:config:setup\'({ injectRoute }) {',
      `          injectRoute({ pattern: '/giscus-fixture', entrypoint: ${JSON.stringify(fixturePagePath)} })`,
      '        },',
      '      },',
      '    },',
      '  ],',
      '}',
      '',
    ].join('\n'),
    'utf8',
  )

  await execFile(
    'pnpm',
    ['exec', 'astro', 'build', '--config', relative(repoRoot, astroConfigPath)],
    { cwd: repoRoot, maxBuffer: 10 * 1024 * 1024 },
  )

  // Both theme stylesheets must be bundled into dist/giscus/
  await access(join(outDir, 'giscus', 'theme-light.css'))
  await access(join(outDir, 'giscus', 'theme-dark.css'))

  const postHtmlPath = join(outDir, 'giscus-fixture.html')
  const postHtml = await readFile(postHtmlPath, 'utf8')
  const doc = parse(postHtml)
  const giscusEl = doc.querySelector('#giscus')
  assert.ok(giscusEl, 'built post page must render #giscus container')

  const containerDataset = {
    config: giscusEl.getAttribute('data-config') ?? '',
    themeLight: giscusEl.getAttribute('data-theme-light') ?? '',
    themeDark: giscusEl.getAttribute('data-theme-dark') ?? '',
  }
  assert.equal(containerDataset.themeLight, 'https://example.com/blog/giscus/theme-light.css')
  assert.equal(containerDataset.themeDark, 'https://example.com/blog/giscus/theme-dark.css')

  const giscusScript = await extractGiscusScript(postHtml, outDir, '/blog')

  // Production HTTPS origin uses self-hosted CSS URLs
  const prodResult = executeGiscusScript(giscusScript, containerDataset, 'https://example.com/blog/posts/sample')
  assertNoUntrustedCdnTheme(prodResult.lightTheme)
  assertNoUntrustedCdnTheme(prodResult.darkTheme)
  assert.equal(prodResult.lightTheme, 'https://example.com/blog/giscus/theme-light.css')
  assert.equal(prodResult.darkTheme, 'https://example.com/blog/giscus/theme-dark.css')
  assert.equal(prodResult.targetOrigin, 'https://giscus.app')
  assert.equal(prodResult.appendedScripts[0]?.src, 'https://giscus.app/client.js')
  assert.equal(prodResult.appendedScripts[0]?.dataset.themeLight, undefined)
  assert.equal(prodResult.appendedScripts[0]?.dataset.themeDark, undefined)

  // Non-HTTPS local development origin falls back to Giscus built-in light/dark themes
  const localDevResult = executeGiscusScript(giscusScript, containerDataset, 'http://localhost:4321/blog/posts/sample')
  assert.equal(localDevResult.lightTheme, 'light')
  assert.equal(localDevResult.darkTheme, 'dark')
})
