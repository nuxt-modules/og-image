import type { OgImageRenderEventContext } from '../../src/runtime/types'
import { AsyncLocalStorage } from 'node:async_hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import renderer from '../../src/runtime/server/og-image/satori/renderer'
import { createTimings } from '../../src/runtime/server/util/timings'

const { render } = vi.hoisted(() => ({ render: vi.fn() }))
vi.mock('#og-image-virtual/tw4-theme.mjs', () => ({ tw4FontVars: {} }))
vi.mock('#og-image/compatibility', () => ({ default: {} }))
vi.mock('#og-image/bindings/async-context', () => ({
  get default() { return Reflect.get(globalThis, 'AsyncLocalStorage') },
}))
vi.mock('../../src/runtime/server/utils', () => ({ useOgImageRuntimeConfig: () => ({}) }))
vi.mock('../../src/runtime/server/og-image/satori/instances', () => ({
  getSatori: async () => render,
  getResvg: async () => class {
    render() { return { asPng: () => Buffer.from('png') } }
  },
}))
vi.mock('../../src/runtime/server/og-image/satori/vnodes', () => ({ createVNodes: async () => ({}) }))
vi.mock('../../src/runtime/server/og-image/fonts', () => ({
  loadFontsForRenderer: async () => [],
  getDefaultFontFamily: () => ({}),
  extractCodepoints: () => [],
  buildSubsetFamilyChain: () => new Map(),
  renameSubsetFonts: () => [],
  loadAllFontsDebug: () => ({}),
}))

function event() {
  return {
    extension: 'png',
    options: { width: 1200, height: 630 },
    runtimeConfig: {},
    timings: createTimings(),
    _nitro: { hooks: { callHook: async () => {} } },
  } as unknown as OgImageRenderEventContext
}

describe('satori warning capture', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    render.mockReset()
  })

  it('leaves the console alone during concurrent PNG renders', async () => {
    const warn = console.warn
    render.mockImplementation(async () => {
      expect(console.warn).toBe(warn)
      return '<svg/>'
    })
    await Promise.all([renderer.createImage(event()), renderer.createImage(event())])
    expect(console.warn).toBe(warn)
  })

  it('leaves unrelated warnings out of debug results without async context', async () => {
    vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const started = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<string>()
    render.mockImplementationOnce(() => {
      started.resolve()
      return finish.promise
    })
    const pending = renderer.debug(event())
    await started.promise
    console.warn('WARN another request')
    finish.resolve('<svg/>')
    expect((await pending).warnings).toEqual([])
    expect(warn).toHaveBeenCalledWith('WARN another request')
  })

  it('captures debug warnings with a global async context on edge runtimes', async () => {
    vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined)
    vi.stubGlobal('AsyncLocalStorage', AsyncLocalStorage)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    render.mockImplementationOnce(async () => {
      await Promise.resolve()
      console.warn('WARN edge')
      return '<svg/>'
    })
    expect((await renderer.debug(event())).warnings).toEqual(['edge'])
  })

  it('keeps overlapping debug warnings separate and restores the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const name of ['first', 'second']) {
      render.mockImplementationOnce(async () => {
        await Promise.resolve()
        console.warn(`WARN ${name}`)
        return '<svg/>'
      })
    }
    const results = await Promise.all([renderer.debug(event()), renderer.debug(event())])
    expect(results.map(result => result.warnings)).toEqual([['first'], ['second']])
    expect(console.warn).toBe(warn)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it.each(['replace', 'forward', 'restore'])('captures warnings when overlapping requests change the logger (%s)', async (mode) => {
    const original = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    render.mockImplementationOnce(async () => {
      started.resolve()
      await resume.promise
      console.warn('WARN first')
      return '<svg/>'
    })
    const first = renderer.debug(event())
    await started.promise
    const previous = console.warn
    const logger = vi.fn((...args: unknown[]) => {
      if (mode === 'forward')
        previous(...args)
    })
    console.warn = logger
    render.mockImplementationOnce(async () => {
      console.warn('WARN second')
      return '<svg/>'
    })
    const second = await renderer.debug(event())
    if (mode === 'restore')
      console.warn = previous
    resume.resolve()
    expect((await first).warnings).toEqual(['first'])
    expect(second.warnings).toEqual(['second'])
    expect(console.warn).toBe(mode === 'restore' ? original : logger)
    expect(logger).toHaveBeenCalledTimes(mode === 'restore' ? 1 : 2)
  })

  it('preserves a logger installed during capture across later debug requests', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render.mockImplementationOnce(async () => {
      const previous = console.warn
      console.warn = (...args) => previous(...args)
      console.warn('WARN during')
      return '<svg/>'
    })
    const first = await renderer.debug(event())
    expect(first.warnings).toEqual(['during'])
    const installed = console.warn
    render.mockImplementationOnce(async () => {
      console.warn('WARN later')
      return '<svg/>'
    })
    const result = await renderer.debug(event())
    expect(result.warnings).toEqual(['later'])
    expect(console.warn).toBe(installed)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('detaches a capture hook restored after the last debug render', async () => {
    const original = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let previous: typeof console.warn = original
    render.mockImplementationOnce(async () => {
      previous = console.warn
      console.warn = (...args) => previous(...args)
      return '<svg/>'
    })
    await renderer.debug(event())
    const installed = console.warn
    console.warn('forwarded')
    expect(console.warn).toBe(installed)
    console.warn = previous
    console.warn('restored')
    expect(original.mock.calls).toEqual([['forwarded'], ['restored']])
    expect(console.warn).toBe(original)
  })

  it('restores the console when the renderer throws synchronously', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render.mockImplementationOnce(() => {
      throw new Error('invalid style')
    })
    await expect(renderer.debug(event())).rejects.toThrow('invalid style')
    expect(console.warn).toBe(warn)
  })
})
