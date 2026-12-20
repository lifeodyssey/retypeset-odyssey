import type { AstroConfig, AstroIntegration } from 'astro'
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import vm from 'node:vm'
import { parse } from 'node-html-parser'
import retypeset from '../integration.ts'

const execFile = promisify(execFileCallback)

async function runSetupHook(t: { after: (fn: () => Promise<void>) => void }, yamlContent?: string) {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-partytown-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  if (yamlContent !== undefined) {
    await writeFile(join(root, 'retypeset.config.yaml'), yamlContent, 'utf8')
  }

  const hook = retypeset().hooks['astro:config:setup']!
  type HookContext = Parameters<typeof hook>[0]
  const config = { root: pathToFileURL(`${root}/`) } as AstroConfig
  let update: Parameters<HookContext['updateConfig']>[0] | undefined

  const context: Pick<HookContext, 'config' | 'injectRoute' | 'updateConfig'> = {
    config,
    injectRoute() {},
    updateConfig(value) {
      update = value
      return config
    },
  }
  await hook(context as HookContext)
  assert.ok(update, 'the integration must update the Astro configuration')
  return update.integrations ?? []
}

test('omits Partytown when umamiAnalyticsID is not configured (default and GA4-only)', async (t) => {
  const defaultIntegrations = await runSetupHook(t)
  assert.equal(
    defaultIntegrations.some(i => i.name === '@astrojs/partytown'),
    false,
    'default config without Umami must not register @astrojs/partytown',
  )

  const gaOnlyIntegrations = await runSetupHook(t, 'seo:\n  googleAnalyticsID: G-TEST123456\n')
  assert.equal(
    gaOnlyIntegrations.some(i => i.name === '@astrojs/partytown'),
    false,
    'GA4-only config must not register @astrojs/partytown',
  )
})

test('registers Partytown without GA4 forwarders when umamiAnalyticsID is configured', async (t) => {
  const integrations = await runSetupHook(t, 'seo:\n  umamiAnalyticsID: umami-website-id\n')
  const pt = integrations.find(i => i.name === '@astrojs/partytown') as AstroIntegration | undefined
  assert.ok(pt, 'Umami config must register @astrojs/partytown')

  // Inspect the inline bootstrap script emitted by @astrojs/partytown to ensure
  // GA4-specific forward entries (dataLayer.push, gtag) are no longer configured.
  const injectedScripts: string[] = []
  const ptHook = pt.hooks['astro:config:setup']
  assert.ok(ptHook, '@astrojs/partytown must define astro:config:setup')
  type PtHookContext = Parameters<typeof ptHook>[0]
  await ptHook({
    config: { base: '/', root: pathToFileURL(`${tmpdir()}/`) } as AstroConfig,
    command: 'build',
    injectScript(_stage: string, content: string) {
      injectedScripts.push(content)
    },
    updateConfig(v: unknown) {
      return v as AstroConfig
    },
  } as unknown as PtHookContext)

  const bootstrap = injectedScripts.join('\n')
  assert.ok(!bootstrap.includes('dataLayer.push'), 'Partytown config must not forward dataLayer.push')
  assert.ok(!bootstrap.includes('"gtag"'), 'Partytown config must not forward gtag')
})

test('GA4 build renders plain async and inline scripts without Partytown assets or bootstrap', async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), 'retypeset-ga4-build-'))
  t.after(() => rm(tempDir, { recursive: true, force: true }))

  const configPath = join(tempDir, 'retypeset.config.yaml')
  const astroConfigPath = join(tempDir, 'astro.config.mjs')
  const outDir = join(tempDir, 'dist')
  const repoRoot = fileURLToPath(new URL('../', import.meta.url))
  const integrationUrl = new URL('../integration.ts', import.meta.url).href

  await writeFile(
    configPath,
    'seo:\n  googleAnalyticsID: G-TEST123456\n',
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

  // No /~partytown directory should be emitted
  await assert.rejects(access(join(outDir, '~partytown')), { code: 'ENOENT' })

  const indexHtml = await readFile(join(outDir, 'index.html'), 'utf8')
  const doc = parse(indexHtml)

  // No Partytown scripts anywhere in the document
  assert.equal(doc.querySelector('script[type="text/partytown"]'), null, 'must not render any type="text/partytown" script')
  assert.ok(!indexHtml.includes('/~partytown/'), 'must not inject Partytown bootstrap script')

  // External GA4 script is plain async
  const gaExternal = doc.querySelector('head script[src="https://www.googletagmanager.com/gtag/js?id=G-TEST123456"]')
  assert.ok(gaExternal, 'must render the external GA4 script tag')
  assert.ok(gaExternal.hasAttribute('async'), 'external GA4 script must have async attribute')
  assert.equal(gaExternal.getAttribute('type'), undefined, 'external GA4 script must not have type="text/partytown"')

  // Inline GA4 init script is plain inline, configures gtag once, and guards against duplicate setup
  const inlineScripts = doc.querySelectorAll('head script:not([src])')
  const gaInit = inlineScripts.find(s => s.textContent.includes('dataLayer') && s.textContent.includes('gtag'))
  assert.ok(gaInit, 'must render the inline GA4 initialization script')
  assert.equal(gaInit.getAttribute('type'), undefined, 'inline GA4 script must not have type="text/partytown"')
  assert.ok(gaInit.textContent.includes('G-TEST123456'), 'inline GA4 script must embed googleAnalyticsID')

  const listeners: Record<string, Array<() => void>> = {}
  const mockLocation = {
    href: 'https://zhenjia.dev/',
    pathname: '/',
    search: '',
  }
  const mockDocument = {
    title: 'Home | Retypeset',
    addEventListener(event: string, listener: () => void) {
      listeners[event] ??= []
      listeners[event].push(listener)
    },
  }
  const mockWindow: Record<string, unknown> = {
    URL,
    location: mockLocation,
    document: mockDocument,
  }
  mockWindow.window = mockWindow
  const context = vm.createContext(mockWindow)
  vm.runInContext(gaInit.textContent, context)
  assert.equal(typeof mockWindow.gtag, 'function', 'inline GA4 script must define window.gtag')
  assert.ok(Array.isArray(mockWindow.dataLayer), 'inline GA4 script must initialize window.dataLayer')
  const entries = (mockWindow.dataLayer as IArguments[]).map(args => structuredClone([...args]))
  assert.equal(entries.length, 2, 'inline GA4 script must queue js and config calls')
  assert.equal(entries[0][0], 'js')
  assert.deepEqual(entries[1], ['config', 'G-TEST123456', { send_page_view: false }])
  assert.equal(listeners['astro:page-load']?.length, 1, 'must register a single astro:page-load listener')

  // Re-running the inline script must not duplicate js/config setup or listeners
  vm.runInContext(gaInit.textContent, context)
  assert.equal((mockWindow.dataLayer as unknown[]).length, 2, 're-running GA4 init script must not duplicate setup')
  assert.equal(listeners['astro:page-load']?.length, 1, 're-running GA4 init script must not register duplicate listeners')

  // Initial load and subsequent SPA navigations emit one page_view each with updated route metadata
  for (const listener of listeners['astro:page-load']) {
    listener()
  }
  mockLocation.href = 'https://zhenjia.dev/posts/hello?ref=home'
  mockLocation.pathname = '/posts/hello'
  mockLocation.search = '?ref=home'
  mockDocument.title = 'Hello | Retypeset'
  for (const listener of listeners['astro:page-load']) {
    listener()
  }
  mockLocation.href = 'https://zhenjia.dev/about'
  mockLocation.pathname = '/about'
  mockLocation.search = ''
  mockDocument.title = 'About | Retypeset'
  for (const listener of listeners['astro:page-load']) {
    listener()
  }

  const allEntries = Array.from(mockWindow.dataLayer as IArguments[], args => structuredClone([...args]))
  const pageViews = allEntries.filter(entry => entry[0] === 'event' && entry[1] === 'page_view')
  assert.deepEqual(pageViews, [
    ['event', 'page_view', {
      page_location: 'https://zhenjia.dev/',
      page_path: '/',
      page_title: 'Home | Retypeset',
    }],
    ['event', 'page_view', {
      page_location: 'https://zhenjia.dev/posts/hello?ref=home',
      page_path: '/posts/hello?ref=home',
      page_title: 'Hello | Retypeset',
    }],
    ['event', 'page_view', {
      page_location: 'https://zhenjia.dev/about',
      page_path: '/about',
      page_title: 'About | Retypeset',
    }],
  ])

  // robots.txt should not disallow /~partytown/ when Partytown is not enabled
  const robotsTxt = await readFile(join(outDir, 'robots.txt'), 'utf8')
  assert.ok(!robotsTxt.includes('/~partytown/'), 'robots.txt must not disallow /~partytown/ when Partytown is omitted')
})

test('GA4 build with customGoogleAnalyticsJS preserves transport_url alongside send_page_view: false', async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), 'retypeset-ga4-custom-'))
  t.after(() => rm(tempDir, { recursive: true, force: true }))

  const configPath = join(tempDir, 'retypeset.config.yaml')
  const astroConfigPath = join(tempDir, 'astro.config.mjs')
  const outDir = join(tempDir, 'dist')
  const repoRoot = fileURLToPath(new URL('../', import.meta.url))
  const integrationUrl = new URL('../integration.ts', import.meta.url).href
  const customJsUrl = 'https://analytics.example.com/gtag/js?id=G-CUSTOM1234'

  await writeFile(
    configPath,
    [
      'seo:',
      '  googleAnalyticsID: G-CUSTOM1234',
      'preload:',
      `  customGoogleAnalyticsJS: ${JSON.stringify(customJsUrl)}`,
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

  const indexHtml = await readFile(join(outDir, 'index.html'), 'utf8')
  const doc = parse(indexHtml)

  const gaExternal = doc.querySelector(`head script[src="${customJsUrl}"]`)
  assert.ok(gaExternal, 'must render the external GA4 script tag with customGoogleAnalyticsJS')
  assert.ok(gaExternal.hasAttribute('async'), 'external GA4 script must have async attribute')

  const inlineScripts = doc.querySelectorAll('head script:not([src])')
  const gaInit = inlineScripts.find(s => s.textContent.includes('dataLayer') && s.textContent.includes('gtag'))
  assert.ok(gaInit, 'must render the inline GA4 initialization script')

  const listeners: Record<string, Array<() => void>> = {}
  const mockWindow: Record<string, unknown> = {
    URL,
    location: { href: 'https://zhenjia.dev/', pathname: '/', search: '' },
    document: {
      title: 'Home',
      addEventListener(event: string, listener: () => void) {
        listeners[event] ??= []
        listeners[event].push(listener)
      },
    },
  }
  mockWindow.window = mockWindow
  const context = vm.createContext(mockWindow)
  vm.runInContext(gaInit.textContent, context)

  const entries = (mockWindow.dataLayer as IArguments[]).map(args => structuredClone([...args]))
  assert.deepEqual(entries[1], ['config', 'G-CUSTOM1234', {
    send_page_view: false,
    transport_url: 'https://analytics.example.com',
  }])
  assert.equal(listeners['astro:page-load']?.length, 1)
})
