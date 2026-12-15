import type { ModuleOptions as FontsOptions } from '@nuxt/fonts'
import type { NuxtConfig } from '@nuxt/schema'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { loadNuxt } from 'nuxt'
import { join } from 'pathe'
import { ModuleKind, transpileModule } from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import OgImage from '../../src/module'

const modulesDir = fileURLToPath(new URL('../../node_modules', import.meta.url))

function evaluateVirtualModule(source: string) {
  const exports: Record<string, any> = {}
  const { outputText } = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS } })
  runInNewContext(outputText, { exports })
  return exports
}

describe('nuxt fonts detection', () => {
  it.each([
    { order: 'before', compatible: true },
    { order: 'after', compatible: true },
    { order: 'direct', compatible: true },
    { order: 'absent', compatible: false },
    { order: 'before', compatible: false },
    { order: 'after', compatible: false },
  ] as const)('detects fonts ($order, compatible: $compatible)', async ({ order, compatible }) => {
    const rootDir = await mkdtemp(join(tmpdir(), 'og-image-fonts-detection-'))
    await writeFile(join(rootDir, 'package.json'), JSON.stringify({
      name: 'fonts-detection-fixture',
      dependencies: order === 'absent' ? {} : order === 'direct' ? { '@nuxt/fonts': '*' } : { '@nuxt/ui': '*' },
    }))
    const modules: NuxtConfig['modules'] = order === 'before' ? ['@nuxt/ui', OgImage] : order === 'after' ? [OgImage, '@nuxt/ui'] : order === 'direct' ? [OgImage, '@nuxt/fonts'] : [OgImage]
    if (compatible) {
      modules.push(async (_options, nuxt) => {
        await nuxt.callHook('fonts:resolved', {
          type: 'manual',
          fontFamily: 'Setup Font',
          fonts: [{ src: [{ url: '/_fonts/setup.ttf' }], weight: '400', style: 'normal' }],
          files: [],
        })
      })
    }
    const fonts: Partial<FontsOptions> = { providers: { google: false, bunny: false, fontshare: false, fontsource: false, adobe: false } }
    const nuxt = await loadNuxt({
      cwd: rootDir,
      ready: false,
      overrides: {
        modulesDir: [modulesDir],
        modules,
        // Exercise Nuxt UI's installation path with either major of Nuxt Fonts.
        alias: order === 'absent'
          ? {}
          : { '@nuxt/fonts': fileURLToPath(import.meta.resolve(compatible ? '@nuxt/fonts' : '@nuxt/fonts-legacy')) },
        dev: false,
        devtools: { enabled: false },
        telemetry: false,
        site: { url: 'https://example.com' },
        ogImage: { componentDirs: [] },
        ...{ fonts },
      },
    })
    try {
      await nuxt.ready()
      const virtual = nuxt.options.nitro.virtual!
      const requirements = evaluateVirtualModule(await (virtual['#og-image/font-requirements'] as () => Promise<string>)())
      expect(requirements.hasNuxtFonts).toBe(compatible)

      if (compatible) {
        const url = '/_fonts/from-ui.ttf'
        const readFont = vi.fn(async () => Buffer.from('font bytes'))
        await nuxt.callHook('fonts:resolved', {
          type: 'manual',
          fontFamily: 'UI Font',
          fonts: [{ src: [{ url }], weight: '400', style: 'normal' }],
          files: [{ url, readFont }],
        })
        const available = evaluateVirtualModule(await (virtual['#og-image/fonts-available'] as () => Promise<string>)())
        expect(available.default).toEqual(expect.arrayContaining([
          expect.objectContaining({ family: 'Setup Font' }),
          expect.objectContaining({ family: 'UI Font', src: url }),
        ]))
        await (virtual['#og-image-virtual/build-dir.mjs'] as () => Promise<string>)()
        expect(readFont).toHaveBeenCalledOnce()
      }
      else {
        const fonts = evaluateVirtualModule(await (virtual['#og-image/fonts'] as () => Promise<string>)())
        expect(fonts.default).toEqual(expect.arrayContaining([expect.objectContaining({ family: 'Inter' })]))
      }
    }
    finally {
      await nuxt.close()
      await rm(rootDir, { recursive: true, force: true })
    }
  }, 60_000)
})
