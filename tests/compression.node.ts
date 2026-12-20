import type { AstroConfig } from 'astro'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import retypeset from '../integration.ts'

test('keeps Astro native compressHTML enabled without registering astro-compress', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'retypeset-compression-'))
  t.after(() => rm(root, { recursive: true, force: true }))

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
  assert.equal(update.compressHTML, true, 'Astro native compressHTML must remain enabled')

  const integrations = update.integrations ?? []
  const compressIntegrations = integrations.filter(integration =>
    typeof integration?.name === 'string' && /compress/i.test(integration.name),
  )
  assert.deepEqual(
    compressIntegrations.map(i => i?.name),
    [],
    'the theme integration must not register astro-compress',
  )
})
