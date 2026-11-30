import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateBuildCacheKey } from '../../src/runtime/server/og-image/cache/buildCache'

const config = vi.hoisted(() => ({ colorPreference: 'light' as 'light' | 'dark' }))
vi.mock('#og-image-virtual/component-names.mjs', () => ({ componentNames: [] }))
vi.mock('../../src/runtime/server/utils', () => ({
  useOgImageRuntimeConfig: () => ({ version: '7.0.0', colorPreference: config.colorPreference }),
}))

const options = { component: 'PageScreenshot', width: 1200 }

beforeEach(() => {
  config.colorPreference = 'light'
})

describe('build cache key color scheme', () => {
  it('changes for browser screenshots when the global colorPreference changes', () => {
    const light = generateBuildCacheKey(options, 'png', 'browser')
    config.colorPreference = 'dark'
    expect(generateBuildCacheKey(options, 'png', 'browser')).not.toBe(light)
  })

  it('stays the same for other renderers', () => {
    const light = generateBuildCacheKey(options, 'png', 'satori')
    config.colorPreference = 'dark'
    expect(generateBuildCacheKey(options, 'png', 'satori')).toBe(light)
    expect(generateBuildCacheKey(options, 'png')).toBe(light)
  })
})
