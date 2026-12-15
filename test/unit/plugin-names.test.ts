import { describe, expect, it, vi } from 'vitest'

// Mirrors Nuxt's `defineNuxtPlugin` (nuxt/dist/app/nuxt.js), which needs `#build` aliases and cannot load here.
// Nuxt reads the trace name from `_name`. Only the object form sets it; the function form passes through unnamed.
vi.mock('#app', () => ({
  defineNuxtPlugin: (plugin: any) => {
    if (typeof plugin === 'function')
      return plugin
    const { name, ...rest } = plugin
    return Object.assign(plugin.setup || (() => {}), rest, { __nuxt_plugin: true, _name: plugin._name || name })
  },
  useRequestEvent: () => undefined,
}))

vi.mock('#site-config/app', () => ({ withSiteUrl: (path: string) => path }))

vi.mock('../../src/runtime/app/utils', () => ({ createOgImageMeta: vi.fn(), getOgImagePath: vi.fn() }))

describe('og-image Nuxt plugin names', () => {
  it.each([
    ['nuxt-og-image:canonical-urls', () => import('../../src/runtime/app/plugins/og-image-canonical-urls.server')],
    ['nuxt-og-image:route-rule', () => import('../../src/runtime/app/plugins/route-rule-og-image.server')],
    ['nuxt-og-image:zero-runtime-canonical-urls', () => import('../../src/runtime/app/plugins/__zero-runtime/og-image-canonical-urls.server')],
    ['nuxt-og-image:zero-runtime-route-rule', () => import('../../src/runtime/app/plugins/__zero-runtime/route-rule-og-image.server')],
  ])('names the plugin %s', async (name, load) => {
    const plugin = (await load()).default as any
    expect(plugin._name).toBe(name)
    expect(plugin).toBeTypeOf('function')
  })
})
