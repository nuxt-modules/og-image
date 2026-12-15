import type { OgImageRenderEventContext } from '../../src/runtime/types'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Renderer } from '@takumi-rs/core'
import { expect, it, vi } from 'vitest'
import worker from '../../src/runtime/server/og-image/bindings/takumi/node-dev'
import renderer from '../../src/runtime/server/og-image/takumi/renderer'
import { createTimings } from '../../src/runtime/server/util/timings'

const { getTakumi, selectLazyFonts } = vi.hoisted(() => ({ getTakumi: vi.fn(), selectLazyFonts: vi.fn() }))
vi.mock('../../src/runtime/server/og-image/takumi/instances', () => ({ getTakumi }))
vi.mock('../../src/runtime/server/og-image/fonts', () => ({ selectLazyFonts, getDefaultFontFamily: () => ({}) }))
vi.mock('../../src/runtime/server/og-image/takumi/nodes', () => ({
  createTakumiNodes: async () => ({
    type: 'container',
    style: { display: 'flex', fontSize: 32, fontFamily: 'Inter' },
    children: [{ type: 'text', text: 'Hello Nuxt' }],
  }),
}))
vi.mock('../../src/runtime/server/util/fetchLocalAsset', () => ({}))
vi.mock('../../src/runtime/server/util/ssrf', () => ({}))

function missing(family: string, ms: number) {
  return {
    family,
    src: `${family}.ttf`,
    data: async () => {
      await delay(ms)
      throw new Error(`Missing ${family}`)
    },
  }
}

it.each([
  ['direct', Renderer],
  ['worker', worker.Renderer],
] as const)('keeps the valid font when two reads fail at different times (%s)', async (_, Binding) => {
  getTakumi.mockResolvedValue(Binding)
  const event = {
    extension: 'png',
    options: { width: 200, height: 100 },
    runtimeConfig: {},
    timings: createTimings(),
    _nitro: { hooks: { callHook: async () => {} } },
  } as unknown as OgImageRenderEventContext
  const bytes = await readFile(resolve(import.meta.dirname, '../../src/runtime/public/_og-fonts/inter-400-latin.ttf'))
  // A cached Inter can hide a retry that discarded every font. Load it after both failures.
  const inter = { family: 'Inter', data: () => delay(100, bytes) }
  selectLazyFonts.mockReturnValueOnce([missing('first', 0), missing('second', 30), inter])
  const actual = await renderer.createImage(event)
  selectLazyFonts.mockReturnValueOnce([inter])
  const expected = await renderer.createImage(event)
  expect(actual).toEqual(expected)
})
