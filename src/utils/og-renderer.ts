import type { OGImageOptions } from './og-cache'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

export const MAX_OG_WORKERS = 4

export interface OgRenderTask {
  key: string
  options: OGImageOptions
}

export interface OgPoolOptions {
  maxWorkers?: number
  themeRoot?: string
  workerUrl?: URL
}

interface WorkerResponse {
  id: number
  bytes?: Uint8Array
  error?: string
}

/**
 * Convert an internal OG page key into its output route slug, preserving
 * dot-segments such as `.en` and `.ja` while stripping a trailing `.md`
 * (or other single extension) and collapsing `/index.png` to `.png`.
 */
export function toOgSlug(pageKey: string, format: OGImageOptions['format'] = 'PNG'): string {
  const extension = `.${format.toLowerCase()}`
  let slug = pageKey.replace(/^\/src\/pages\//, '')
  slug = slug.replace(/\.[^.]*$/, '') + extension
  slug = slug.replace(/\/index\.(?:png|jpeg|webp)$/, extension)
  return slug
}

/**
 * Resolve the filesystem URL of `og-worker.ts` across direct Node/tsx runs,
 * standalone Astro builds, and bundled consumer builds where `import.meta.url`
 * points to an emitted SSR chunk rather than `src/utils/`.
 */
export function resolveOgWorkerUrl(themeRoot?: string): URL {
  const adjacentUrl = new URL('./og-worker.ts', import.meta.url)
  if (adjacentUrl.protocol === 'file:' && existsSync(fileURLToPath(adjacentUrl))) {
    return adjacentUrl
  }

  if (themeRoot) {
    const fromThemeRoot = join(themeRoot, 'src/utils/og-worker.ts')
    if (existsSync(fromThemeRoot)) {
      return pathToFileURL(fromThemeRoot)
    }
  }

  try {
    const req = createRequire(import.meta.url)
    const pkgRoot = dirname(req.resolve('retypeset-odyssey/package.json'))
    const fromPkg = join(pkgRoot, 'src/utils/og-worker.ts')
    if (existsSync(fromPkg)) {
      return pathToFileURL(fromPkg)
    }
  }
  catch {
    // Fall through to cwd fallback.
  }

  const fromCwd = join(process.cwd(), 'src/utils/og-worker.ts')
  if (existsSync(fromCwd)) {
    return pathToFileURL(fromCwd)
  }

  return adjacentUrl
}

/**
 * Render a single OG image via a one-off worker (used as fallback for
 * on-demand requests outside a `getStaticPaths` batch).
 */
export async function renderOgImage(
  options: OGImageOptions,
  poolOptions: OgPoolOptions = {},
): Promise<Uint8Array> {
  const results = await renderOgImagesInPool(
    [{ key: 'single', options }],
    { ...poolOptions, maxWorkers: 1 },
  )
  const bytes = results.get('single')
  if (!bytes) {
    throw new Error('OG worker returned no image bytes')
  }
  return bytes
}

/**
 * Render a batch of cache-missed OG images in parallel across a bounded
 * `node:worker_threads` pool, terminating all workers when the batch finishes.
 *
 * When `tasks` is empty, no workers are spawned.
 */
export async function renderOgImagesInPool(
  tasks: ReadonlyArray<OgRenderTask>,
  poolOptions: OgPoolOptions = {},
): Promise<Map<string, Uint8Array>> {
  const results = new Map<string, Uint8Array>()
  if (tasks.length === 0) {
    return results
  }

  const maxWorkers = Math.max(1, poolOptions.maxWorkers ?? MAX_OG_WORKERS)
  const workerCount = Math.min(availableParallelism(), maxWorkers, tasks.length)
  const workerUrl = poolOptions.workerUrl ?? resolveOgWorkerUrl(poolOptions.themeRoot)
  const workerPath = workerUrl.protocol === 'file:' ? fileURLToPath(workerUrl) : ''
  // Node 22 disallows native type-stripping for `.ts` files under `node_modules`.
  // When installed as a dependency, strip types in memory and spawn an eval worker
  // while passing `moduleUrl` so `canvaskit-wasm` and `sharp` resolve from the theme package.
  const useEvalWorker = workerPath.includes('node_modules')
  const evalWorkerCode = useEvalWorker
    ? stripTypeScriptTypes(await readFile(workerPath, 'utf8'))
    : undefined
  const workers: Worker[] = []

  try {
    await new Promise<void>((resolveAll, rejectAll) => {
      let nextTaskIndex = 0
      let completedCount = 0
      let settled = false

      const fail = (error: unknown) => {
        if (settled) {
          return
        }
        settled = true
        rejectAll(error instanceof Error ? error : new Error(String(error)))
      }

      const dispatchNext = (worker: Worker) => {
        if (settled || nextTaskIndex >= tasks.length) {
          return
        }
        const taskId = nextTaskIndex++
        worker.postMessage({
          id: taskId,
          options: tasks[taskId].options,
        })
      }

      for (let i = 0; i < workerCount; i++) {
        const worker = evalWorkerCode !== undefined
          ? new Worker(evalWorkerCode, {
              eval: true,
              workerData: { moduleUrl: workerUrl.href },
            })
          : new Worker(workerUrl)
        workers.push(worker)

        worker.on('message', (message: WorkerResponse) => {
          if (settled) {
            return
          }
          if (message.error || !message.bytes) {
            fail(new Error(message.error ?? 'OG worker returned empty image bytes'))
            return
          }
          const task = tasks[message.id]
          results.set(task.key, message.bytes)
          completedCount += 1
          if (completedCount === tasks.length) {
            settled = true
            resolveAll()
            return
          }
          dispatchNext(worker)
        })

        worker.on('error', fail)

        worker.on('exit', (code) => {
          if (!settled && code !== 0) {
            fail(new Error(`OG worker exited unexpectedly with code ${code}`))
          }
        })

        dispatchNext(worker)
      }
    })
  }
  finally {
    await Promise.allSettled(workers.map(worker => worker.terminate()))
  }

  return results
}
