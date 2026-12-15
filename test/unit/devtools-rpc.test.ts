import type { Nuxt } from 'nuxt/schema'
import type { ModuleOptions } from '../../src/module'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupDevToolsUI } from '../../src/build/devtools'

const { refreshRouteData, setupDevToolsRpc } = vi.hoisted(() => {
  const refreshRouteData = Object.assign(
    vi.fn().mockRejectedValue(new Error('RPC timeout')),
    { asEvent: vi.fn().mockResolvedValue(undefined) },
  )

  return {
    refreshRouteData,
    setupDevToolsRpc: vi.fn((_namespace: string, _functions: object, _nuxt: Nuxt) => Promise.resolve({
      broadcast: {
        refresh: Object.assign(vi.fn(), { asEvent: vi.fn() }),
        refreshGlobalData: Object.assign(vi.fn(), { asEvent: vi.fn() }),
        refreshRouteData,
      },
    })),
  }
})

vi.mock('nuxtseo-shared/devtools', () => ({
  setupDevToolsRpc,
  setupDevToolsUI: vi.fn(),
}))

describe('devtools RPC broadcasts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('refreshes component templates when an RPC creates a component outside Nuxt hooks', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'og-image-rpc-'))
    const refresh = vi.fn()
    const reload = vi.fn()
    const nuxt = {
      options: { rootDir, srcDir: rootDir },
      callHook: refresh,
      hook: vi.fn(),
      hooks: { hook: vi.fn((_name, callback) => callback({ hooks: { callHook: reload } })) },
    } as unknown as Nuxt

    try {
      setupDevToolsUI({ componentDirs: [] } as ModuleOptions, path => path, nuxt)
      const rpc = setupDevToolsRpc.mock.calls[0]![1] as import('../../src/rpc-types').ServerFunctions
      const path = await rpc.createComponent({ name: 'NewImage', renderer: 'takumi', pageFile: '' })

      expect((await stat(path)).isFile()).toBe(true)
      expect(refresh).toHaveBeenCalledWith('builder:generateApp', expect.objectContaining({ filter: expect.any(Function) }))
      expect(reload).toHaveBeenCalledWith('rollup:reload')
    }
    finally {
      await rm(rootDir, { recursive: true, force: true })
    }
  })

  it('sends route refreshes as events without waiting for a response', async () => {
    const callbacks = new Map<string, (...args: any[]) => unknown>()
    const hook = vi.fn((name: string, callback: (...args: any[]) => unknown) => {
      callbacks.set(name, callback)
    })
    const nuxt = {
      hook,
      hooks: { hook },
      options: {
        css: [],
        rootDir: '/project',
        srcDir: '/project/app',
      },
    } as unknown as Nuxt

    setupDevToolsUI(
      { componentDirs: [] } as unknown as ModuleOptions,
      path => path,
      nuxt,
    )

    await vi.waitFor(() => expect(callbacks.has('builder:watch')).toBe(true))
    callbacks.get('builder:watch')!('change', 'pages/index.vue')

    expect(refreshRouteData).not.toHaveBeenCalled()
    expect(refreshRouteData.asEvent).toHaveBeenCalledWith('pages/index.vue')
  })
})
