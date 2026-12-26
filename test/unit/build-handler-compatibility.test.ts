import type { Nuxt } from '@nuxt/schema'
import type { RendererType } from '../../src/runtime/types'
import { realpathSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { resolveModulePath } from 'exsolve'
import { parseSync } from 'oxc-parser'
import { isAbsolute, join, normalize } from 'pathe'
import { build } from 'vite'
import { assert, describe, expect, it, vi } from 'vitest'

const compatibilityApplications = vi.hoisted(() => [] as RendererType[][])

vi.mock('exsolve', { spy: true })

vi.mock('../../src/compatibility', () => ({
  applyNitroPresetCompatibility: vi.fn(async (_config, options: { detectedRenderers: Set<RendererType> }) => {
    compatibilityApplications.push([...options.detectedRenderers])
  }),
  getPresetNitroPresetCompatibility: vi.fn(() => ({})),
  resolveOgImagePreset: vi.fn(() => 'node-server'),
}))

vi.mock('../../src/utils/dependencies', () => ({
  getMissingDependencies: vi.fn(async () => ['not-installed']),
  getRecommendedBinding: vi.fn(() => 'node'),
}))

const { setupBuildHandler } = await import('../../src/build/build')
const { setupDevHandler } = await import('../../src/build/dev')

function createNuxtHarness() {
  const hooks = new Map<string, (...args: any[]) => any>()
  const nuxt = {
    hooks: {
      hook: vi.fn((name: string, callback: (...args: any[]) => any) => hooks.set(name, callback)),
    },
    options: {
      nitro: {
        preset: 'node-server',
      },
    },
  } as unknown as Nuxt
  return { hooks, nuxt }
}

async function setupBuildStubs() {
  const { hooks, nuxt } = createNuxtHarness()
  await setupBuildHandler({} as any, {} as any, () => new Set(), nuxt)
  return { hooks, nuxt, virtual: nuxt.options.nitro.virtual as Record<string, string> }
}

function expectProxyStub(code: string) {
  const { program, errors } = parseSync('stub.mjs', code)
  expect(errors).toEqual([])
  const [declaration, ...exportStatements] = program.body
  assert(declaration?.type === 'ImportDeclaration')
  const specifier = declaration.specifiers?.[0]
  assert(specifier?.type === 'ImportDefaultSpecifier')
  const path = declaration.source.value
  expect(isAbsolute(path)).toBe(true)
  expect(exportStatements).toMatchObject([
    { type: 'ExportDefaultDeclaration', declaration: { type: 'Identifier', name: specifier.local.name } },
    { type: 'ExportAllDeclaration', source: { value: path } },
  ])
  return path
}

describe('build handler virtual stubs', () => {
  const proxyPath = realpathSync(new URL(import.meta.resolve('mocked-exports/proxy')))

  it('imports and re-exports the installed proxy from every stub', async () => {
    const { virtual } = await setupBuildStubs()
    expect(Object.keys(virtual).sort()).toEqual([
      'bufferutil',
      'chromium-bidi',
      'chromium-bidi/lib/cjs/bidiMapper/BidiMapper',
      'chromium-bidi/lib/cjs/bidiMapper/BidiMapper.js',
      'electron',
      'electron/index',
      'electron/index.js',
      'playwright-core',
      'queue',
      'utf-8-validate',
    ])
    for (const code of Object.values(virtual))
      expect(realpathSync(expectProxyStub(code))).toBe(proxyPath)
    expect(resolveModulePath).toHaveBeenCalledWith('mocked-exports/proxy', {
      from: new URL('../../src/build/build.ts', import.meta.url).href,
      preserveSymlinks: true,
    })
  })

  it('removes only playwright-core for prerendering and leaves the deployed stubs intact', async () => {
    const { hooks, nuxt, virtual } = await setupBuildStubs()
    await hooks.get('nitro:init')!({ hooks: nuxt.hooks, options: nuxt.options.nitro })
    const prerender = { virtual }
    const { 'playwright-core': playwright, ...remaining } = virtual
    await hooks.get('prerender:config')!(prerender)

    expect(prerender.virtual).toEqual(remaining)
    expect(nuxt.options.nitro.virtual?.['playwright-core']).toBe(playwright)
    for (const code of Object.values(prerender.virtual))
      expect(realpathSync(expectProxyStub(code))).toBe(proxyPath)
  })

  it('escapes backslashes and quotes in the resolved proxy path', async () => {
    const path = String.raw`C:\users\O'Brien\node_modules\mocked-exports\lib\proxy.mjs`
    vi.mocked(resolveModulePath).mockReturnValueOnce(path)
    const { virtual } = await setupBuildStubs()
    const importedPath = expectProxyStub(virtual.bufferutil)
    expect(importedPath).toBe(path)
  })

  it('bundles a stub in an app without node_modules', async () => {
    const { virtual } = await setupBuildStubs()
    const root = await mkdtemp(join(tmpdir(), 'og-image-stub-'))
    try {
      const input = join(root, 'bufferutil.mjs')
      await writeFile(input, virtual.bufferutil)
      const bundle = await build({
        root,
        configFile: false,
        logLevel: 'silent',
        build: {
          write: false,
          rolldownOptions: { input, preserveEntrySignatures: 'strict' },
        },
      })
      assert('output' in bundle)
      expect(bundle.output).toHaveLength(1)
      const [chunk] = bundle.output
      assert(chunk?.type === 'chunk')
      expect(chunk.moduleIds).toContain(normalize(proxyPath))
      expect(chunk.imports).toEqual([])
      expect(chunk.exports).toEqual(['default'])
      const output = join(root, 'bundle.mjs')
      await writeFile(output, chunk.code)
      const mod = createRequire(import.meta.url)(output)
      expect(typeof mod.default).toBe('function')
      expect(mod.default.__mock__).toBe(true)
    }
    finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('build handler compatibility', () => {
  it.each([false, true, { driver: 'memory' }] as const)('leaves cache mounting to nitro:config without renderers (%s)', async (runtimeCacheStorage) => {
    const { nuxt } = createNuxtHarness()
    const writeLegacyStorage = vi.fn()
    Object.defineProperty(nuxt.options.nitro, 'storage', {
      get: () => undefined,
      set: writeLegacyStorage,
    })

    await setupBuildHandler(
      { runtimeCacheStorage } as any,
      {} as any,
      () => new Set(),
      nuxt,
    )

    expect(writeLegacyStorage).not.toHaveBeenCalled()
  })

  it('reapplies compatibility for renderers discovered after module setup', async () => {
    compatibilityApplications.length = 0
    const { hooks, nuxt } = createNuxtHarness()
    const detectedRenderers = new Set<RendererType>()

    await setupBuildHandler(
      { runtimeCacheStorage: false } as any,
      { resolvePath: vi.fn(async path => path) } as any,
      () => detectedRenderers,
      nuxt,
    )
    detectedRenderers.add('satori')

    await hooks.get('nitro:init')?.({
      hooks: { hook: vi.fn() },
      options: nuxt.options.nitro,
    })

    expect(compatibilityApplications).toEqual([
      [],
      ['satori'],
    ])
  })

  it('reapplies development compatibility for late renderers', async () => {
    compatibilityApplications.length = 0
    const { hooks, nuxt } = createNuxtHarness()
    const detectedRenderers = new Set<RendererType>()

    await setupDevHandler(
      {} as any,
      {} as any,
      () => detectedRenderers,
      nuxt,
    )
    detectedRenderers.add('browser')

    await hooks.get('nitro:init')?.({ options: nuxt.options.nitro })

    expect(compatibilityApplications).toEqual([
      [],
      ['browser'],
    ])
  })
})
