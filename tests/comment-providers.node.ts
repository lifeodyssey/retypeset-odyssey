import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { access, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parse } from 'node-html-parser'

const execFile = promisify(execFileCallback)
const repoRoot = fileURLToPath(new URL('../', import.meta.url))
const integrationUrl = new URL('../integration.ts', import.meta.url).href

async function buildCommentFixture(t: TestContext, configYaml: string) {
  const tempDir = await mkdtemp(join(tmpdir(), 'retypeset-comment-providers-'))
  t.after(() => rm(tempDir, { recursive: true, force: true }))

  const configPath = join(tempDir, 'retypeset.config.yaml')
  const astroConfigPath = join(tempDir, 'astro.config.mjs')
  const fixturePagePath = join(tempDir, 'comment-fixture.astro')
  const outDir = join(tempDir, 'dist')

  await writeFile(
    fixturePagePath,
    [
      '---',
      'import Comment from \'@/components/Comment/Index.astro\'',
      '---',
      '<!doctype html>',
      '<html><head><title>Comment fixture</title></head><body><Comment /></body></html>',
      '',
    ].join('\n'),
    'utf8',
  )

  await writeFile(configPath, configYaml, 'utf8')

  await writeFile(
    astroConfigPath,
    [
      `import retypeset from ${JSON.stringify(integrationUrl)}`,
      'export default {',
      `  outDir: ${JSON.stringify(outDir)},`,
      '  integrations: [',
      `    retypeset({ config: ${JSON.stringify(configPath)} }),`,
      '    {',
      '      name: \'comment-fixture-route\',',
      '      hooks: {',
      '        \'astro:config:setup\'({ injectRoute }) {',
      `          injectRoute({ pattern: '/comment-fixture', entrypoint: ${JSON.stringify(fixturePagePath)} })`,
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

  const astroDir = join(outDir, '_astro')
  const astroFiles = await readdir(astroDir).catch(() => [] as string[])
  const html = await readFile(join(outDir, 'comment-fixture.html'), 'utf8')
  const doc = parse(html)

  return { outDir, astroFiles, html, doc }
}

function findProviderAssets(files: string[], provider: 'twikoo' | 'waline') {
  const pattern = new RegExp(provider, 'i')
  return files.filter(file => pattern.test(file))
}

async function readLoadedCss(doc: ReturnType<typeof parse>, outDir: string) {
  const hrefs = doc
    .querySelectorAll('link[rel="stylesheet"]')
    .map(link => link.getAttribute('href') ?? '')
    .filter(Boolean)
  const chunks: string[] = []
  for (const href of hrefs) {
    try {
      chunks.push(await readFile(join(outDir, href.replace(/^\/+/, '')), 'utf8'))
    }
    catch {
      // External stylesheet or not emitted under dist; ignore.
    }
  }
  for (const style of doc.querySelectorAll('style')) {
    chunks.push(style.textContent)
  }
  return { hrefs, css: chunks.join('\n') }
}

test('comment.enabled: false emits zero Twikoo or Waline assets and renders no provider containers', async (t) => {
  const { outDir, astroFiles, doc } = await buildCommentFixture(
    t,
    [
      'site:',
      '  url: https://example.com',
      'comment:',
      '  enabled: false',
      '  giscus:',
      '    repo: owner/repo',
      '  twikoo:',
      '    envId: https://twikoo.example.com',
      '  waline:',
      '    serverURL: https://waline.example.com',
      '',
    ].join('\n'),
  )

  assert.deepEqual(findProviderAssets(astroFiles, 'twikoo'), [])
  assert.deepEqual(findProviderAssets(astroFiles, 'waline'), [])
  assert.equal(doc.querySelector('#giscus'), null)
  assert.equal(doc.querySelector('#twikoo-wrapper'), null)
  assert.equal(doc.querySelector('#waline'), null)

  const loadedCss = await readLoadedCss(doc, outDir)
  assert.equal(loadedCss.css.includes('#twikoo'), false, 'disabled comments must not load Twikoo CSS rules')
  assert.equal(loadedCss.css.includes('#waline'), false, 'disabled comments must not load Waline CSS rules')
})

test('Giscus-only build renders #giscus and emits zero Twikoo or Waline assets', async (t) => {
  const { outDir, astroFiles, doc } = await buildCommentFixture(
    t,
    [
      'site:',
      '  url: https://example.com',
      'comment:',
      '  enabled: true',
      '  giscus:',
      '    repo: owner/repo',
      '    repoId: R_test123',
      '    category: Announcements',
      '    categoryId: DIC_test456',
      '  twikoo:',
      '    envId: ""',
      '  waline:',
      '    serverURL: ""',
      '',
    ].join('\n'),
  )

  assert.deepEqual(findProviderAssets(astroFiles, 'twikoo'), [])
  assert.deepEqual(findProviderAssets(astroFiles, 'waline'), [])
  assert.ok(doc.querySelector('#giscus'), 'expected #giscus container to be rendered')
  assert.equal(doc.querySelector('#twikoo-wrapper'), null)
  assert.equal(doc.querySelector('#waline'), null)

  const loadedCss = await readLoadedCss(doc, outDir)
  assert.equal(loadedCss.css.includes('#twikoo'), false, 'Giscus-only page must not load Twikoo CSS rules')
  assert.equal(loadedCss.css.includes('#waline'), false, 'Giscus-only page must not load Waline CSS rules')
})

test('Twikoo-only build emits Twikoo JS/CSS assets, references them in HTML, and omits Waline assets', async (t) => {
  const { outDir, astroFiles, doc } = await buildCommentFixture(
    t,
    [
      'site:',
      '  url: https://example.com',
      'comment:',
      '  enabled: true',
      '  giscus:',
      '    repo: ""',
      '  twikoo:',
      '    envId: https://twikoo.example.com',
      '  waline:',
      '    serverURL: ""',
      '',
    ].join('\n'),
  )

  const twikooAssets = findProviderAssets(astroFiles, 'twikoo')
  assert.ok(twikooAssets.some(file => file.endsWith('.js')), `expected Twikoo JS asset, got: ${twikooAssets.join(', ')}`)
  assert.ok(twikooAssets.some(file => file.endsWith('.css')), `expected Twikoo CSS asset, got: ${twikooAssets.join(', ')}`)
  assert.deepEqual(findProviderAssets(astroFiles, 'waline'), [])

  const wrapper = doc.querySelector('#twikoo-wrapper')
  assert.ok(wrapper, 'expected #twikoo-wrapper container to be rendered')
  assert.equal(doc.querySelector('#giscus'), null)
  assert.equal(doc.querySelector('#waline'), null)

  const config = JSON.parse(wrapper.getAttribute('data-config') ?? '{}') as { twikooCSS?: string }
  assert.ok(config.twikooCSS, 'expected twikooCSS in data-config')
  assert.ok(config.twikooCSS.includes('/_astro/'), `expected hashed Twikoo CSS path in data-config, got: ${config.twikooCSS}`)
  await access(join(outDir, config.twikooCSS.replace(/^\/+/, '')))

  const twikooScript = doc.querySelectorAll('script[src]').find(script => /twikoo.*\.js$/i.test(script.getAttribute('src') ?? ''))
  assert.ok(twikooScript, 'expected inline script tag referencing emitted Twikoo JS asset')
  await access(join(outDir, (twikooScript.getAttribute('src') ?? '').replace(/^\/+/, '')))

  const loadedCss = await readLoadedCss(doc, outDir)
  assert.ok(loadedCss.css.includes('#twikoo'), 'Twikoo page must load compiled #twikoo comment CSS rules')
  assert.equal(loadedCss.css.includes('#waline'), false, 'Twikoo-only page must not load Waline comment CSS rules')
  assert.equal(loadedCss.css.includes('--at-apply'), false, 'Twikoo comment CSS must not contain raw --at-apply')
  assert.equal(
    doc.querySelectorAll('link[rel="stylesheet"]').length,
    doc.querySelectorAll('head link[rel="stylesheet"]').length,
    'comment CSS links must be emitted in <head>, not inside <body>',
  )
  assert.equal(doc.querySelectorAll('body style').length, 0, 'comment CSS must not be inlined inside <body>')
  assert.ok(
    doc.querySelectorAll('head link[rel="stylesheet"]').length > 0 || doc.querySelectorAll('head style').length > 0,
    'Twikoo comment CSS must be referenced from <head>',
  )
})

test('Waline-only build emits Waline JS/CSS assets, references them in HTML, and omits Twikoo assets', async (t) => {
  const { outDir, astroFiles, doc } = await buildCommentFixture(
    t,
    [
      'site:',
      '  url: https://example.com',
      'comment:',
      '  enabled: true',
      '  giscus:',
      '    repo: ""',
      '  twikoo:',
      '    envId: ""',
      '  waline:',
      '    serverURL: https://waline.example.com',
      '',
    ].join('\n'),
  )

  const walineAssets = findProviderAssets(astroFiles, 'waline')
  assert.ok(walineAssets.some(file => file.endsWith('.js')), `expected Waline JS asset, got: ${walineAssets.join(', ')}`)
  assert.ok(walineAssets.some(file => file.endsWith('.css')), `expected Waline CSS asset, got: ${walineAssets.join(', ')}`)
  assert.deepEqual(findProviderAssets(astroFiles, 'twikoo'), [])

  const container = doc.querySelector('#waline')
  assert.ok(container, 'expected #waline container to be rendered')
  assert.equal(doc.querySelector('#giscus'), null)
  assert.equal(doc.querySelector('#twikoo-wrapper'), null)

  const config = JSON.parse(container.getAttribute('data-config') ?? '{}') as {
    walineJS?: string
    walineCSS?: string
  }
  assert.ok(config.walineJS, 'expected walineJS in data-config')
  assert.ok(config.walineCSS, 'expected walineCSS in data-config')
  assert.ok(config.walineJS.includes('/_astro/'), `expected hashed Waline JS path in data-config, got: ${config.walineJS}`)
  assert.ok(config.walineCSS.includes('/_astro/'), `expected hashed Waline CSS path in data-config, got: ${config.walineCSS}`)
  await access(join(outDir, config.walineJS.replace(/^\/+/, '')))
  await access(join(outDir, config.walineCSS.replace(/^\/+/, '')))

  const loadedCss = await readLoadedCss(doc, outDir)
  assert.ok(loadedCss.css.includes('#waline'), 'Waline page must load compiled #waline comment CSS rules')
  assert.equal(loadedCss.css.includes('#twikoo'), false, 'Waline-only page must not load Twikoo comment CSS rules')
  assert.equal(loadedCss.css.includes('--at-apply'), false, 'Waline comment CSS must not contain raw --at-apply')
  assert.equal(
    doc.querySelectorAll('link[rel="stylesheet"]').length,
    doc.querySelectorAll('head link[rel="stylesheet"]').length,
    'comment CSS links must be emitted in <head>, not inside <body>',
  )
  assert.equal(doc.querySelectorAll('body style').length, 0, 'comment CSS must not be inlined inside <body>')
  assert.ok(
    doc.querySelectorAll('head link[rel="stylesheet"]').length > 0 || doc.querySelectorAll('head style').length > 0,
    'Waline comment CSS must be referenced from <head>',
  )
})
