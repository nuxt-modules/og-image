import type { Nuxt } from '@nuxt/schema'
import type { ResvgRenderOptions } from '@resvg/resvg-js'
import type { SatoriOptions } from 'satori'
import type { SharpOptions } from 'sharp'
import type { CssProvider } from './build/css/css-provider'
import type { ResolvedFontFace } from './build/css/font-face'
import type { NuxtFontsAssetContext } from './build/fontless'
import type { FontProcessingState } from './build/fonts'
import type {
  BrowserConfig,
  CompatibilityFlagEnvOverrides,
  CompatibilityFlags,
  OgImageComponent,
  OgImageOptions,
  OgImageRuntimeConfig,
  RendererType,
  RuntimeCompatibilitySchema,
} from './runtime/types'
import * as fs from 'node:fs'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { addComponentsDir, addImports, addPlugin, addServerHandler, addServerImports, addServerPlugin, addTemplate, addVitePlugin, createResolver, defineNuxtModule, getLayerDirectories, getNitroVersion, getNuxtModuleVersion, hasNuxtModule, hasNuxtModuleCompatibility, updateTemplates } from '@nuxt/kit'
import { defu } from 'defu'
import { fnv1a64Base36 } from 'fnv1a-64'
import { findPackageJSON, setupNitroRuntimeCompatibility, setupRuntimeAliases } from 'nuxtseo-shared/kit'
import { dirname, isAbsolute, join } from 'pathe'
import { setupBuildHandler } from './build/build.ts'
import { extractCustomFontFamilies } from './build/css/css-utils.ts'
import { setupDevHandler } from './build/dev.ts'
import { setupDevToolsUI } from './build/devtools.ts'
import { bundleResolvedFontAssets } from './build/font-assets.ts'
import { fontFamiliesFromCssEntries, warnWhenFontsUnreported } from './build/font-compat.ts'
import { prepareWoff2Fonts, resolveOgImageFonts } from './build/fontless.ts'
import {
  buildFontFamilyCanonicalMap,
  cacheResolvedFontFiles,
  copyStaticFontsToOutput,
  getResolvedFontStateKey,
  getResolvedNuxtFonts,
  getStaticFontCacheDir,
  resolveFontFamilies,
} from './build/fonts.ts'
import { setupGenerateHandler } from './build/generate.ts'
import { resolveOptionalModulePath } from './build/optional-module.ts'
import { readPackageManifest } from './build/package-manifest.ts'
import { isStaticOgImagePrerenderIgnored, setupPrerenderHandler } from './build/prerender.ts'
import { extractPropNamesFromVue, loadSfcCompiler } from './build/props.ts'
import { configureRuntimeCacheStorage, resolveRuntimeCacheDriver } from './build/runtime-cache.ts'
import { collectRouteRuleReferences, OgImageUsageCheckPlugin } from './build/usage-check.ts'
import { AssetTransformPlugin } from './build/vite-asset-transform.ts'
import { ComponentImportRewritePlugin } from './build/vite-component-import-rewrite.ts'
import { isOgImageComponentPath, isSamePath, resolveWatchedPath } from './build/watch-paths.ts'
import { ensureDependencies, getPresetNitroPresetCompatibility, resolveOgImagePreset } from './compatibility.ts'
import { getNuxtModuleOptions, isNuxtGenerate } from './kit.ts'
import { addComponentWarning, addConfigWarning, emitWarnings, hasWarnings, REMOVED_CONFIG } from './migrations/warnings.ts'
import { onInstall, onUpgrade } from './onboarding.ts'
import { logger } from './runtime/logger.ts'
import { OG_IMAGE_FONT_ASSETS } from './runtime/shared/font-assets.ts'
import { hasPublishMount, parsePublishConfig } from './runtime/shared/publish.ts'
import { registerTypeTemplates } from './templates.ts'
import { checkLocalChrome, getAppComponents, getComponentHashes, getRegisteredBaseNames, getRendererFromFilename, getServerComponents, hasResolvableDependency, isUndefinedOrTruthy, RE_LEGACY_SUFFIX } from './util.ts'
import { canPromptInteractively, ensureProviderDependencies, getInstalledProviders, getMissingDependencies, getMissingDependencyInstallSpecs, getMissingRendererMessage, getRecommendedBinding, NO_RENDERER_MESSAGE, resolveAutoDetectedProvider, resolveMissingRendererAction } from './utils/dependencies.ts'

export type {
  OgImageComponent,
  OgImageOptions,
  OgImageRuntimeConfig,
  RuntimeCompatibilitySchema,
} from './runtime/types'
export type { OgImageRenderEventContext, VNode } from './runtime/types'

const RE_INLINE_CONFIG = /const\s+inlineConfig\s*=\s*(\{[\s\S]*?\n\})/
const RE_PASCAL_TO_KEBAB = /([a-z])([A-Z])/g
const RE_TILDE_PREFIX = /^~\//

const IS_MODULE_DEVELOPMENT = import.meta.filename.endsWith('.ts')

export interface ModuleOptions {
  /**
   * Whether the og:image images should be generated.
   *
   * @default true
   */
  enabled: boolean
  /**
   * Default data used within the payload to generate the OG Image.
   *
   * You can use this to change the default template, image sizing and more.
   *
   * @default { width: 1200, height: 600, extension: 'png', emojis: 'noto', cacheMaxAgeSeconds: 60 * 60 * 24 * 3 }
   */
  defaults: Omit<OgImageOptions, 'component' | 'renderer' | 'props' | 'url' | 'html' | 'key' | 'cacheKey' | '_query' | '_hash' | 'socialPreview'>
  /**
   * Options to pass to satori.
   *
   * @see https://github.com/vercel/satori/blob/main/src/satori.ts#L18
   */
  satoriOptions?: Partial<SatoriOptions>
  /**
   * Options to pass to resvg.
   *
   * @see https://github.com/yisibl/resvg-js/blob/main/wasm/index.d.ts#L39
   */
  resvgOptions?: Partial<ResvgRenderOptions>
  /**
   * Options to pass to sharp.
   *
   * @see https://sharp.pixelplumbing.com/api-constructor
   */
  sharpOptions?: true | Partial<SharpOptions>
  /**
   * Enables debug logs and a debug endpoint.
   *
   * @false false
   */
  debug: boolean
  /**
   * Configure the runtime cache storage for generated OG images.
   * - `true` - Use configured Nitro cache storage, or a 64 MiB bounded memory cache (default)
   * - `false` - Disable caching
   * - `string` - Use a custom storage mount key (e.g., `'redis'`). You must mount the storage yourself via a Nitro plugin.
   * - `object` - Provide a driver config that the module will mount for you (build-time only)
   *
   * @default true
   * @see https://nitro.unjs.io/guide/storage#mountpoints
   * @example runtimeCacheStorage: 'redis' // Use your own mounted 'redis' storage
   * @example runtimeCacheStorage: { driver: 'redis', host: 'localhost', port: 6379 }
   */
  runtimeCacheStorage: boolean | string | (Record<string, any> & {
    driver: string
  })
  /**
   * Custom version string for cache key namespacing.
   *
   * By default, the module version is used which invalidates cache on upgrades.
   * Set a static value like `'v1'` to persist cache across module updates.
   * Set to `false` to disable versioning entirely.
   *
   * @default module version
   * @example cacheVersion: 'v1'
   * @example cacheVersion: false
   */
  cacheVersion?: string | false
  /**
   * Extra component directories that should be used to resolve components.
   *
   * @default ['OgImage', 'OgImageCommunity', 'og-image', 'OgImageTemplate']
   */
  componentDirs: string[]
  /**
   * Manually modify the compatibility.
   */
  compatibility?: CompatibilityFlagEnvOverrides
  /**
   * Only allow the prerendering and dev runtimes to generate images.
   */
  zeroRuntime?: boolean
  /**
   * Include local fonts resolved at build time in the server output for Satori and Takumi.
   * @default false
   */
  bundleFonts?: boolean
  /**
   * Enable persistent build cache for CI environments.
   * Caches rendered images to disk so they persist between CI runs.
   *
   * @default false
   * @example true
   * @example { base: '.cache/og-image' }
   */
  buildCache?: boolean | { base?: string }
  /**
   * Publish rendered images to a mounted Nitro storage driver.
   * Image objects have no TTL. cacheMaxAgeSeconds limits manifest reuse.
   */
  publish?: { storage: string, baseURL: string }
  /**
   * Warn about OG Image components missing renderer suffix in dev mode.
   * Set to false to suppress warnings for legacy/test components.
   *
   * @default true
   */
  warnMissingSuffix?: boolean
  /**
   * @deprecated Runtime always uses Iconify API now. Build-time uses local icons if available.
   * Use `defaults.emojis: false` to disable emoji support entirely.
   */
  emojiStrategy?: 'auto' | 'local' | 'fetch'
  /**
   * Default cache duration in seconds for generated OG images.
   *
   * Controls the internal storage TTL, HTTP Cache-Control headers, and the
   * auto-configured SWR route rule. Can be overridden per-image via
   * `defineOgImage`'s `cacheMaxAgeSeconds` option.
   *
   * @default 60 * 60 * 24 * 3 (3 days)
   */
  cacheMaxAgeSeconds?: number
  /**
   * Include Twitter card meta tags (`twitter:card`, `twitter:image`, etc)
   * alongside the Open Graph image tags.
   *
   * Set to `false` to only emit `og:image` tags. When unset, the module respects
   * `seo.automaticTwitterTags` (nuxt-seo-kit) before defaulting to `true`.
   *
   * @default true
   */
  includeTwitter?: boolean
  /**
   * Font subsets to download when resolving missing font families via fontless.
   *
   * Fonts from @nuxt/fonts are always included with all their subsets (devanagari,
   * cyrillic, etc.). This option only controls which subsets fontless downloads when
   * supplementing missing families for the Satori renderer.
   *
   * @default ['latin']
   * @example ['latin', 'latin-ext', 'devanagari']
   */
  fontSubsets?: string[]
  /**
   * Browser renderer configuration.
   *
   * Set to true to enable defineOgImageScreenshot(), or configure a browser provider.
   * For Cloudflare deployments, specify the browser binding name.
   *
   * @example { provider: 'cloudflare', binding: 'BROWSER' }
   */
  browser?: BrowserConfig
  /**
   * Security limits for image generation. Prevents denial of service via
   * oversized dimensions, unbounded DPR, or long-running renders.
   */
  security?: {
    /** Maximum allowed width or height in pixels. @default 2048 */
    maxDimension?: number
    /** Maximum device pixel ratio (takumi renderer). @default 2 */
    maxDpr?: number
    /** Render timeout in milliseconds. Returns 408 on timeout. @default 15000 */
    renderTimeout?: number
    /**
     * Per-image fetch timeout in milliseconds.
     *
     * Applies to remote `<img>` / `background-image` fetches done while resolving templates.
     * A stalled resource can otherwise consume the entire `renderTimeout` budget, which
     * shows up as near-total request timeouts on edge platforms (e.g. Cloudflare Workers
     * when the image URL routes back through the same worker).
     *
     * @default 3000
     */
    imageFetchTimeout?: number
    /**
     * Maximum allowed length (in characters) for the query string on runtime OG image requests.
     * Requests exceeding this limit receive a 400 response.
     *
     * Set to a number to enable (e.g. `2048`). Leave `null` to disable.
     *
     * @default null
     */
    maxQueryParamSize?: number | null
    /**
     * Restrict runtime image generation to requests whose Host header matches allowed hosts.
     * - `true`: only allow requests whose Host matches the site config URL host
     * - `string[]`: allow the site config URL host plus these additional origins
     * - `false` (default): no host restriction
     *
     * Uses h3's `getRequestHost` with `X-Forwarded-Host` support for reverse proxies.
     * Prerendering and dev mode are never restricted.
     *
     * @default false
     */
    restrictRuntimeImagesToOrigin?: boolean | string[]
    /**
     * Disable URL signing with false. Otherwise, all runtime OG image URLs include a
     * keyed hash signature and the handler rejects requests with missing or
     * invalid signatures.
     *
     * Leave unset to derive a secret from Nuxt runtimeConfig.appSecret.
     * Set NUXT_APP_SECRET in production. Use false to disable signing.
     */
    secret?: false
    /**
     * Enable strict security mode. When enabled:
     * - URL signing is required through Nuxt appSecret
     * - The `html` option is disabled (prevents SSRF via inline HTML injection)
     * - `maxQueryParamSize` defaults to `2048`
     * - `restrictRuntimeImagesToOrigin` defaults to `true`
     *
     * @default false
     */
    strict?: boolean
  }
}

export interface ModuleHooks {
  'nuxt-og-image:components': (ctx: { components: OgImageComponent[], detectedRenderers: Set<RendererType> }) => Promise<void> | void
  'nuxt-og-image:runtime-config': (config: OgImageRuntimeConfig) => Promise<void> | void
}

function isProviderEnabledForEnv(provider: keyof CompatibilityFlags, nuxt: Nuxt, config: ModuleOptions) {
  return (nuxt.options.dev && config.compatibility?.dev?.[provider] !== false) || (!nuxt.options.dev && (config.compatibility?.runtime?.[provider] !== false || config.compatibility?.prerender?.[provider] !== false))
}

const defaultComponentDirs = ['OgImage', 'OgImageCommunity', 'og-image', 'OgImageTemplate']

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-og-image',
    compatibility: {
      nuxt: '^4.6.1 || ^5.0.0-0',
    },
    configKey: 'ogImage',
  },
  moduleDependencies: {
    '@nuxt/content': {
      version: '>=3',
      optional: true,
    },
    '@nuxt/fonts': {
      optional: true,
    },
    // Keep package-relative resolution until the minimum Nuxt version includes this fix:
    // https://github.com/nuxt/nuxt/pull/36542
    [fileURLToPath(import.meta.resolve('nuxt-site-config'))]: {
      version: '>=5.0.0',
    },
  },
  defaults() {
    return {
      enabled: true,
      defaults: {
        emojis: 'noto',
        extension: 'png',
        width: 1200,
        height: 600,
        // default is to cache the image for 3 day (72 hours)
        cacheMaxAgeSeconds: 60 * 60 * 24 * 3,
      },
      componentDirs: defaultComponentDirs,
      runtimeCacheStorage: true,
      debug: false,
      fontSubsets: ['latin'],
    }
  },
  async onInstall(nuxt: Nuxt) {
    await onInstall(nuxt)
  },
  async onUpgrade(nuxt: Nuxt, options: ModuleOptions, previousVersion: string) {
    await onUpgrade(nuxt, options, previousVersion)
  },
  async setup(config, nuxt) {
    const _resolver = createResolver(import.meta.url)
    // Fix paths for @nuxt/module-builder bundling into shared/ subdirectory
    // When bundled, import.meta.url points to dist/shared/*.mjs, causing paths like './runtime/...'
    // to incorrectly resolve to dist/shared/runtime/... instead of dist/runtime/...
    // TODO find upstream fix or broken code in module
    const fixSharedPath = (p: string) => {
      return p
        .replace(/\/shared\/runtime(\/|$)/, '/runtime$1')
        .replace(/\/shared\/client(\/|$)/, '/client$1')
        .replace(/\/shared\/devtools(\/|$)/, '/devtools$1')
    }
    const resolve: typeof _resolver.resolve = path => fixSharedPath(_resolver.resolve(path))
    const resolver: typeof _resolver = {
      ..._resolver,
      resolve,
      resolvePath: async (path, opts) => fixSharedPath(await _resolver.resolvePath(path, opts)),
    }
    const packageManifest = findPackageJSON('./', import.meta.url)
    if (!packageManifest)
      throw new Error('Could not resolve the Nuxt OG Image package manifest.')
    const { version } = await readPackageManifest(packageManifest)
    const userAppPkgJson = await readPackageManifest(join(nuxt.options.rootDir, 'package.json'))
      .catch(() => ({ dependencies: {}, devDependencies: {} }))
    logger.level = (config.debug || nuxt.options.debug) ? 4 : 3
    // Packed runtime files need Nuxt's aliases during Vite development SSR.
    nuxt.options.build.transpile.push(resolve('./runtime/app'))
    if (config.enabled === false) {
      logger.info('The module is disabled, skipping setup.')
      setupRuntimeAliases({ namespace: '#og-image', app: resolve('./runtime/app/disabled') }, nuxt)
      nuxt.options.alias['#og-image/components'] = resolve('./runtime/app/disabled/components')
      // Preserve the existing disabled composables through canonical and deep imports.
      ;['defineOgImage', 'defineOgImageComponent', 'defineOgImageScreenshot']
        .forEach((name) => {
          addImports({ name, from: '#og-image/app' })
        })
      return
    }
    const nitroCompatibility = setupNitroRuntimeCompatibility(nuxt)
    if (nitroCompatibility._tag === 'nitro-v2') {
      nuxt.options.nitro.externals ||= {}
      nuxt.options.nitro.externals.inline ||= []
      nuxt.options.nitro.externals.inline.push(resolve('./runtime'))
    }
    // Nitro 2 uses a boolean here. Keep DevTools from assigning Nitro 3's array option.
    if (nuxt.options.dev && nitroCompatibility._tag === 'nitro-v2')
      nuxt.options.nitro.noExternals ??= false
    const setRuntimeAlias = (id: string, path: string) => {
      nuxt.options.alias[id] = path
      nuxt.options.nitro.alias ||= {}
      nuxt.options.nitro.alias[id] = path
    }
    if (config.enabled && !nuxt.options.ssr) {
      logger.warn('Nuxt OG Image is enabled but SSR is disabled.\n\nYou should enable SSR (`ssr: true`) or disable the module (`ogImage: { enabled: false }`).')
      return
    }

    if (config.publish) {
      const parsed = parsePublishConfig(config.publish)
      if (parsed._tag === 'Err')
        throw new Error(`[nuxt-og-image] ${parsed.reason}`)
      config.publish = parsed.value
    }

    // Resolve top-level cacheMaxAgeSeconds into defaults
    if (config.cacheMaxAgeSeconds != null) {
      config.defaults = config.defaults || {} as any
      config.defaults.cacheMaxAgeSeconds = config.cacheMaxAgeSeconds
    }

    if (config.debug && !nuxt.options.dev && !nuxt.options._prepare) {
      logger.warn('`ogImage.debug` is enabled in production. This exposes the `/_og/debug.json` endpoint and should not be enabled in production. Disable it before deploying.')
    }

    if (config.security?.strict && config.security.secret === false) {
      throw new Error('[nuxt-og-image] Strict mode requires URL signing. Remove security.secret: false and set NUXT_APP_SECRET.')
    }

    // Check for removed/deprecated config options
    const ogImageConfig = config as unknown as Record<string, unknown>
    for (const key of Object.keys(REMOVED_CONFIG)) {
      if (key !== 'chromium-node' && key !== 'browser-node' && key in ogImageConfig && ogImageConfig[key] !== undefined) {
        addConfigWarning(key)
      }
    }

    // Check for deprecated browser: 'node' binding (legacy chromium config)
    const browserRuntime = config.compatibility?.runtime?.browser as string | undefined
    if (browserRuntime === 'node') {
      addConfigWarning('browser-node')
    }

    let hasNuxtFonts = false

    // Other modules can install Nuxt Fonts after this module's setup.
    nuxt.hook('modules:done', async () => {
      hasNuxtFonts = hasNuxtModule('@nuxt/fonts', nuxt)
      // Nuxt Fonts 1.0.0 introduced the fonts:resolved hook.
      if (hasNuxtFonts && !await hasNuxtModuleCompatibility('@nuxt/fonts', '>=1.0.0', nuxt)) {
        const version = await getNuxtModuleVersion('@nuxt/fonts', nuxt)
        logger.error(
          `@nuxt/fonts ${version} is not supported. Version 1.0.0+ is required for OG image font extraction.\n`
          + `Falling back to bundled Inter font.\n\n`
          + `To fix, update @nuxt/fonts:\n`
          + `  pnpm add @nuxt/fonts@latest\n\n`
          + `Or pin to a specific version in package.json:\n`
          + `  "@nuxt/fonts": "^1.0.0"`,
        )
        hasNuxtFonts = false
      }
    })

    // Warn about wildcard route rules that may break og-image routes
    const routeRules = nuxt.options.routeRules || {}
    const wildcardPatterns = ['/**', '/*', '*']
    for (const pattern of wildcardPatterns) {
      const rule = routeRules[pattern]
      if (rule && (rule.swr || rule.isr || rule.cache)) {
        logger.warn(`Wildcard route rule \`${pattern}\` with caching (swr/isr/cache) may break og-image routes.`)
        logger.info('See: https://nuxtseo.com/og-image/guides/route-rules#wildcard-route-rules-warning')
        break
      }
    }
    setRuntimeAlias('#og-image-cache', resolve('./runtime/server/og-image/cache/lru'))

    // Resolve preset early to check compatibility settings
    const preset = resolveOgImagePreset(nuxt.options.nitro)
    const targetCompatibility = getPresetNitroPresetCompatibility(preset)
    setRuntimeAlias('#og-image/bindings/fetch', resolve(`./runtime/server/og-image/bindings/fetch/${targetCompatibility.fetch ?? 'node'}`))

    // Cloudflare Workers-specific checks
    const normalizedPreset = preset.replace(RE_LEGACY_SUFFIX, '')
    const isCloudflareWorkers = ['cloudflare', 'cloudflare-module', 'cloudflare-durable'].includes(normalizedPreset)
    if (isCloudflareWorkers) {
      // Check for legacy Workers Sites at nitro init (when the actual preset is determined)
      nuxt.hooks.hook('nitro:init', (nitro) => {
        const finalPreset = nitro.options.preset
        const isLegacyPreset = finalPreset.endsWith('-legacy')
        const compatDate = nuxt.options.compatibilityDate
        if (isLegacyPreset || (compatDate && compatDate < '2024-09-19')) {
          logger.warn(
            `Cloudflare Workers with compatibilityDate < 2024-09-19 uses legacy Workers Sites which may have issues loading fonts. `
            + `Update to compatibilityDate: '2024-09-19' or later for Workers Static Assets support.`,
          )
        }
      })
    }

    // Determine emoji strategy for build-time and runtime
    // Build-time: Vite plugin uses local @iconify-json for static emojis in templates
    // Runtime: Always use fetch (Iconify API) to avoid bundling 24MB of icons
    let buildEmojiSet: string | undefined

    // Check if emojis are disabled
    if (config.defaults.emojis === false) {
      logger.debug('Emoji support disabled.')
      setRuntimeAlias('#og-image/emoji-transform', resolve('./runtime/server/og-image/core/transforms/emojis/noop'))
      buildEmojiSet = undefined
    }
    else {
      // Build-time: local icons preferred, fetch fallback (inlines static emojis in templates)
      buildEmojiSet = config.defaults.emojis || 'noto'

      // Runtime: always use fetch to avoid 24MB bundle (only needed for dynamic emojis)
      setRuntimeAlias('#og-image/emoji-transform', resolve('./runtime/server/og-image/core/transforms/emojis/fetch'))
    }

    // CSS framework detection - supports UnoCSS and Tailwind
    const { detectCssProvider } = await import('./build/css/css-provider.ts')
    const cssFramework = detectCssProvider(nuxt)

    // CSS provider for class resolution (UnoCSS or TW4)
    let cssProvider: CssProvider | undefined
    // Files the providers read to resolve classes: the CSS entry and the app configs.
    // The asset transform declares them as watch files of each OG component.
    const cssDependencies = new Set<string>()

    // UnoCSS provider setup
    if (cssFramework === 'unocss') {
      logger.debug('UnoCSS detected, using UnoCSS provider for OG image styling')
      const { setUnoConfig, setUnoRootDir, createUnoProvider } = await import('./build/css/providers/uno.ts')
      const [unocssCorePath, unocssConfigPath] = await Promise.all([
        resolveOptionalModulePath('@unocss/core', nuxt.options.rootDir, ['@unocss/nuxt', 'unocss']),
        resolveOptionalModulePath('@unocss/config', nuxt.options.rootDir, ['@unocss/nuxt', 'unocss']),
      ])

      // Set root directory for loading uno.config.ts
      setUnoRootDir(nuxt.options.rootDir)

      // Capture UnoCSS config from module hook (may have Nuxt-specific settings)
      nuxt.hook('unocss:config' as any, (config: any) => {
        setUnoConfig(config)
        // Exclude OG image templates from UnoCSS pipeline scanning.
        // OG image handles its own CSS resolution via the vite-asset-transform plugin,
        // so UnoCSS processing these files is wasteful and adds significant memory pressure
        // during builds (can cause heap corruption in large apps).
        const rendererSuffixes = ['takumi', 'satori', 'browser']
        const excludePatterns = rendererSuffixes.map(s => `**/*.${s}.vue`)
        config.content = config.content || {}
        config.content.pipeline = config.content.pipeline || {}
        config.content.pipeline.exclude = config.content.pipeline.exclude || []
        config.content.pipeline.exclude.push(...excludePatterns)
      })

      // Create the provider instance
      cssProvider = createUnoProvider({
        unocssCorePath,
        unocssConfigPath,
        async resolveCssPath() {
          for (const cssEntry of nuxt.options.css) {
            // @ts-expect-error untyped
            const cssPath = typeof cssEntry === 'string' ? cssEntry : cssEntry?.src
            if (!cssPath || !cssPath.endsWith('.css'))
              continue
            const resolved = await resolver.resolvePath(cssPath).catch(() => {
              // Unresolvable CSS entries are skipped while scanning later entries.
              return null
            })
            if (!resolved || !existsSync(resolved))
              continue
            cssDependencies.add(resolved)
            return resolved
          }
        },
      })
    }

    // Add build-time asset transform plugin for OgImage components
    // CSS theme metadata - populated lazily from cssProvider.extractMetadata()
    const cssMetadata = {
      fontVars: {} as Record<string, string>,
      breakpoints: {} as Record<string, number>,
      colors: {} as Record<string, string | Record<string, string>>,
    }

    // Pending font requirement resolution promises (from async onFontRequirements callbacks)
    const pendingFontRequirements: Promise<void>[] = []

    // Font requirements state - detected from component analysis
    const fontRequirementsState = {
      weights: [400] as number[], // default to 400
      styles: ['normal'] as Array<'normal' | 'italic'>,
      families: [] as string[], // resolved family names; empty = don't filter
      hasDynamicBindings: false,
      componentMap: {} as Record<string, { weights: number[], styles: Array<'normal' | 'italic'>, families: string[], hasDynamicBindings: boolean, category?: 'app' | 'community' | 'pro' }>,
      scanned: false,
    }

    // Recompute global aggregates from componentMap entries
    function recomputeFontRequirements() {
      const allWeights = new Set<number>([400])
      const allStyles = new Set<'normal' | 'italic'>(['normal'])
      const allFamilies = new Set<string>()
      let hasDynamic = false
      for (const entry of Object.values(fontRequirementsState.componentMap)) {
        for (const w of entry.weights) allWeights.add(w)
        for (const s of entry.styles) allStyles.add(s)
        for (const f of entry.families) allFamilies.add(f)
        if (entry.hasDynamicBindings)
          hasDynamic = true
      }
      fontRequirementsState.weights = [...allWeights].toSorted((a, b) => a - b)
      fontRequirementsState.styles = [...allStyles] as Array<'normal' | 'italic'>
      fontRequirementsState.families = [...allFamilies]
      fontRequirementsState.hasDynamicBindings = hasDynamic
      fontRequirementsState.scanned = true
    }

    // Load Nuxt UI colors by reading the resolved .nuxt/app.config.mjs (has module defaults
    // after Nuxt UI's pick/resolution) and merging user app.config overrides on top.
    // We stash user config paths from app:resolve so we can import them lazily without regex.
    let cachedNuxtUiColors: Record<string, string> | undefined
    let userConfigPaths: string[] = []
    nuxt.hook('app:resolve', (app) => {
      userConfigPaths = [...app.configs]
    })
    async function loadNuxtUiColors(): Promise<Record<string, string> | undefined> {
      if (cachedNuxtUiColors)
        return cachedNuxtUiColors
      if (!hasNuxtModule('@nuxt/ui'))
        return undefined
      // Start with Nuxt UI's resolved defaults from .nuxt/app.config.mjs (inlineConfig).
      // This has the fully resolved colors after Nuxt UI's pick() logic.
      const appConfigPath = join(nuxt.options.buildDir, 'app.config.mjs')
      let resolvedColors: Record<string, string> | undefined
      if (existsSync(appConfigPath)) {
        const rawContent = await readFile(appConfigPath, 'utf-8')
        const inlineMatch = rawContent.match(RE_INLINE_CONFIG)
        if (inlineMatch?.[1]) {
          const inlineConfig = JSON.parse(inlineMatch[1]) as { ui?: { colors?: Record<string, string> } }
          resolvedColors = inlineConfig?.ui?.colors
        }
      }
      // Fallback to nuxt.options.appConfig (module defaults set during setup)
      if (!resolvedColors)
        resolvedColors = { ...(nuxt.options.appConfig.ui as any)?.colors } as Record<string, string> | undefined
      // Merge user app.config overrides on top (user values win via defu)
      for (const configPath of userConfigPaths) {
        cssDependencies.add(configPath)
        const hadShim = 'defineAppConfig' in globalThis
        if (!hadShim)
          (globalThis as any).defineAppConfig = (config: any) => config
        // The mtime query makes Node import the file again after an edit instead of reusing its module cache
        const cfg = await stat(configPath)
          .then(({ mtimeMs }) => import(`${pathToFileURL(configPath).href}?t=${mtimeMs}`))
          .then(m => m.default || m)
          .catch(() => ({}))
        if (!hadShim)
          delete (globalThis as any).defineAppConfig
        if (cfg?.ui?.colors)
          resolvedColors = defu(cfg.ui.colors, resolvedColors)
      }
      cachedNuxtUiColors = resolvedColors
      logger.debug(`Nuxt UI colors: ${JSON.stringify(cachedNuxtUiColors)}`)
      return cachedNuxtUiColors
    }

    // Create TW4 provider when not using UnoCSS
    if (!cssProvider && cssFramework === 'tailwind') {
      const { createTw4Provider } = await import('./build/css/providers/tw4.ts')
      cssProvider = createTw4Provider({
        async resolveCssPath() {
          // Try alias first, but fall through to auto-detect if it's a virtual module (not a real file)
          const aliasPath = nuxt.options.alias['#tailwindcss'] as string | undefined
          if (aliasPath && existsSync(aliasPath)) {
            cssDependencies.add(aliasPath)
            return aliasPath
          }
          // Auto-detect from nuxt.options.css entries
          for (const cssEntry of nuxt.options.css) {
            // @ts-expect-error untyped
            const cssPath = typeof cssEntry === 'string' ? cssEntry : cssEntry?.src
            if (!cssPath || !cssPath.endsWith('.css'))
              continue
            const resolved = await resolver.resolvePath(cssPath).catch(() => {
              // Unresolvable CSS entries are skipped while scanning later entries.
              return null
            })
            if (!resolved || !existsSync(resolved))
              continue
            const content = await readFile(resolved, 'utf-8')
            if (content.includes('@import "tailwindcss"') || content.includes('@import \'tailwindcss\'')) {
              cssDependencies.add(resolved)
              return resolved
            }
          }
        },
        loadNuxtUiColors,
      })
    }

    // Lazy CSS metadata loader - calls cssProvider.extractMetadata() once
    let cssMetadataPromise: Promise<void> | undefined

    // HMR dirty flags — set on file change, flushed lazily before next CSS operation.
    // This ensures zero work when the user isn't actively working with OG images.
    let _cssDirty = false
    let _cssConfigDirty = false
    function flushCssDirtyState() {
      if (!_cssDirty && !_cssConfigDirty)
        return
      // Both need clearCache: TW4 compiler reads the CSS file directly,
      // UnoCSS config changes rebuild the generator
      cssProvider?.clearCache?.()
      cachedNuxtUiColors = undefined
      cssMetadataPromise = undefined
      Object.assign(cssMetadata, { fontVars: {}, breakpoints: {}, colors: {} })
      _cssConfigDirty = false
      _cssDirty = false
    }

    async function loadCssMetadata(): Promise<void> {
      flushCssDirtyState()
      if (cssMetadataPromise)
        return cssMetadataPromise
      cssMetadataPromise = (async () => {
        if (!cssProvider?.extractMetadata)
          return
        const metadata = await cssProvider.extractMetadata().catch((e) => {
          logger.warn(`CSS metadata extraction failed: ${(e as Error).message}`)
          return { fontVars: {}, breakpoints: {}, colors: {} }
        })
        Object.assign(cssMetadata, metadata)
      })()
      return cssMetadataPromise
    }

    // Collect resolved OG component directory paths for the asset transform plugin (populated later, accessed via getter)
    const resolvedOgComponentPaths: string[] = []

    // Reference to the full Nuxt component registry (populated by components:extend hook)
    let allNuxtComponents: import('@nuxt/schema').Component[] = []

    // Files that have been transformed via ?og-image (nested components used by OG templates).
    // Used by builder:watch to detect when a nested component changes and trigger a Nitro reload.
    const ogImageTransformedFiles = new Set<string>()

    const fontState: FontProcessingState = {
      sourceMap: new Map<string, string>(),
      fallbackMap: new Map<string, string>(),
      resolvedFaces: new Map(),
    }

    // we're going to expose the og image components to the ssr build so we can fix prop usage
    const ogImageComponentCtx: { components: OgImageComponent[], detectedRenderers: Set<RendererType> } = { components: [], detectedRenderers: new Set() }

    // Add Vite plugin in modules:done (after all aliases registered)
    nuxt.hook('modules:done', () => {
      // Rewrites nested component imports in OG templates to add ?og-image query param,
      // ensuring child components also get CSS class → inline style transforms
      addVitePlugin(ComponentImportRewritePlugin.vite({
        get ogComponentPaths() { return resolvedOgComponentPaths },
        getComponents: () => allNuxtComponents,
      }))

      // Handles: emoji → SVG (when local), Icon/UIcon → inline SVG, local images → data URI, CSS class resolution
      addVitePlugin(AssetTransformPlugin.vite({
        emojiSet: buildEmojiSet,
        get ogComponentPaths() { return resolvedOgComponentPaths },
        rootDir: nuxt.options.rootDir,
        srcDir: nuxt.options.srcDir,
        publicDir: isAbsolute(nuxt.options.dir.public) ? nuxt.options.dir.public : join(nuxt.options.srcDir, nuxt.options.dir.public || 'public'),
        cssProvider,
        cssDependencies: () => [...cssDependencies],
        onCssDependencyChange: () => {
          _cssDirty = true
        },
        beforeCssResolve: flushCssDirtyState,
        onNestedTransform: filePath => ogImageTransformedFiles.add(filePath),
        onFontRequirements(id, reqs) {
          // Map file id → pascalName using ogImageComponentCtx
          const component = ogImageComponentCtx.components.find(c => c.path === id)
          if (!component)
            return

          // Lazy-load CSS metadata for font var resolution.
          // Track pending promise so WOFF2 preparation can await all resolutions.
          const p = loadCssMetadata().then(async () => {
            // Build canonical font family map from resolved @nuxt/fonts families.
            // Normalizes template names to match @nuxt/fonts casing (e.g. 'Biz UDPGothic' → 'BIZ UDPGothic').
            let knownFamilies: Map<string, string> | undefined
            if (hasNuxtFonts) {
              const resolvedFonts = await getResolvedNuxtFonts(nuxt, { fontState })
              knownFamilies = buildFontFamilyCanonicalMap(resolvedFonts.map(f => f.family))
            }
            const families = resolveFontFamilies([...reqs.familyClasses], [...reqs.familyNames], cssMetadata.fontVars, knownFamilies)
            const compWeights = [...reqs.weights]
            if (!compWeights.includes(400))
              compWeights.push(400)

            fontRequirementsState.componentMap[component.pascalName] = {
              weights: compWeights.sort((a, b) => a - b),
              styles: [...reqs.styles] as Array<'normal' | 'italic'>,
              families,
              hasDynamicBindings: reqs.hasDynamicBindings,
              category: component.category,
            }

            recomputeFontRequirements()
            refreshDevFonts()

            // Persist component font map to disk so Nitro runtime can read it in dev mode
            // (virtual modules are cached on first import, before any components are transformed)
            const mapPath = join(nuxt.options.buildDir, 'cache', 'og-image', 'component-font-map.json')
            await mkdir(join(nuxt.options.buildDir, 'cache', 'og-image'), { recursive: true })
            await writeFile(mapPath, JSON.stringify(fontRequirementsState.componentMap))

            const familyInfo = families.length
              ? families.map(f => `  ${f} → ${compWeights.join(', ')}`).join('\n')
              : `  (no families) → ${compWeights.join(', ')}`
            logger.debug(`Fonts: ${component.pascalName}${reqs.hasDynamicBindings ? ' (dynamic)' : ''}\n${familyInfo}`)
          })
          pendingFontRequirements.push(p)
        },
      }))
    })

    if (config.zeroRuntime) {
      config.compatibility = defu(config.compatibility, {
        runtime: {
          browser: false, // should already be false
          satori: false,
          takumi: false,
        },
      } as CompatibilityFlagEnvOverrides)

      if (!nuxt.options.dev)
        setRuntimeAlias('#og-image-cache', resolve('./runtime/server/og-image/cache/mock'))
    }
    // Fail the production build on calls that can never render, instead of a silent
    // fallback or a runtime 500. The client build sees every page, so it scans once.
    // Renderers a template needs but whose dependencies are missing, filled in below.
    const missingRenderers: Partial<Record<RendererType, string[]>> = {}
    if (!nuxt.options.dev && !nuxt.options._prepare) {
      addVitePlugin(OgImageUsageCheckPlugin.vite({
        getContext: () => ({
          components: ogImageComponentCtx.components,
          browserEnabled: !!config.browser,
          missingRenderers,
          routeRuleReferences: collectRouteRuleReferences(nuxt.options.routeRules),
        }),
        warn: message => logger.warn(message),
        ignoreDirs: [resolve('./runtime'), nuxt.options.buildDir],
      }), { server: false })
    }
    const basePath = config.zeroRuntime ? './runtime/server/routes/__zero-runtime' : './runtime/server/routes'
    let publicDirAbs = nuxt.options.dir.public
    if (!isAbsolute(publicDirAbs)) {
      publicDirAbs = (publicDirAbs in nuxt.options.alias ? nuxt.options.alias[publicDirAbs] : join(nuxt.options.rootDir, publicDirAbs)) || ''
    }
    // Sharp (JPEG output) — independent of renderer choice
    if (!config.zeroRuntime) {
      let attemptSharpUsage = false
      if (isProviderEnabledForEnv('sharp', nuxt, config)) {
        const userConfiguredExtension = config.defaults.extension
        const hasConfiguredJpegs = userConfiguredExtension && ['jpeg', 'jpg'].includes(userConfiguredExtension)
        const allDeps = {
          ...(userAppPkgJson.dependencies || {}),
          ...(userAppPkgJson.devDependencies || {}),
        }
        const hasExplicitSharpDependency = !!config.sharpOptions || 'sharp' in allDeps || hasConfiguredJpegs
        if (hasExplicitSharpDependency) {
          if (!targetCompatibility.sharp) {
            logger.warn(`Rendering JPEGs requires sharp which does not work with ${preset}. Images will be rendered as PNG at runtime.`)
            config.compatibility = defu(config.compatibility, {
              runtime: { sharp: false },
            } as CompatibilityFlagEnvOverrides)
          }
          else {
            await import('sharp')
              .catch((err) => {
                // Optional sharp dependency can be declared but unavailable in this runtime.
                void err
              })
              .then(() => {
                attemptSharpUsage = true
              })
          }
        }
        else if (hasConfiguredJpegs) {
          logger.warn('You have enabled `JPEG` images. These require the `sharp` dependency which is missing, installing it for you.')
          await ensureDependencies(['sharp'])
          logger.warn('Support for `sharp` is limited so check the compatibility guide.')
          attemptSharpUsage = true
        }
      }
      if (!attemptSharpUsage) {
        config.compatibility = defu(config.compatibility, {
          runtime: { sharp: false },
          dev: { sharp: false },
          prerender: { sharp: false },
        } as CompatibilityFlagEnvOverrides)
      }
    }

    if (isProviderEnabledForEnv('browser', nuxt, config)) {
      // in dev and prerender we rely on local chrome or playwright dependency
      // for runtime we need playwright dependency (or cloudflare binding)
      const hasChromeLocally = await checkLocalChrome()
      const hasPlaywrightDependency = await hasResolvableDependency('playwright')
      const browserCompatibilityFlags = {
        prerender: config.compatibility?.prerender?.browser,
        dev: config.compatibility?.dev?.browser,
        runtime: config.compatibility?.runtime?.browser,
      }
      const browserBinding: Record<string, RuntimeCompatibilitySchema['browser'] | null> = {
        dev: null,
        prerender: null,
        runtime: null,
      }

      // Handle new browser: { provider, binding } config shape
      const browserConfig = config.browser
      const isCloudflareProvider = typeof browserConfig === 'object' && browserConfig?.provider === 'cloudflare'

      if (isCloudflareProvider) {
        // Cloudflare provider: validate binding, use local providers for dev/prerender
        if (!browserConfig.binding) {
          throw new Error('[nuxt-og-image] `ogImage.browser.binding` is required when provider is cloudflare')
        }
        const hasCloudfarePuppeteer = await hasResolvableDependency('@cloudflare/puppeteer')
        if (!hasCloudfarePuppeteer) {
          throw new Error(
            '[nuxt-og-image] Missing @cloudflare/puppeteer dependency. '
            + 'Install it with: pnpm add @cloudflare/puppeteer',
          )
        }
        // Dev: use chrome-launcher (zero config)
        browserBinding.dev = hasChromeLocally ? 'chrome-launcher' : hasPlaywrightDependency ? 'playwright' : 'on-demand'
        // Prerender: use playwright
        browserBinding.prerender = hasPlaywrightDependency ? 'playwright' : hasChromeLocally ? 'chrome-launcher' : 'on-demand'
        // Runtime: use cloudflare
        browserBinding.runtime = 'cloudflare'
      }
      else if (nuxt.options.dev) {
        if (isUndefinedOrTruthy(browserCompatibilityFlags.dev))
          browserBinding.dev = hasChromeLocally ? 'chrome-launcher' : hasPlaywrightDependency ? 'playwright' : 'on-demand'
      }
      else {
        if (isUndefinedOrTruthy(browserCompatibilityFlags.prerender))
          browserBinding.prerender = hasChromeLocally ? 'chrome-launcher' : hasPlaywrightDependency ? 'playwright' : 'on-demand'
        if (isUndefinedOrTruthy(browserCompatibilityFlags.runtime))
          browserBinding.runtime = hasPlaywrightDependency ? 'playwright' : null
      }
      config.compatibility = defu(config.compatibility, {
        runtime: { browser: browserBinding.runtime },
        dev: { browser: browserBinding.dev },
        prerender: { browser: browserBinding.prerender },
      } as CompatibilityFlagEnvOverrides)
    }

    nuxt.options.experimental.componentIslands ||= true

    if (config.debug || nuxt.options.dev) {
      addServerHandler({
        lazy: true,
        route: '/_og/debug.json',
        handler: resolve('./runtime/server/routes/debug.json'),
      })
    }
    if (nuxt.options.dev) {
      addServerHandler({
        lazy: true,
        route: '/_og-static-fonts/**',
        handler: resolve('./runtime/server/routes/static-font'),
      })
    }
    addServerHandler({
      lazy: true,
      route: '/_og/d/**',
      handler: resolve(`${basePath}/image`),
    })
    // prerender only
    addServerHandler({
      lazy: true,
      route: '/_og/s/**',
      handler: resolve(`${basePath}/image`),
    })
    // Resolver endpoint: /_og/r/<path> 302 redirects to the resolved og:image
    // for the given page by fetching its HTML and reading the meta tag.
    // Always uses the generated runtime handler (not zero-runtime) since it
    // only needs HTML parsing, no image rendering.
    addServerHandler({
      lazy: true,
      route: '/_og/r/**',
      handler: resolve('./runtime/server/routes/resolve'),
    })
    // The client builds `/_og/r.png` for the root page, and `/_og/r/**` does not match it.
    addServerHandler({
      lazy: true,
      route: '/_og/r.png',
      handler: resolve('./runtime/server/routes/resolve'),
    })

    // Auto-configure cache-control headers for OG image endpoints so CDNs
    // get correct caching policy at the routing layer. We deliberately set
    // only `headers` — no `swr`/`isr`/`cache` — because Nitro's
    // cachedEventHandler wraps the handler in a proxied event with stripped
    // headers AND JSON-serializes the response body, which corrupts binary
    // PNG output (see #578). The image handler also sets its own Cache-Control
    // on successful responses; these route rules surface the policy at the
    // routing layer and cover the resolver endpoint, which redirects without
    // emitting headers of its own.
    if (!nuxt.options.dev) {
      nuxt.options.routeRules = nuxt.options.routeRules || {}

      const ttl = config.cacheMaxAgeSeconds ?? config.defaults?.cacheMaxAgeSeconds ?? 60 * 60 * 24 * 3
      // Skip the dynamic/resolver cache rules entirely when caching is
      // disabled (ttl <= 0). Setting `max-age=0, immutable` would conflict
      // with the handler's `no-cache, no-store, must-revalidate` policy and
      // re-enable caching depending on header-override order.
      if (ttl > 0) {
        // Dynamic URLs are content-addressed (encoded params + component hash),
        // so the response is effectively immutable for a given URL — stale
        // revalidation would just return identical bytes. Use `immutable` with
        // the configured TTL instead.
        const dynamicCacheControl = `public, max-age=${ttl}, s-maxage=${ttl}, immutable`

        const ogDynamicRule = nuxt.options.routeRules['/_og/d/**']
        if (!ogDynamicRule?.swr && !ogDynamicRule?.isr && !ogDynamicRule?.cache && !ogDynamicRule?.headers) {
          nuxt.options.routeRules['/_og/d/**'] = defu(
            nuxt.options.routeRules['/_og/d/**'] || {},
            { headers: { 'cache-control': dynamicCacheControl } },
          )
        }

        for (const route of ['/_og/r/**', '/_og/r.png']) {
          const ogResolveRule = nuxt.options.routeRules[route]
          if (!ogResolveRule?.swr && !ogResolveRule?.isr && !ogResolveRule?.cache && !ogResolveRule?.headers) {
            nuxt.options.routeRules[route] = defu(
              nuxt.options.routeRules[route] || {},
              { headers: { 'cache-control': dynamicCacheControl } },
            )
          }
        }
      }

      const ogStaticRule = nuxt.options.routeRules['/_og/s/**']
      if (!ogStaticRule?.swr && !ogStaticRule?.isr && !ogStaticRule?.cache && !ogStaticRule?.headers) {
        nuxt.options.routeRules['/_og/s/**'] = defu(
          nuxt.options.routeRules['/_og/s/**'] || {},
          { headers: { 'cache-control': 'public, max-age=31536000, immutable' } },
        )
      }
    }

    // Prior versions tree-shook `defineOgImage` out of the client bundle entirely for
    // bundle-size reasons. That broke #567: on SPA navigation the og:image meta tag
    // stayed stuck on the initial SSR-rendered URL, leaking into iOS share sheets
    // and devtools. Keeping the call in the client bundle is cheap (a few KB for the
    // minimal resolver-URL path) and the correctness win is worth it.
    nuxt.options.optimization.treeShake.composables.client['nuxt-og-image'] = []

    ;[
      'defineOgImage',
      'defineOgImageComponent',
      { name: 'defineOgImageScreenshot', enabled: isProviderEnabledForEnv('browser', nuxt, config) },
    ]
      .forEach((name) => {
        if (typeof name === 'object') {
          if (!name.enabled) {
            addImports({ name: name.name, from: resolve(`./runtime/app/composables/mock`) })
            return
          }
          name = name.name
        }
        addImports({
          name,
          // zeroRuntime production builds get wrappers that only run during prerender
          from: config.zeroRuntime && !nuxt.options.dev
            ? resolve('./runtime/app/composables/zero-runtime')
            : resolve(`./runtime/app/composables/${name}`),
        })
      })

    addImports({
      name: 'getOgImagePath',
      from: resolve('./runtime/app/utils'),
    })

    // getOgImagePath stays app-only: a Nitro global with a different signature
    // collides with the app one in tsconfigs that include both.
    addServerImports([
      { name: 'getOgImageUrl', from: resolve('./runtime/server/nitro') },
    ])

    const basePluginPath = `./runtime/app/plugins${config.zeroRuntime ? '/__zero-runtime' : ''}`
    // allows us to add og images using route rules without calling defineOgImage
    addPlugin({ mode: 'server', src: resolve(`${basePluginPath}/route-rule-og-image.server`) })
    addPlugin({ mode: 'server', src: resolve(`${basePluginPath}/og-image-canonical-urls.server`) })

    // Register OG component subdirectories (OgImage/, OgImageCommunity/, etc.) found under a root
    function registerOgComponentDir(root: string) {
      for (const componentDir of config.componentDirs) {
        const path = join(root, componentDir)
        if (existsSync(path) && !resolvedOgComponentPaths.includes(path)) {
          resolvedOgComponentPaths.push(path)
          addComponentsDir({
            path,
            island: true,
            watch: IS_MODULE_DEVELOPMENT,
            prefix: componentDir === 'OgImageCommunity' ? 'OgImage' : undefined,
          })
        }
      }
    }

    // 1. Scan layer roots (handles most setups including app/ directory convention)
    for (const layer of getLayerDirectories(nuxt)) {
      registerOgComponentDir(join(layer.root, 'components'))
      if (layer.app !== layer.root)
        registerOgComponentDir(join(layer.app, 'components'))
    }

    // 2. Also hook into Nuxt's resolved component dirs to respect custom configurations
    nuxt.hook('components:dirs', (dirs) => {
      for (const dirConfig of dirs) {
        const dirPath = typeof dirConfig === 'string' ? dirConfig : dirConfig.path
        if (dirPath)
          registerOgComponentDir(dirPath)
      }
    })
    // Also include the module's built-in templates directory
    const builtinTemplatesDir = resolve('./runtime/app/components/Templates')
    if (fs.existsSync(builtinTemplatesDir)) {
      resolvedOgComponentPaths.push(builtinTemplatesDir)
    }

    // Pre-scan component directories to detect renderers early (before nitro hooks fire)
    // This ensures detectedRenderers is populated when nitro:init runs
    // Only user-provided components drive renderer detection — community templates are
    // module-managed fallbacks and should not influence which WASM bindings get bundled
    let hasUserComponents = false
    for (const resolvedPath of resolvedOgComponentPaths) {
      const isUserDir = !resolvedPath.endsWith('/OgImageCommunity')
      if (isUserDir && fs.existsSync(resolvedPath)) {
        const files = fs.readdirSync(resolvedPath).filter(f => f.endsWith('.vue'))
        for (const file of files) {
          const renderer = getRendererFromFilename(file)
          if (renderer) {
            ogImageComponentCtx.detectedRenderers.add(renderer)
            hasUserComponents = true
          }
        }
      }
    }
    // Screenshot pages opt in without requiring a browser component.
    if (config.browser)
      ogImageComponentCtx.detectedRenderers.add('browser')
    // No user components: auto-detect from installed deps, never prompt
    if (!nuxt.options._prepare && !hasUserComponents) {
      const { preferred, noRenderer } = resolveAutoDetectedProvider({
        hasUserComponents,
        installedProviders: (await getInstalledProviders()).map(p => p.provider),
      })
      if (preferred) {
        ogImageComponentCtx.detectedRenderers.add(preferred)
        logger.debug(`Using ${preferred} renderer`)
      }
      else if (noRenderer) {
        // No template and no renderer, for example an app that gets this module through
        // @nuxtjs/seo and never uses OG images. Select nothing and install nothing: every
        // shell gets the same single line. `nuxt-og-image enable` is the explicit opt-in.
        logger.warn(NO_RENDERER_MESSAGE)
      }
    }

    const availableRenderers = new Set<RendererType>()
    if (!nuxt.options._prepare) {
      // Ensure renderer dependencies are installed for each detected renderer
      if (!config.zeroRuntime) {
        for (const renderer of ogImageComponentCtx.detectedRenderers) {
          const binding = getRecommendedBinding(renderer, targetCompatibility)
          const missing = await getMissingDependencies(renderer, binding)
          // Every local browser binding launches through playwright-core or playwright.
          // chrome-launcher only finds a local Chrome for playwright-core to launch.
          // Cloudflare Browser Rendering uses @cloudflare/puppeteer, which setup checks above.
          const hasOtherBrowserLauncher = renderer === 'browser'
            && ((typeof config.browser === 'object' && config.browser.provider === 'cloudflare') || await hasResolvableDependency('playwright'))
          if (missing.length === 0 || hasOtherBrowserLauncher) {
            availableRenderers.add(renderer)
          }
          else {
            const installSpecs = await getMissingDependencyInstallSpecs(renderer, binding)
            const action = resolveMissingRendererAction({ renderer, installSpecs, dev: nuxt.options.dev, interactive: canPromptInteractively() })
            // Screenshot pages have no template for the usage check to find,
            // so the ogImage.browser opt-in alone fails the build.
            if (action._tag === 'CheckUsage' && renderer === 'browser' && config.browser)
              throw new Error(`[nuxt-og-image] ${getMissingRendererMessage(renderer, installSpecs)}`)
            if (action._tag === 'CheckUsage') {
              missingRenderers[renderer] = installSpecs
            }
            else if (action._tag === 'Report') {
              logger.error(action.message)
            }
            else {
              const accepted = await logger.prompt(`The ${renderer} renderer needs ${installSpecs.join(', ')}. Install now?`, { type: 'confirm', initial: true })
              if (accepted === true && (await ensureProviderDependencies(renderer, binding, nuxt)).success)
                availableRenderers.add(renderer)
              else
                logger.error(getMissingRendererMessage(renderer, installSpecs))
            }
          }
          // Set resvg WASM fallback compatibility when satori resolved to wasm binding
          if (renderer === 'satori' && availableRenderers.has(renderer) && binding !== 'node') {
            logger.warn('ReSVG native binding not available. Falling back to WASM version, this may slow down PNG rendering.')
            config.compatibility = defu(config.compatibility, {
              dev: { resvg: 'wasm-fs' },
              prerender: { resvg: 'wasm-fs' },
            } as CompatibilityFlagEnvOverrides)
            if (targetCompatibility.resvg === 'node') {
              config.compatibility = defu(config.compatibility, {
                runtime: { resvg: 'wasm' },
              } as CompatibilityFlagEnvOverrides)
            }
          }
        }
      }
      else {
        // zeroRuntime — all detected renderers considered available
        for (const renderer of ogImageComponentCtx.detectedRenderers)
          availableRenderers.add(renderer)
      }
    }

    // Register community templates for all renderers with available dependencies (dev only)
    // This allows users to use community templates for any renderer, not just ones they've created components for
    if (nuxt.options.dev) {
      const communityRenderers = new Set<RendererType>()
      for (const renderer of (['satori', 'takumi', 'browser'] as const)) {
        const binding = getRecommendedBinding(renderer, targetCompatibility)
        const missing = await getMissingDependencies(renderer, binding)
        if (missing.length === 0)
          communityRenderers.add(renderer)
      }
      const rendererPatterns = Array.from(communityRenderers, r => `**/*.${r}.vue`)
      if (rendererPatterns.length > 0) {
        addComponentsDir({
          path: resolve('./runtime/app/components/Templates/Community'),
          pattern: rendererPatterns,
          island: true,
          watch: IS_MODULE_DEVELOPMENT,
        })
      }
    }

    // In dev, component metadata (propNames, hash, credits) can change on file edit after Nitro is built.
    // Rebuilding Nitro on every edit restarts the server and drops in-flight requests, so dev writes
    // the latest list to a file the runtime reads on access instead (createDevComponentNamesProxy).
    const devComponentNamesPath = join(nuxt.options.buildDir, 'cache', 'og-image', 'dev-component-names.json')
    if (nuxt.options.dev)
      fs.rmSync(devComponentNamesPath, { force: true })
    let devComponentNamesWrite: Promise<void> | undefined
    let devComponentNamesStale = false
    async function writeDevComponentNames() {
      if (!nuxt.options.dev)
        return
      if (devComponentNamesWrite) {
        devComponentNamesStale = true
        await devComponentNamesWrite
        return
      }
      const writeOnce = async () => {
        const payload = JSON.stringify(ogImageComponentCtx.components)
        await mkdir(dirname(devComponentNamesPath), { recursive: true })
        const tmpPath = `${devComponentNamesPath}.${process.pid}.tmp`
        try {
          await writeFile(tmpPath, payload)
          await rename(tmpPath, devComponentNamesPath)
        }
        catch (error) {
          fs.rmSync(tmpPath, { force: true })
          logger.warn(`Could not refresh OG image component metadata: ${(error as Error).message}`)
        }
      }
      devComponentNamesWrite = (async () => {
        do {
          devComponentNamesStale = false
          await writeOnce()
        } while (devComponentNamesStale)
      })()
      try {
        await devComponentNamesWrite
      }
      finally {
        devComponentNamesWrite = undefined
      }
    }

    // Pre-load the SFC compiler so extractPropNamesFromVue works synchronously
    // inside the components:extend hook (which is itself synchronous)
    await loadSfcCompiler()

    nuxt.hook('components:extend', async (components) => {
      allNuxtComponents = components
      ogImageComponentCtx.components = []
      // Don't clear detectedRenderers - pre-scan already populated it and nitro:init may have already fired
      const invalidComponents: string[] = []

      // check if the component is in an OgImage component directory
      // Only use directory-based detection (matching CLI migration logic) to avoid false positives
      // e.g. components/content/OgImageExample.vue should NOT be treated as an OG Image template
      components.forEach((component) => {
        let valid = false
        config.componentDirs.forEach((dir) => {
          if (component.shortPath.includes(`components/${dir}/`)) {
            valid = true
          }
        })
        if (component.filePath.includes(resolve('./runtime/app/components/Templates')))
          valid = true

        if (valid && fs.existsSync(component.filePath)) {
          // Only validate .vue files - non-vue files are runtime components, not templates
          if (!component.filePath.endsWith('.vue'))
            return

          const renderer = getRendererFromFilename(component.filePath)

          if (!renderer) {
            invalidComponents.push(component.filePath)
            return
          }

          component.island = true
          component.mode = 'server'
          let category: OgImageComponent['category'] = 'app'
          if (component.filePath.includes(resolve('./runtime/app/components/Templates/Community')))
            category = 'community'
          // Only add user component renderers to detectedRenderers (community templates use the default)
          if (category !== 'community')
            ogImageComponentCtx.detectedRenderers.add(renderer)
          const componentFile = fs.readFileSync(component.filePath, 'utf-8')
          const credits = componentFile.split('\n').find(line => line.startsWith(' * @credits'))?.replace('* @credits', '').trim()
          const propNames = extractPropNamesFromVue(componentFile)
          ogImageComponentCtx.components.push({
            hash: fnv1a64Base36(componentFile),
            pascalName: component.pascalName,
            kebabName: component.kebabName,
            path: component.filePath,
            category,
            credits,
            renderer,
            propNames,
          })
        }
      })

      // in production, add community template metadata for validation (not registered as components)
      if (!nuxt.options.dev) {
        const communityDir = resolve('./runtime/app/components/Templates/Community')
        if (fs.existsSync(communityDir)) {
          fs.readdirSync(communityDir)
            .filter(f => f.endsWith('.vue'))
            .forEach((file) => {
              const renderer = getRendererFromFilename(file)
              if (!renderer)
                return
              // Convert dot-notation filename to PascalCase to match Nuxt's component naming
              // e.g., NuxtSeo.satori.vue → NuxtSeoSatori (matching what addComponentsDir produces in dev)
              const pascalName = file.replace('.vue', '').split('.').map((s, i) => i === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)).join('')
              const filePath = resolve(communityDir, file)
              // skip if already added — check both exact match and base name match
              // (ejected templates have different prefixes, e.g., OgImageNuxtSeoSatori vs NuxtSeoSatori)
              const communityBaseNames = getRegisteredBaseNames(pascalName)
              if (ogImageComponentCtx.components.some((c) => {
                if (c.pascalName === pascalName)
                  return true
                if (c.renderer !== renderer)
                  return false
                const existingBaseNames = getRegisteredBaseNames(c.pascalName)
                return communityBaseNames.some(cb => existingBaseNames.includes(cb))
              })) {
                return
              }
              const propNames = fs.statSync(filePath).isFile()
                ? extractPropNamesFromVue(fs.readFileSync(filePath, 'utf-8'))
                : []
              ogImageComponentCtx.components.push({
                hash: '',
                pascalName,
                kebabName: pascalName.replace(RE_PASCAL_TO_KEBAB, '$1-$2').toLowerCase(),
                path: filePath,
                category: 'community',
                renderer,
                propNames,
              })
            })
        }
      }

      // Warn about new renderers with missing dependencies (HMR case)
      if (nuxt.options.dev) {
        for (const renderer of ogImageComponentCtx.detectedRenderers) {
          if (!availableRenderers.has(renderer)) {
            const binding = getRecommendedBinding(renderer, targetCompatibility)
            getMissingDependencies(renderer, binding).then(async (missing) => {
              if (missing.length > 0) {
                const installSpecs = await getMissingDependencyInstallSpecs(renderer, binding)
                logger.warn(`New ${renderer} component detected but dependencies missing: ${missing.join(', ')}. Install with: npx nypm add ${installSpecs.join(' ')}`)
              }
            })
          }
        }
      }

      // Validate: collect warnings in dev, error in prod for missing suffix
      if (invalidComponents.length > 0) {
        if (nuxt.options.dev) {
          if (config.warnMissingSuffix !== false) {
            for (const componentPath of invalidComponents) {
              addComponentWarning(componentPath)
            }
          }
        }
        else if (!nuxt.options._prepare) {
          const message = `OG Image components missing renderer suffix (.satori.vue, .browser.vue, .takumi.vue):\n${
            invalidComponents.map(c => `  ${c}`).join('\n')
          }\n\nRun: npx nuxt-og-image migrate v6`
          throw new Error(message)
        }
      }

      await nuxt.hooks.callHook('nuxt-og-image:components', ogImageComponentCtx)
      await writeDevComponentNames()
    })
    addTemplate({
      filename: 'nuxt-og-image/components.mjs',
      getContents() {
        return `export const componentNames = ${JSON.stringify(getAppComponents(ogImageComponentCtx.components))}`
      },
      options: { mode: 'server' },
    })
    addTemplate({
      filename: 'nuxt-og-image/component-hashes.mjs',
      dependsOn: [],
      getContents() {
        return [
          `export const defaultComponentName = ${JSON.stringify(ogImageComponentCtx.components[0]?.pascalName)}`,
          `export const componentHashes = ${JSON.stringify(getComponentHashes(ogImageComponentCtx.components))}`,
        ].join('\n')
      },
    })
    // A literal lets every client builder prune the unused deployment strategy.
    // Templates run after Nitro init, including preset-derived static builds.
    addTemplate({
      filename: 'nuxt-og-image/client-config.mjs',
      getContents() {
        const config = nuxt.options.runtimeConfig.public['nuxt-og-image'] as { hasServerRuntime?: boolean }
        return `export const hasServerRuntime = ${config.hasServerRuntime === true}`
      },
    })

    nuxt.options.nitro.virtual = nuxt.options.nitro.virtual || {}
    nuxt.options.nitro.virtual['#og-image-virtual/component-names.mjs'] = () => {
      if (nuxt.options.dev) {
        return `import { createDevComponentNamesProxy } from ${JSON.stringify(resolve('./runtime/server/og-image/dev-component-names'))}
export const componentNames = createDevComponentNamesProxy(${JSON.stringify(devComponentNamesPath)}, ${JSON.stringify(ogImageComponentCtx.components)})`
      }
      return `export const componentNames = ${JSON.stringify(getServerComponents(ogImageComponentCtx.components))}`
    }
    // Nuxt validates island hashes; use its implementation to preserve the contract.
    nuxt.options.nitro.virtual['#og-image/island-hash'] = () => {
      const islandHashFile = join(nuxt.options.appDir, 'island-hash.js')
      return `export { getIslandHash } from '${islandHashFile}'`
    }
    nuxt.options.nitro.publicAssets ||= []
    // Serve static font downloads (fontless-resolved + bundled Inter fallback)
    // All static fonts are served under /_og-static-fonts/ (separate from @nuxt/fonts /_fonts/)
    const staticFontCacheDir = getStaticFontCacheDir(nuxt.options.buildDir)
    await mkdir(staticFontCacheDir, { recursive: true })
    nuxt.options.nitro.publicAssets.push({
      dir: staticFontCacheDir,
      baseURL: '/_og-static-fonts',
      fallthrough: nuxt.options.dev,
      maxAge: 60 * 60 * 24 * 365,
    })
    // Bundled Inter fallback fonts (served under same prefix so node.ts resolver can fetch them)
    nuxt.options.nitro.publicAssets.push({
      dir: resolve('./runtime/public/_og-fonts'),
      baseURL: '/_og-static-fonts',
      fallthrough: nuxt.options.dev,
      maxAge: 60 * 60 * 24 * 365,
    })

    let readBundledFonts = false

    // Only dev and prerender builds read fonts from the filesystem.
    function getFontAssetsModule(readsFilesystem: boolean) {
      const isCloudflare = normalizedPreset === 'cloudflare' || normalizedPreset.startsWith('cloudflare-')
      const binding = readsFilesystem ? 'dev-prerender' : isCloudflare ? 'cloudflare' : 'node'
      const bindingPath = JSON.stringify(resolve(`./runtime/server/og-image/bindings/font-assets/${binding}`))
      if (readsFilesystem || !readBundledFonts)
        return `export { resolve } from ${bindingPath}`
      return `import { resolve as resolvePublicFont } from ${bindingPath}
import { resolveBundledFont } from ${JSON.stringify(resolve('./runtime/server/og-image/bindings/font-assets/bundled'))}
export async function resolve(event, font, ...options) {
  return await resolveBundledFont(font.src || font.localPath) ?? resolvePublicFont(event, font, ...options)
}`
    }
    nuxt.options.nitro.virtual['#og-image-virtual/public-assets.mjs'] = () => getFontAssetsModule(nuxt.options.dev)
    // Renderer detection gates font conversion and shared fontless logic.
    // Browser renderer handles WOFF2 and variable fonts natively
    const hasSatoriRenderer = () => ogImageComponentCtx.detectedRenderers.has('satori')
    const hasTakumiRenderer = () => ogImageComponentCtx.detectedRenderers.has('takumi')

    // Loaders for the files @nuxt/fonts serves, collected from `fonts:resolved` below
    const nuxtFontFiles = new Map<string, () => Promise<Buffer>>()
    const fontContext: NuxtFontsAssetContext = { readFont: async url => nuxtFontFiles.get(url)?.() }
    let fontProcessingDone = false
    // What the font list was last built from: the resolved families OG images need, and the
    // weights and styles components use. Undefined before the first build.
    let builtFontKey: string | undefined
    const currentFontKey = () => JSON.stringify([
      getResolvedFontStateKey(fontState),
      fontRequirementsState.weights,
      fontRequirementsState.styles,
      fontRequirementsState.families,
      fontRequirementsState.hasDynamicBindings,
    ])
    // Requirements for components without their own analysis, shared by the virtual module and the dev font state
    const globalFontRequirements = () => ({
      weights: fontRequirementsState.weights,
      styles: fontRequirementsState.styles,
      families: fontRequirementsState.families,
      // Unanalysed components (webpack, rspack) may use any font, like dynamic bindings
      hasDynamicBindings: fontRequirementsState.hasDynamicBindings || !fontRequirementsState.scanned,
    })
    // In dev, a family can resolve (Vite transforms CSS lazily), and components can turn out to
    // use a family or weight (they are analysed lazily), after Nitro built the font list.
    // Rebuilding Nitro for that restarted the server and dropped in-flight requests, so dev
    // writes the new list to a file the runtime reads on access instead (readDevFontState).
    const devFontStatePath = join(nuxt.options.buildDir, 'cache', 'og-image', 'dev-font-state.json')
    if (nuxt.options.dev)
      fs.rmSync(devFontStatePath, { force: true })
    let devFontStateWrite: Promise<void> | undefined
    let devFontStateStale = false
    // The key of the last state readers can see; a failed write leaves it behind, so the next change retries
    let publishedFontKey: string | undefined
    async function writeDevFontState() {
      const key = currentFontKey()
      const fonts = await getFontList()
      // After the list resolved: it prepares the converted faces these two read
      const [available, resolvedFontPaths] = await Promise.all([getAvailableFontList(), getResolvedFontPaths()])
      const state = JSON.stringify({ fonts, available, resolvedFontPaths, requirements: globalFontRequirements() })
      await mkdir(dirname(devFontStatePath), { recursive: true })
      // Readers never see a partial file: they keep the previous state until the rename
      const tmpPath = `${devFontStatePath}.${process.pid}.tmp`
      await writeFile(tmpPath, state)
      await rename(tmpPath, devFontStatePath)
      publishedFontKey = key
    }
    function refreshDevFonts() {
      // Without Nuxt Fonts, the first dev build already includes every manual face and
      // bundled Inter weight. Lazy component analysis cannot add another font.
      if (!nuxt.options.dev || !hasNuxtFonts || builtFontKey === undefined || (publishedFontKey ?? builtFontKey) === currentFontKey())
        return
      // One write at a time (callers run inside Vite transforms, so it is not awaited);
      // changes that arrive meanwhile get one more write once it settles
      if (devFontStateWrite) {
        devFontStateStale = true
        return
      }
      fontProcessingDone = false
      devFontStateWrite = writeDevFontState()
        .catch((error: Error) => {
          logger.warn(`Could not refresh the OG image font list: ${error.message}`)
        })
        .finally(() => {
          devFontStateWrite = undefined
          if (devFontStateStale) {
            devFontStateStale = false
            refreshDevFonts()
          }
        })
    }
    // A build embeds the font state; dev reads the latest written state and falls back to the embedded one
    function fontStateGetter(getter: string, field: 'fonts' | 'available' | 'resolvedFontPaths' | 'requirements') {
      if (!nuxt.options.dev)
        return `export function ${getter}() { return _value }`
      return `import { readDevFontState } from ${JSON.stringify(resolve('./runtime/server/og-image/dev-font-state'))}
export function ${getter}() { return readDevFontState(${JSON.stringify(devFontStatePath)})?.${field} ?? _value }`
    }

    async function resolveFontList() {
      builtFontKey = currentFontKey()
      await loadCssMetadata()
      // Dev mode: WOFF2 preparation may not have run via vite:compiled
      // because OG components are lazily compiled. Run it now on first resolve.
      if (!fontProcessingDone && hasSatoriRenderer() && hasNuxtFonts) {
        if (pendingFontRequirements.length > 0)
          await Promise.all(pendingFontRequirements)
        await prepareWoff2Fonts({
          nuxt,
          logger,
          fontRequirements: fontRequirementsState,
          fontState,
          nuxtFontsContext: fontContext,
          fontSubsets: config.fontSubsets,
          warnOnMissingStaticFonts: hasSatoriRenderer(),
        })
        fontProcessingDone = true
      }
      return await resolveOgImageFonts({
        nuxt,
        hasNuxtFonts,
        hasSatoriRenderer: hasSatoriRenderer(),
        hasTakumiRenderer: hasTakumiRenderer(),
        fontState,
        fontSubsets: config.fontSubsets,
        fontRequirements: fontRequirementsState,
        tw4FontVars: cssMetadata.fontVars,
        logger,
        ogFontsDir: resolve('./runtime/public/_og-fonts'),
      })
    }
    // A build resolves the list twice: before Nitro copies public assets, and for the virtual module
    let builtFontList: { key: string, fonts: ReturnType<typeof resolveFontList> } | undefined
    function getFontList() {
      const key = currentFontKey()
      if (nuxt.options.dev || builtFontList?.key !== key)
        builtFontList = { key, fonts: resolveFontList() }
      return builtFontList.fonts
    }

    async function getFontsModule(readsFilesystem: boolean) {
      const fonts = await getFontList()
      return `const _value = ${JSON.stringify(readsFilesystem ? fonts : fonts.map(({ absolutePath: _absolutePath, ...font }) => font))}
export default _value
${fontStateGetter('getFonts', 'fonts')}`
    }
    function getAvailableFontList() {
      return hasNuxtFonts
        ? getResolvedNuxtFonts(nuxt, { fontState, requiredWeights: fontRequirementsState.weights })
        : Promise.resolve([])
    }
    function getResolvedFontPaths() {
      return cacheResolvedFontFiles(nuxtFontFiles, join(nuxt.options.buildDir, 'cache', 'og-image', 'resolved-fonts'))
    }
    nuxt.options.nitro.virtual['#og-image/fonts'] = () => getFontsModule(nuxt.options.dev)
    nuxt.hook('nitro:init', (nitro) => {
      nitro.hooks.hook('prerender:config', (prerenderConfig) => {
        prerenderConfig.virtual = {
          ...prerenderConfig.virtual,
          '#og-image/fonts': () => getFontsModule(true),
          '#og-image-virtual/public-assets.mjs': () => getFontAssetsModule(true),
        }
      })
      readBundledFonts = config.bundleFonts === true
        && !nuxt.options.dev && !nitro.options.static && !isNuxtGenerate(nuxt) && !config.zeroRuntime
      if (!readBundledFonts)
        return

      nitro.hooks.hook('rollup:before', (_, rollupConfig) => {
        const dir = join(nuxt.options.buildDir, 'cache', 'og-image', 'bundled-fonts')
        rollupConfig.plugins = [rollupConfig.plugins, {
          name: 'og-image-bundle-fonts',
          async buildStart() {
            if (!hasSatoriRenderer() && !hasTakumiRenderer())
              return
            // Build after Nitro has copied the public assets, including fonts emitted by the builder.
            await bundleResolvedFontAssets({
              dir,
              fonts: await getFontList(),
              publicDir: nitro.options.output.publicDir,
              staticFontCacheDir,
              baseURL: nuxt.options.app.baseURL,
              readNuxtFont: fontContext.readFont,
            })
            nitro.options.serverAssets.push({ baseName: OG_IMAGE_FONT_ASSETS, dir })
          },
        }]
      })
    })

    // All available fonts (unfiltered) for devtools Fonts tab
    nuxt.options.nitro.virtual['#og-image/fonts-available'] = async () => {
      return `const _value = ${JSON.stringify(await getAvailableFontList())}
export default _value
${fontStateGetter('getAvailableFonts', 'available')}`
    }

    // Font requirements virtual module - provides detected font weights/styles from component analysis
    nuxt.options.nitro.virtual['#og-image/font-requirements'] = async () => {
      // In dev mode, component font analysis happens lazily via Vite plugin.
      // Wait for any pending analysis to complete before reading state.
      if (pendingFontRequirements.length > 0)
        await Promise.all(pendingFontRequirements)
      const baseExports = `const _value = ${JSON.stringify(globalFontRequirements())}
export const fontRequirements = _value
${fontStateGetter('getFontRequirements', 'requirements')}
export const hasNuxtFonts = ${JSON.stringify(hasNuxtFonts)}`
      // In dev mode, componentFontMap must be read from disk on each access because
      // virtual modules are cached on first import (before Vite transforms any OG components).
      // The onFontRequirements callback writes the map to a JSON file after each component analysis.
      if (nuxt.options.dev) {
        const mapPath = join(nuxt.options.buildDir, 'cache', 'og-image', 'component-font-map.json')
        return `import { readFileSync } from 'node:fs'
${baseExports}
const _mapPath = ${JSON.stringify(mapPath)}
export function getComponentFontMap() {
  try { return JSON.parse(readFileSync(_mapPath, 'utf-8')) }
  catch { return {} }
}`
      }
      return `${baseExports}
const _staticMap = ${JSON.stringify(fontRequirementsState.componentMap)}
export function getComponentFontMap() { return _staticMap }`
    }

    // CSS theme vars virtual module - provides fonts, breakpoints, and colors from CSS provider
    // Note: classMap is NOT included here as it's too heavy - transforms happen at build time via AssetTransformPlugin
    nuxt.options.nitro.virtual['#og-image-virtual/tw4-theme.mjs'] = async () => {
      await loadCssMetadata()
      return `export const tw4FontVars = ${JSON.stringify(cssMetadata.fontVars)}
export const tw4Breakpoints = ${JSON.stringify(cssMetadata.breakpoints)}
export const tw4Colors = ${JSON.stringify(cssMetadata.colors)}`
    }
    nuxt.options.nitro.virtual['#og-image-virtual/build-dir.mjs'] = async () => {
      const resolvedFontPaths = await getResolvedFontPaths()
      return `export const buildDir = ${JSON.stringify(nuxt.options.buildDir)}
export const rootDir = ${JSON.stringify(nuxt.options.rootDir)}
const _value = ${JSON.stringify(resolvedFontPaths)}
export const resolvedFontPaths = _value
${fontStateGetter('getResolvedFontPaths', 'resolvedFontPaths')}
export const staticFontCacheDir = ${JSON.stringify(getStaticFontCacheDir(nuxt.options.buildDir))}`
    }

    // Register before all modules finish, so setup-time font reports are also collected.
    nuxt.hook('fonts:resolved' as any, (font: { fontFamily: string, fonts: ResolvedFontFace[], files: Array<{ url: string, readFont: () => Promise<Buffer> }> }) => {
      fontState.resolvedFaces!.set(font.fontFamily, font.fonts)
      for (const file of font.files)
        nuxtFontFiles.set(file.url, file.readFont)
      refreshDevFonts()
    })
    // Convert static Nuxt Fonts WOFF2 assets to TTF for Satori.
    // Variable Satori fonts still need provider-resolved static fallbacks.
    nuxt.hook('modules:done', () => {
      if (!hasNuxtFonts)
        return
      // Production reports each family before Nitro builds. Development resolves lazily.
      warnWhenFontsUnreported({
        nuxt,
        logger,
        fontState,
        loadCssMetadata,
        expectedFamilies: () => [
          ...fontRequirementsState.families,
          ...Object.values(cssMetadata.fontVars).flatMap(value => extractCustomFontFamilies(value)),
          ...fontFamiliesFromCssEntries(nuxt.options.css, nuxt.options.srcDir, nuxt.options.rootDir),
        ],
      })
      const globalFamilies = new Set(((nuxt.options as { fonts?: { families?: Array<{ name: string, global?: boolean }> } }).fonts?.families || [])
        .filter(f => f.global)
        .map(f => f.name.toLowerCase()))
      // Component analysis only runs on Vite; without it, any family may be used
      fontState.isOgFamily = family => globalFamilies.has(family.toLowerCase())
        || !fontRequirementsState.scanned
        || fontRequirementsState.families.some(f => f.toLowerCase() === family.toLowerCase())

      nuxt.hook('vite:compiled', async () => {
        if (fontProcessingDone || !hasSatoriRenderer())
          return
        // Skip until font requirements are populated (OG components are server-side,
        // so onFontRequirements runs during the server Vite build, not the client build)
        if (pendingFontRequirements.length === 0)
          return
        // Wait for all async font requirement resolutions to complete
        await Promise.all(pendingFontRequirements)
        await prepareWoff2Fonts({
          nuxt,
          logger,
          fontRequirements: fontRequirementsState,
          fontState,
          nuxtFontsContext: fontContext,
          fontSubsets: config.fontSubsets,
          warnOnMissingStaticFonts: hasSatoriRenderer(),
        })
        fontProcessingDone = true
      })

      // Explicitly copy all static fonts (bundled Inter + fontless downloads) to output.
      // Nitro publicAssets may not copy module-provided directories on all presets
      // (e.g. cloudflare-durable), so we ensure they're always in the output.
      nuxt.hook('nitro:build:public-assets' as any, async (nitro: any) => {
        // Resolving the list downloads the families @nuxt/fonts did not resolve.
        // Nitro bundles the server after this hook, so a clean build copies them only from here.
        await getFontList()
        copyStaticFontsToOutput({
          buildDir: nuxt.options.buildDir,
          bundledFontsDir: resolve('./runtime/public/_og-fonts'),
          outputPublicDir: nitro.options.output.publicDir,
          logger,
        })
      })
    })

    registerTypeTemplates({
      nuxt,
      config,
      componentCtx: ogImageComponentCtx,
      nitroCompatibility,
    })

    const cacheEnabled = typeof config.runtimeCacheStorage !== 'undefined' && config.runtimeCacheStorage !== false
    const cacheVersion = config.cacheVersion === false ? '' : (config.cacheVersion ?? version)
    const versionSuffix = cacheVersion ? `/${cacheVersion}` : ''
    // Auto-detect NuxtHub KV: when using default cache storage and NuxtHub has KV enabled,
    // use the NuxtHub KV mount instead of Nitro's default cache (which has no persistent
    // backing on Cloudflare Workers)
    if (config.runtimeCacheStorage === true && hasNuxtModule('@nuxthub/core')) {
      const hubKv = (nuxt.options as Record<string, any>).hub?.kv
      if (hubKv && hubKv !== false) {
        config.runtimeCacheStorage = 'kv'
      }
    }
    let baseCacheKey: string | false
    if (config.runtimeCacheStorage === true) {
      // default: use nitro's built-in cache storage
      baseCacheKey = `/cache/nuxt-og-image${versionSuffix}`
    }
    else if (typeof config.runtimeCacheStorage === 'string') {
      // string: user provides their own storage mount key
      baseCacheKey = `/${config.runtimeCacheStorage}/nuxt-og-image${versionSuffix}`
    }
    else if (typeof config.runtimeCacheStorage === 'object') {
      // object: module mounts the storage
      baseCacheKey = `/nuxt-og-image${versionSuffix}`
    }
    else {
      baseCacheKey = false
    }
    if (!cacheEnabled)
      baseCacheKey = false

    let hasUnboundedRuntimeCache = false
    const syncPrerenderDynamicUrls = (ignore: unknown, targets: unknown[]) => {
      const prerenderDynamicUrls = !config.zeroRuntime && isStaticOgImagePrerenderIgnored(ignore, nuxt.options.app.baseURL)
      for (const target of targets) {
        if (target && typeof target === 'object')
          (target as OgImageRuntimeConfig).prerenderDynamicUrls = prerenderDynamicUrls
      }
    }
    nuxt.hooks.hook('nitro:config', async (nitroConfig) => {
      const storage = configureRuntimeCacheStorage(config, nitroConfig, nitroCompatibility._tag === 'nitro-v3' ? 3 : 2)
      await resolveRuntimeCacheDriver(storage, nitroConfig, nuxt.options.rootDir)
      hasUnboundedRuntimeCache = storage?.driver === 'memory'
      syncPrerenderDynamicUrls(nitroConfig.prerender?.ignore, [
        nuxt.options.runtimeConfig['nuxt-og-image'],
        nitroConfig.runtimeConfig?.['nuxt-og-image'],
      ])
    })
    nuxt.hooks.hook('nitro:init', (nitro) => {
      const hasServerRuntime = !nitro.options.static && !(nuxt.options as any)._generate
      const publishStorage = hasServerRuntime && !config.zeroRuntime ? nitro.options.storage : { ...nitro.options.storage, ...nitro.options.devStorage }
      if (!nuxt.options.dev && config.publish && !hasPublishMount(config.publish.storage, publishStorage || {})) {
        logger.warn(`Publish storage mount "${config.publish.storage}" is not configured. Set nitro.storage or mount it in a Nitro plugin.`)
      }
      if (!nuxt.options.dev && hasServerRuntime && !config.zeroRuntime && Number(config.defaults?.cacheMaxAgeSeconds) > 0 && hasUnboundedRuntimeCache) {
        logger.warn('The runtime OG image cache uses memory storage without a size limit. Use lru-cache with maxSize or an expiring driver. See https://nuxtseo.com/docs/og-image/guides/runtime-cache')
      }
    })

    // Build cache for CI persistence (absolute path)
    const buildCachePath = typeof config.buildCache === 'object' && config.buildCache.base
      ? config.buildCache.base
      : 'node_modules/.cache/nuxt-seo/og-image'
    const buildCacheDir = config.buildCache
      ? join(nuxt.options.rootDir, buildCachePath)
      : undefined
    nuxt.hooks.hook('modules:done', async () => {
      // allow other modules to modify runtime data
      // set theme color for the NuxtSeo component
      type ColorMode = 'light' | 'dark' | 'system'
      const hasColorModeModule = hasNuxtModule('@nuxtjs/color-mode')
      const colorModeOptions: { fallback?: ColorMode, preference?: ColorMode } = hasColorModeModule
        ? (await getNuxtModuleOptions('@nuxtjs/color-mode') as { fallback?: ColorMode, preference?: ColorMode })
        : {}
      let colorPreference = colorModeOptions.preference
      if (!colorPreference || colorPreference === 'system')
        colorPreference = colorModeOptions.fallback
      if (!colorPreference || colorPreference === 'system')
        colorPreference = 'light'
      // Precedence: explicit `ogImage.includeTwitter`, then `seo.automaticTwitterTags`
      // (nuxt-seo-kit), then `true` to preserve the historic behavior.
      const includeTwitter = config.includeTwitter
        ?? (nuxt.options as { seo?: { automaticTwitterTags?: boolean } }).seo?.automaticTwitterTags
        ?? true
      const runtimeConfig = {
        version,
        // binding options
        satoriOptions: config.satoriOptions || {},
        resvgOptions: config.resvgOptions || {},
        sharpOptions: config.sharpOptions === true ? {} : (config.sharpOptions || {}),
        publicStoragePath: `root${publicDirAbs.replace(nuxt.options.rootDir, '').replaceAll('/', ':')}`,
        defaults: config.defaults,
        debug: config.debug,
        includeTwitter,
        // avoid adding credentials
        baseCacheKey,
        buildCacheDir,
        publish: config.publish ? { ...config.publish, cacheVersion } : undefined,
        hasNuxtIcon: hasNuxtModule('nuxt-icon') || hasNuxtModule('@nuxt/icon'),
        colorPreference,
        cssFramework: cssFramework || 'none',
        browserEnabled: !!config.browser,
        prerenderDynamicUrls: !config.zeroRuntime && isStaticOgImagePrerenderIgnored(nuxt.options.nitro?.prerender?.ignore, nuxt.options.app.baseURL),
        // Browser renderer config for cloudflare binding access
        browser: typeof config.browser === 'object'
          ? {
              provider: config.browser.provider,
              binding: config.browser.binding,
            }
          : undefined,
        security: {
          strict: config.security?.strict ?? false,
          maxDimension: config.security?.maxDimension ?? 2048,
          maxDpr: config.security?.maxDpr ?? 2,
          renderTimeout: config.security?.renderTimeout ?? 15000,
          imageFetchTimeout: config.security?.imageFetchTimeout ?? 3000,
          maxQueryParamSize: config.security?.maxQueryParamSize ?? (config.security?.strict ? 2048 : null),
          restrictRuntimeImagesToOrigin: config.security?.restrictRuntimeImagesToOrigin === true || (config.security?.strict && config.security?.restrictRuntimeImagesToOrigin == null)
            ? []
            : (config.security?.restrictRuntimeImagesToOrigin || false),
          secret: config.security?.secret === false ? false : '',
        },
      } as OgImageRuntimeConfig
      if (nuxt.options.dev) {
        runtimeConfig.componentDirs = config.componentDirs
        runtimeConfig.srcDir = nuxt.options.srcDir
        runtimeConfig.rootDir = nuxt.options.rootDir
        runtimeConfig.communityTemplatesDir = resolve('./runtime/app/components/Templates/Community')
      }
      nuxt.hooks.callHook('nuxt-og-image:runtime-config', runtimeConfig)
      // @ts-expect-error untyped
      nuxt.options.runtimeConfig['nuxt-og-image'] = runtimeConfig

      // Non-sensitive subset exposed to the browser so defineOgImage can refresh
      // og:image meta tags on SPA navigation (#567). `defaults` feed the SSG
      // URL-rebuild fallback path; `hasServerRuntime` gates the `/_og/r/` resolver
      // path on the client (the resolver can't be served from a static bucket).
      //
      // Seed with a best-effort guess now so the public config is populated before
      // modules that read it in their own `modules:done` run. The authoritative
      // value is re-written in `nitro:init` below once preset resolution is done
      // and `nitro.options.static` reflects static presets (github-pages, etc.).
      nuxt.options.runtimeConfig.public = {
        ...nuxt.options.runtimeConfig.public,
        'nuxt-og-image': {
          defaults: runtimeConfig.defaults,
          includeTwitter: runtimeConfig.includeTwitter,
          browserEnabled: runtimeConfig.browserEnabled,
          hasServerRuntime: !(nuxt.options as any)._generate && !nuxt.options.nitro?.static,
        },
      } as any
    })

    // `nitro.options.static` is the source of truth for "no runtime server" but
    // only gets set after preset resolution, which happens during nitro init.
    // Reading `nuxt.options.nitro?.static` at `modules:done` misses presets like
    // `github-pages` / `gitlab-pages` / `netlify-static` that inherit `static: true`
    // from their preset definition rather than user config. Overwriting here
    // before nitro/client bundling catches those cases.
    nuxt.hook('nitro:init', (nitro) => {
      syncPrerenderDynamicUrls(nitro.options.prerender?.ignore, [
        nuxt.options.runtimeConfig['nuxt-og-image'],
        nitro.options.runtimeConfig?.['nuxt-og-image'],
        nitro.options._config?.runtimeConfig?.['nuxt-og-image'],
      ])
      const pub = (nuxt.options.runtimeConfig.public['nuxt-og-image'] as { defaults?: any, includeTwitter?: boolean, hasServerRuntime?: boolean }) || {}
      nuxt.options.runtimeConfig.public = {
        ...nuxt.options.runtimeConfig.public,
        'nuxt-og-image': {
          ...pub,
          hasServerRuntime: !nitro.options.static && !(nuxt.options as any)._generate,
        },
      } as any
    })

    // Setup playground. Only available in development
    // A renderer with missing dependencies cannot be bundled. The usage check fails the
    // build if a used template needs it, so only unused templates reach this point.
    const getDetectedRenderers = () => new Set([...ogImageComponentCtx.detectedRenderers].filter(r => !missingRenderers[r]))
    if (nuxt.options.dev) {
      await setupDevHandler(config, resolver, getDetectedRenderers)
      setupDevToolsUI(config, resolve, nuxt, cssFramework || 'none')

      // Capture Nitro for HMR reload (only needed for component add/remove)
      const useNitro = new Promise<import('nitropack/types').Nitro>((resolveNitro) => {
        nuxt.hooks.hook('nitro:init', resolveNitro)
      })

      // HMR: single watcher using dirty flags for CSS, eager only for component add/remove
      nuxt.hook('builder:watch', async (event, relativePath) => {
        const absolutePath = resolveWatchedPath(relativePath, {
          rootDir: nuxt.options.rootDir,
          srcDir: nuxt.options.srcDir,
        })

        // CSS file change → mark dirty, flushed lazily on next OG image render
        if (absolutePath.endsWith('.css') && nuxt.options.css.some((entry) => {
          const src = typeof entry === 'string' ? entry : (entry as any)?.src
          return src && absolutePath.endsWith(src.replace(RE_TILDE_PREFIX, ''))
        })) {
          _cssDirty = true
          return
        }

        // CSS framework config change → mark dirty (heavier reset, clears compiler/generator)
        if (cssFramework === 'unocss' && relativePath.includes('uno.config')) {
          _cssConfigDirty = true
          return
        }

        if (!absolutePath.endsWith('.vue'))
          return

        const isOgImageComponent = isOgImageComponentPath(absolutePath, nuxt.options.srcDir, config.componentDirs)
        const existingComponent = ogImageComponentCtx.components.find(c => c.path && isSamePath(c.path, absolutePath))

        // OG image component add/remove → updates component registry + Nitro rebuild
        if ((isOgImageComponent || existingComponent) && (event === 'add' || event === 'unlink')) {
          logger.debug(`HMR: OG image component ${event === 'add' ? 'added' : 'removed'}`)
          await updateTemplates({ filter: t => t.filename.includes('nuxt-og-image') })
          const nitro = await useNitro
          await nitro.hooks.callHook('rollup:reload')
          return
        }

        // OG image component edited → refresh propNames, hash, and credits without rebuilding Nitro
        if (event === 'change' && existingComponent) {
          let content: string
          try {
            content = await readFile(absolutePath, 'utf-8')
          }
          catch {
            return
          }
          await loadSfcCompiler()
          const nextHash = fnv1a64Base36(content)
          const nextPropNames = extractPropNamesFromVue(content)
          const nextCredits = content.split('\n').find(line => line.startsWith(' * @credits'))?.replace('* @credits', '').trim()
          const propNamesChanged = nextPropNames.length !== (existingComponent.propNames?.length ?? 0)
            || nextPropNames.some((prop, idx) => prop !== existingComponent.propNames?.[idx])
          const hashChanged = nextHash !== existingComponent.hash
          const creditsChanged = nextCredits !== existingComponent.credits
          if (!propNamesChanged && !hashChanged && !creditsChanged)
            return

          existingComponent.hash = nextHash
          existingComponent.propNames = nextPropNames
          existingComponent.credits = nextCredits

          logger.debug(`HMR: OG image component metadata updated (${existingComponent.pascalName})`)
          await writeDevComponentNames()
          if (propNamesChanged || hashChanged) {
            await updateTemplates({
              filter: t => t.filename.includes('nuxt-og-image/components.mjs') || t.filename.includes('nuxt-og-image/component-hashes.mjs'),
            })
          }
        }
      })
    }
    else if (isNuxtGenerate()) {
      setupGenerateHandler(config, resolver, getDetectedRenderers)
    }
    else if (nuxt.options.build) {
      await setupBuildHandler(config, resolver, getDetectedRenderers)
    }
    // Keep public aliases specific. A bare #og-image prefix shadows Nitro's
    // renderer and binding aliases under Nitro 3's insertion-order resolver.
    setupRuntimeAliases({ namespace: '#og-image', app: resolve('./runtime/app'), server: resolve('./runtime/server') }, nuxt)
    setRuntimeAlias('#og-image/shared', resolve('./runtime/shared'))
    setRuntimeAlias('#og-image/types', resolve('./runtime/types'))
    if (!config.zeroRuntime) {
      // Without a renderer no OG image can render, for example when an app gets this module
      // through @nuxtjs/seo and never enables OG images. The middleware then never reads the secret.
      // Nitro evaluates this after component discovery, so the renderer set is final.
      nuxt.options.nitro.virtual['#og-image-virtual/signing.mjs'] = () => `export const rendersImages = ${getDetectedRenderers().size > 0}`
      addServerHandler({ middleware: true, handler: resolve('./runtime/server/middleware/signing') })
    }
    if (nuxt.options.build && config.publish && !config.zeroRuntime)
      addServerPlugin(resolve('./runtime/server/plugins/publish'))
    if (nuxt.options.dev)
      addServerPlugin(resolve(getNitroVersion(nuxt) === 3 ? './runtime/server/plugins/auto-eject-nitro3' : './runtime/server/plugins/auto-eject'))
    // always call this as we may have routes only discovered at build time
    setupPrerenderHandler(config, resolver, getDetectedRenderers)

    // Emit migration warnings at end of setup (dev only)
    if (nuxt.options.dev && hasWarnings()) {
      // Delay to ensure all warnings are collected
      nuxt.hook('ready', () => {
        emitWarnings()
      })
    }
  },
})
