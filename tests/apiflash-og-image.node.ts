import type { AstroConfig } from 'astro'
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { access, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { parse } from 'node-html-parser'
import retypeset from '../integration.ts'

const execFile = promisify(execFileCallback)
const CANARY_KEY = 'CANARY_APIFLASH_KEY_00000000'

async function collectHtmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...await collectHtmlFiles(fullPath))
    }
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      files.push(fullPath)
    }
  }
  return files
}

test('deprecated seo.apiflashKey warns and is stripped from virtual config', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-apiflash-hook-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await writeFile(
    join(root, 'retypeset.config.yaml'),
    `seo:\n  apiflashKey: "${CANARY_KEY}"\n`,
    'utf8',
  )

  const hook = retypeset().hooks['astro:config:setup']!
  type HookContext = Parameters<typeof hook>[0]
  const config = { root: pathToFileURL(`${root}/`) } as AstroConfig
  let update: Parameters<HookContext['updateConfig']>[0] | undefined

  const warnings: string[] = []
  const originalWarn = console.warn
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '))
  }
  t.after(() => {
    console.warn = originalWarn
  })

  const context: Pick<HookContext, 'config' | 'injectRoute' | 'updateConfig'> = {
    config,
    injectRoute() {},
    updateConfig(value) {
      update = value
      return config
    },
  }

  await hook(context as HookContext)

  assert.ok(
    warnings.some(message => message.includes('seo.apiflashKey') && message.includes('deprecated')),
    'configuring seo.apiflashKey must emit a deprecation warning',
  )

  const plugins = (update?.vite?.plugins ?? []).flat() as Array<{
    name?: string
    load?: (id: string) => string | undefined
  }>
  const virtualConfigPlugin = plugins.find(plugin => plugin?.name === 'retypeset-config-loader')
  assert.ok(virtualConfigPlugin?.load, 'retypeset-config-loader plugin must be registered')

  const virtualCode = virtualConfigPlugin.load('\0virtual:retypeset/config')
  assert.ok(virtualCode, 'virtual config module must return code')
  assert.ok(!virtualCode.includes(CANARY_KEY), 'virtual config module must not serialize apiflashKey')
})

test('production build never leaks seo.apiflashKey and uses /og/site.png on non-post pages', async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), 'retypeset-apiflash-build-'))
  t.after(() => rm(tempDir, { recursive: true, force: true }))

  const configPath = join(tempDir, 'retypeset.config.yaml')
  const astroConfigPath = join(tempDir, 'astro.config.mjs')
  const outDir = join(tempDir, 'dist')
  const repoRoot = fileURLToPath(new URL('../', import.meta.url))
  const integrationUrl = new URL('../integration.ts', import.meta.url).href

  await writeFile(
    configPath,
    `seo:\n  apiflashKey: "${CANARY_KEY}"\n`,
    'utf8',
  )

  await writeFile(
    astroConfigPath,
    [
      `import retypeset from ${JSON.stringify(integrationUrl)}`,
      'export default {',
      `  outDir: ${JSON.stringify(outDir)},`,
      `  integrations: [retypeset({ config: ${JSON.stringify(configPath)} })],`,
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

  const htmlFiles = await collectHtmlFiles(outDir)
  assert.ok(htmlFiles.length > 0, 'build must emit HTML pages')

  for (const htmlFile of htmlFiles) {
    const html = await readFile(htmlFile, 'utf8')
    assert.ok(
      !html.includes(CANARY_KEY),
      `${relative(outDir, htmlFile)} must not contain seo.apiflashKey`,
    )
    assert.ok(
      !html.includes('api.apiflash.com'),
      `${relative(outDir, htmlFile)} must not reference api.apiflash.com`,
    )
  }

  for (const page of ['index.html', 'en.html', 'ja.html', '404.html']) {
    const html = await readFile(join(outDir, page), 'utf8')
    const doc = parse(html)
    const ogImage = doc.querySelector('meta[property="og:image"]')?.getAttribute('content')
    const twitterImage = doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content')
    assert.equal(ogImage, 'https://zhenjia.dev/og/site.png', `${page} og:image must point to /og/site.png`)
    assert.equal(twitterImage, 'https://zhenjia.dev/og/site.png', `${page} twitter:image must point to /og/site.png`)
  }

  await access(join(outDir, 'og', 'site.png'))
})
