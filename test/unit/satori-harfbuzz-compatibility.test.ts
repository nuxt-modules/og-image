import type { Resolver } from '@nuxt/kit'
import type { NitroConfig } from 'nitropack/config'
import type { RendererType } from '../../src/runtime/types'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyNitroPresetCompatibility } from '../../src/compatibility'

const state = vi.hoisted(() => ({ preset: 'node-server', buildDir: '' }))

vi.mock('@nuxt/kit', () => ({
  addTemplate: vi.fn(),
  getNuxtVersion: () => '4.6.0',
  useNuxt: () => ({ options: { dev: false, nitro: { static: false }, buildDir: state.buildDir } }),
}))
vi.mock('../../src/kit', () => ({ resolveNitroPreset: () => state.preset }))

const harfbuzzSatori = { dependencies: { harfbuzzjs: '0.10.0' } }

let root: string
let appIndex = 0

async function createSatoriInstall(manifest: Record<string, unknown>, options: { harfbuzzjs?: boolean } = {}) {
  const appDir = join(root, `app-${appIndex++}`)
  const satoriDir = join(appDir, 'node_modules/satori')
  const harfbuzzDir = join(appDir, 'node_modules/harfbuzzjs')
  await mkdir(satoriDir, { recursive: true })
  await writeFile(join(satoriDir, 'package.json'), JSON.stringify({ name: 'satori', version: '0.63.2', ...manifest }))
  await writeFile(join(satoriDir, 'layout.wasm'), '')
  if (options.harfbuzzjs) {
    await mkdir(harfbuzzDir, { recursive: true })
    await writeFile(join(harfbuzzDir, 'package.json'), JSON.stringify({ name: 'harfbuzzjs', version: '0.10.0' }))
    await writeFile(join(harfbuzzDir, 'hb.wasm'), '')
    await writeFile(join(harfbuzzDir, 'hb.js'), '')
    await writeFile(join(harfbuzzDir, 'hbjs.js'), 'module.exports = hb => { hb.addFunction(() => 0, "iiiii") }\n')
  }
  const resolve = {
    resolvePath: async (path: string) => path.startsWith('satori/') ? join(satoriDir, basename(path)) : path,
  } as Resolver
  return { harfbuzzDir, resolve }
}

async function apply(resolve: Resolver, cloudflare?: NitroConfig['cloudflare']) {
  const config: NitroConfig = { alias: {}, virtual: {}, cloudflare }
  await applyNitroPresetCompatibility(config, {
    resolve,
    detectedRenderers: new Set<RendererType>(['satori']),
  })
  return config
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'og-image-satori-compat-'))
  state.buildDir = join(root, 'build')
})

afterEach(() => {
  state.preset = 'node-server'
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

it.each([
  ['vercel-edge', undefined],
  ['cloudflare-module', { nodeCompat: false, deployConfig: false }],
] satisfies [string, NitroConfig['cloudflare']][])('isolates Satori debug contexts on %s without process.getBuiltinModule', async (preset, cloudflare) => {
  state.preset = preset
  const { resolve } = await createSatoriInstall({ version: '0.65.0' })
  const config = await apply(resolve, cloudflare)
  const code = config.virtual?.['#og-image/bindings/async-context']
  vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined)
  try {
    const { default: getAsyncLocalStorage } = await import(`data:text/javascript,${encodeURIComponent(String(code))}`)
    const AsyncLocalStorage = await getAsyncLocalStorage()
    const context = new AsyncLocalStorage()
    const results = await Promise.all(['first', 'second'].map(name => context.run(name, async () => {
      await Promise.resolve()
      return context.getStore()
    })))
    expect(results).toEqual(['first', 'second'])
  }
  finally {
    vi.restoreAllMocks()
  }
})

it.each([
  'No such module "node:async_hooks".',
  'Module not found: node:async_hooks',
])('starts without async context when Wrangler ignores inline flags (%s)', async (message) => {
  state.preset = 'cloudflare-module'
  const { resolve } = await createSatoriInstall({ version: '0.65.0' })
  const config = await apply(resolve, { deployConfig: false, wrangler: { compatibility_flags: ['nodejs_als'] } })
  const code = config.virtual?.['#og-image/bindings/async-context']
  const url = `data:text/javascript,${encodeURIComponent(String(code))}#${encodeURIComponent(message)}`
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (context.parentURL === url && id === 'node:async_hooks')
        throw new Error(message)
      return next(id, context)
    },
  })
  try {
    const binding = await import(url)
    expect(await binding.default()).toBeUndefined()
  }
  finally {
    hooks.deregister()
  }
})

describe('satori HarfBuzz compatibility', () => {
  it('configures Satori without HarfBuzz', async () => {
    state.preset = 'cloudflare'
    const { resolve } = await createSatoriInstall({ version: '0.65.0' })

    const config = await apply(resolve)

    expect(config.alias?.['#og-image/layout-wasm']).toBeDefined()
    expect(config.alias?.harfbuzzjs).toBeUndefined()
    expect(config.alias?.['#og-image/harfbuzz-factory']).toBeUndefined()
    expect(config.alias?.['#og-image/harfbuzz-wasm']).toBeUndefined()
    expect(config.virtual?.['#og-image/harfbuzz-callbacks']).toBeUndefined()
  })

  it('ignores a HarfBuzz from elsewhere in the tree', async () => {
    state.preset = 'cloudflare'
    const { resolve } = await createSatoriInstall({ version: '0.65.0' }, { harfbuzzjs: true })

    const config = await apply(resolve)

    expect(config.alias?.['#og-image/harfbuzz-factory']).toBeUndefined()
    expect(config.virtual?.['#og-image/harfbuzz-callbacks']).toBeUndefined()
  })

  it('replaces HarfBuzz on wasm targets', async () => {
    state.preset = 'cloudflare'
    const { harfbuzzDir, resolve } = await createSatoriInstall(harfbuzzSatori, { harfbuzzjs: true })

    const config = await apply(resolve)

    expect(config.alias?.['#og-image/harfbuzz-factory']).toBe(join(harfbuzzDir, 'hb.js'))
    expect(config.alias?.['#og-image/harfbuzz-wasm']).toBe(`${join(harfbuzzDir, 'hb.wasm')}?module`)
    expect(config.virtual?.['#og-image/harfbuzz-callbacks']).toBeTruthy()
  })

  it('traces HarfBuzz on node targets', async () => {
    const { harfbuzzDir, resolve } = await createSatoriInstall(harfbuzzSatori, { harfbuzzjs: true })

    const config = await apply(resolve)

    expect(config.externals?.traceInclude).toEqual([join(harfbuzzDir, 'hb.wasm')])
  })

  it('fails when Satori depends on HarfBuzz but it cannot be resolved', async () => {
    const { resolve } = await createSatoriInstall(harfbuzzSatori)

    await expect(apply(resolve)).rejects.toThrow(/harfbuzzjs\/hb\.wasm could not be resolved/)
  })
})
