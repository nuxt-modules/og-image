import type { Resolver } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import type { NitroConfig } from 'nitropack/config'
import type { PresetName } from 'nitropack/presets'
import type { CompatibilityFlags, RendererType, RuntimeCompatibilityPayload, RuntimeCompatibilitySchema } from './runtime/types'
import { readFile } from 'node:fs/promises'
import { addTemplate, getNuxtVersion, useNuxt } from '@nuxt/kit'
import { defu } from 'defu'
import { resolveModulePath } from 'exsolve'
import { join } from 'pathe'
import { prepareHarfBuzzCallbacks } from './build/harfbuzz.ts'
import { readPackageManifest } from './build/package-manifest.ts'
import { resolveNitroPreset } from './kit.ts'
import { logger } from './runtime/logger.ts'
import { isSupportedSatoriVersion, MIN_SATORI_VERSION, RE_LEGACY_SUFFIX } from './util.ts'

export const NodeRuntime: RuntimeCompatibilitySchema = {
  // node-server runtime
  browser: 'on-demand', // this gets changed build start
  resvg: 'node',
  satori: 'node',
  takumi: 'node',
  sharp: 'node', // will be disabled if they're missing the dependency
  emoji: 'local', // can bundle icons, no size constraints
}

const NodeDevRuntime: RuntimeCompatibilitySchema = {
  ...NodeRuntime,
  resvg: 'node-dev', // use worker to prevent crashes from killing process
  takumi: 'node-dev', // use worker to prevent crashes from killing process
}

const NodePrerenderRuntime: RuntimeCompatibilitySchema = {
  ...NodeRuntime,
  resvg: 'node-dev', // use worker to prevent crashes from killing prerender process
  takumi: 'node-dev', // use worker to prevent crashes from killing prerender process
}

const cloudflare: RuntimeCompatibilitySchema = {
  browser: 'cloudflare',
  resvg: 'wasm',
  satori: 'wasm',
  takumi: 'wasm',
  sharp: false,
  emoji: 'fetch', // edge size limits - use API instead of bundling 24MB icons
  fetch: 'web', // no DNS API
  wasm: {
    esmImport: true,
    // Do NOT set lazy here — Nitro's cloudflare preset uses lazy: false because
    // CF Workers require WASM modules to be imported eagerly via top-level await
  },
}
const awsLambda: RuntimeCompatibilitySchema = {
  browser: false,
  resvg: 'node',
  satori: 'node',
  takumi: 'node',
  sharp: false, // 0.33.x has issues
  emoji: 'local', // serverless has larger size limits
}

export const WebContainer: RuntimeCompatibilitySchema = {
  browser: false,
  resvg: 'wasm-fs',
  satori: 'wasm-fs',
  takumi: 'wasm',
  sharp: false,
  emoji: 'fetch', // webcontainer has size constraints
  fetch: 'web',
}

export const RuntimeCompatibility: Partial<Record<PresetName | 'stackblitz' | 'codesandbox', RuntimeCompatibilitySchema>> = {
  'nitro-dev': NodeDevRuntime,
  'nitro-prerender': NodePrerenderRuntime,
  'node-server': NodeRuntime,
  'node-cluster': NodeRuntime,
  'node-listener': NodeRuntime,
  'bun': NodeRuntime,
  'deno-server': NodeRuntime,
  'deno-deploy': NodeRuntime,
  // node-server extending presets
  'alwaysdata': NodeRuntime,
  'cleavr': NodeRuntime,
  'digital-ocean': NodeRuntime,
  'edgio': NodeRuntime,
  'flight-control': NodeRuntime,
  'heroku': NodeRuntime,
  'iis-handler': NodeRuntime,
  'iis-node': NodeRuntime,
  'koyeb': NodeRuntime,
  'platform-sh': NodeRuntime,
  'render-com': NodeRuntime,
  'zeabur': NodeRuntime,
  'zerops': NodeRuntime,
  'stackblitz': WebContainer,
  'codesandbox': WebContainer,
  'aws-amplify': awsLambda,
  'aws-lambda': awsLambda,
  'azure': awsLambda,
  'azure-functions': awsLambda,
  'azure-swa': awsLambda,
  'netlify': awsLambda,
  'netlify-edge': {
    browser: false,
    resvg: 'wasm',
    satori: 'node',
    takumi: 'wasm',
    sharp: false,
    emoji: 'fetch', // edge size limits
    fetch: 'web',
    wasm: {
      rollup: {
        targetEnv: 'auto-inline',
        sync: ['@resvg/resvg-wasm/index_bg.wasm'],
      },
    },
  },
  'firebase': awsLambda,
  'firebase-app-hosting': awsLambda,
  'genezio': awsLambda,
  'stormkit': awsLambda,
  'vercel': awsLambda,
  'vercel-edge': {
    browser: false,
    resvg: 'wasm',
    satori: 'wasm',
    takumi: 'wasm',
    sharp: false,
    emoji: 'fetch', // edge size limits - bundling 24MB icons not viable
    fetch: 'web',
    wasm: {
      // lowers workers kb size
      esmImport: true,
      lazy: true,
    },
  },
  'cloudflare-pages': cloudflare,
  'cloudflare-pages-static': cloudflare,
  'cloudflare': cloudflare,
  'cloudflare-module': cloudflare,
  'cloudflare-durable': cloudflare,
} as const

export function resolveOgImagePreset(nitroConfig?: NitroConfig): string {
  const nuxt = useNuxt()
  if (nuxt.options.dev)
    return 'nitro-dev'
  if (nuxt.options.nitro.static)
    return 'nitro-prerender'
  return resolveNitroPreset(nitroConfig)
}

export function getPresetNitroPresetCompatibility(target: string) {
  // Strip -legacy suffix as it doesn't affect compatibility
  const normalizedTarget = target.replace(RE_LEGACY_SUFFIX, '')
  let compatibility: RuntimeCompatibilitySchema = RuntimeCompatibility[normalizedTarget as keyof typeof RuntimeCompatibility]!
  if (!compatibility) {
    logger.warn(`Unknown Nitro preset "${target}" — falling back to node-server compatibility. Set ogImage.compatibility.runtime to override.`)
    compatibility = NodeRuntime
  }
  return compatibility
}

function asyncContextBinding(preset: string) {
  if (preset === 'vercel-edge')
    return 'import { AsyncLocalStorage } from "node:async_hooks"; export default () => AsyncLocalStorage'
  if (!preset.startsWith('cloudflare'))
    return 'export default () => globalThis.AsyncLocalStorage'

  // Only workerd knows the deployed flags. Keep the optional import out of the
  // bundle so a Worker without nodejs_als can start and still render images.
  return `
    let pending
    export default function getAsyncLocalStorage(id = 'node:async_hooks') {
      return pending ??= import(id).then(m => m.AsyncLocalStorage, error => {
        if (!error.message?.includes('No such module "' + id + '"') && error.message !== 'Module not found: ' + id)
          throw error
        return globalThis.AsyncLocalStorage
      })
    }
  `
}

export async function applyNitroPresetCompatibility(nitroConfig: NitroConfig, options: { compatibility?: CompatibilityFlags, resolve: Resolver, overrides?: RuntimeCompatibilitySchema, detectedRenderers: Set<RendererType> }): Promise<RuntimeCompatibilityPayload> {
  const target = resolveOgImagePreset(nitroConfig)
  const compatibility: RuntimeCompatibilitySchema = getPresetNitroPresetCompatibility(target)

  const { resolve, detectedRenderers } = options

  // Enable renderers based on detected component suffixes
  const satoriEnabled = detectedRenderers.has('satori')
  const browserEnabled = detectedRenderers.has('browser')
  const takumiEnabled = detectedRenderers.has('takumi')

  // Warn if detected renderer not supported on this preset
  for (const renderer of detectedRenderers) {
    if (!compatibility[renderer]) {
      logger.warn(`Renderer "${renderer}" detected but not supported on "${target}" preset. OG images using .${renderer}.vue components may fail.`)
    }
  }

  // renderers
  const emptyMock = await resolve.resolvePath('./runtime/mock/empty')
  nitroConfig.alias!['#og-image/renderers/satori'] = satoriEnabled ? await resolve.resolvePath('./runtime/server/og-image/satori/renderer') : emptyMock
  nitroConfig.alias!['#og-image/renderers/browser'] = browserEnabled ? await resolve.resolvePath('./runtime/server/og-image/browser/renderer') : emptyMock
  nitroConfig.alias!['#og-image/renderers/takumi'] = takumiEnabled ? await resolve.resolvePath('./runtime/server/og-image/takumi/renderer') : emptyMock

  const resolvedCompatibility: RuntimeCompatibilityPayload = {}
  async function applyBinding(key: keyof Omit<RuntimeCompatibilitySchema, 'wasm'>) {
    let binding = options.compatibility?.[key]
    if (typeof binding === 'undefined')
      binding = compatibility[key]
    // Mock renderer bindings when the renderer isn't detected — avoids bundling
    // large WASM files (e.g. takumi 3.4MB) for renderers that aren't used
    const isRendererBinding = key === 'browser' || key === 'satori' || key === 'takumi'
    if (isRendererBinding && !detectedRenderers.has(key as RendererType)) {
      binding = false
    }
    // @ts-expect-error untyped
    resolvedCompatibility[key] = binding
    // When binding is falsy, also mock the renderer — the renderer imports from
    // the binding at module level, so a mocked binding with missing named exports
    // causes Rollup errors (e.g. "createBrowser" is not exported by empty mock)
    if (!binding && isRendererBinding) {
      nitroConfig.alias![`#og-image/renderers/${key}`] = emptyMock
    }
    return {
      [`#og-image/bindings/${key}`]: !binding ? emptyMock : await resolve.resolvePath(`./runtime/server/og-image/bindings/${key}/${binding}`),
    }
  }
  nitroConfig.alias = defu(
    await applyBinding('browser'),
    await applyBinding('satori'),
    await applyBinding('takumi'),
    await applyBinding('resvg'),
    await applyBinding('sharp'),
    nitroConfig.alias || {},
  )
  if (resolvedCompatibility.satori) {
    nitroConfig.virtual!['#og-image/bindings/async-context'] = asyncContextBinding(target.replace(RE_LEGACY_SUFFIX, ''))
    // Resolve optional Satori assets only when its binding is enabled.
    const satoriPkgDir = await resolve.resolvePath('satori/package.json').then(p => p.replace('/package.json', ''))
    nitroConfig.alias['#og-image/layout-wasm'] = `${satoriPkgDir}/layout.wasm?module`
    const satoriPackage = await readPackageManifest(`${satoriPkgDir}/package.json`)
    if (!isSupportedSatoriVersion(satoriPackage.version))
      throw new Error(`[Nuxt OG Image] Satori ${satoriPackage.version} is not supported. Satori ${MIN_SATORI_VERSION} or later is required. Run: npm install satori@latest`)
    // Satori 0.65 shapes text inside layout.wasm and no longer depends on harfbuzzjs.
    const needsHarfBuzz = !!satoriPackage.dependencies?.harfbuzzjs
    const harfbuzzWasmPath = needsHarfBuzz
      ? resolveModulePath('harfbuzzjs/hb.wasm', { from: `${satoriPkgDir}/package.json`, try: true })
      : undefined
    if (needsHarfBuzz && !harfbuzzWasmPath)
      throw new Error(`[Nuxt OG Image] Satori ${satoriPackage.version} depends on harfbuzzjs, but harfbuzzjs/hb.wasm could not be resolved from ${satoriPkgDir}. Run: npm install`)
    if (harfbuzzWasmPath) {
      // Replace bundled HarfBuzz with the loader for this runtime.
      if (resolvedCompatibility.satori === 'wasm' || target.replace(RE_LEGACY_SUFFIX, '') === 'netlify-edge') {
        const harfbuzzDir = harfbuzzWasmPath.slice(0, -'hb.wasm'.length)
        nitroConfig.virtual!['#og-image/harfbuzz-callbacks'] = resolvedCompatibility.satori === 'wasm'
          ? await prepareHarfBuzzCallbacks(`${harfbuzzDir}hbjs.js`, join(useNuxt().options.buildDir, 'cache/og-image/harfbuzz'))
          : 'export default undefined'
        Object.assign(nitroConfig.alias, {
          'harfbuzzjs': await resolve.resolvePath('./runtime/server/og-image/bindings/satori/harfbuzz'),
          '#og-image/harfbuzz-factory': `${harfbuzzDir}hb.js`,
          '#og-image/harfbuzz-adapter': `${harfbuzzDir}hbjs.js`,
        })
        if (resolvedCompatibility.satori === 'wasm') {
          nitroConfig.alias['#og-image/harfbuzz-wasm'] = `${harfbuzzWasmPath}?module`
        }
        else {
          // Netlify permits runtime compilation. Decode and instantiate only on first use.
          const base64 = (await readFile(harfbuzzWasmPath)).toString('base64')
          nitroConfig.virtual!['#og-image/harfbuzz-wasm'] = `export default imports => WebAssembly.instantiate(Uint8Array.from(atob(${JSON.stringify(base64)}), c => c.charCodeAt(0)), imports)`
        }
      }
      else if (Number.parseInt(getNuxtVersion(useNuxt()), 10) >= 5) {
        // Nitro 3 bundles JS by default. Preserve HarfBuzz's CJS loader and sibling WASM file.
        const config = nitroConfig as NitroConfig & { traceDeps?: (string | RegExp)[] }
        config.traceDeps = [...new Set([...config.traceDeps || [], 'harfbuzzjs*'])]
      }
      else {
        nitroConfig.externals = nitroConfig.externals || {}
        nitroConfig.externals.traceInclude = [...new Set([
          ...nitroConfig.externals.traceInclude || [],
          harfbuzzWasmPath,
        ])]
      }
    }
  }
  // if we're using any wasm modules we need to enable the wasm runtime
  // Check resolvedCompatibility (includes user overrides), not just the preset defaults
  if (Object.values(resolvedCompatibility).includes('wasm')) {
    nitroConfig.experimental = nitroConfig.experimental || {}
    nitroConfig.experimental.wasm = true
  }
  nitroConfig.rollupConfig = nitroConfig.rollupConfig || {}
  // og-image's wasm config takes priority, Nitro's fills gaps.
  // This works because we deliberately omit `lazy` from presets like cloudflare
  // so Nitro's `lazy: false` (required for CF Workers) fills in automatically.
  nitroConfig.wasm = defu(compatibility.wasm, nitroConfig.wasm)

  nitroConfig.virtual!['#og-image/compatibility'] = () => `export default ${JSON.stringify(resolvedCompatibility)}`
  addTemplate({
    filename: 'nuxt-og-image/compatibility.mjs',
    getContents() {
      return `export default ${JSON.stringify(resolvedCompatibility)}`
    },
    options: { mode: 'server' },
  })
  return resolvedCompatibility
}

export async function ensureDependencies(dep: string[], nuxt: Nuxt = useNuxt()) {
  const { ensureDependencyInstalled } = await import('nypm')
  return Promise.all(dep.map((d) => {
    return ensureDependencyInstalled(d, {
      cwd: nuxt.options.rootDir,
      dev: true,
    })
  }))
}
