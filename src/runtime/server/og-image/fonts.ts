import type { H3Event } from '#nuxtseo/h3'
import type { FontConfig, OgImageRenderEventContext, RuntimeFontConfig } from '../../types'
import type { FontFormat } from './font-source'
import { resolve } from '#og-image-virtual/public-assets.mjs'
import { getComponentFontMap, getFontRequirements } from '#og-image/font-requirements'
import { getFonts } from '#og-image/fonts'
import { getAvailableFonts } from '#og-image/fonts-available'
import { logger } from '../../logger'
import { fontArrayCache, fontCache } from './cache/lru'
import { isWoff2Binary, parseFontBinary } from './font-binary'
import { fontFormat, selectFontSource } from './font-source'
import { codepointsIntersectRanges, parseUnicodeRange } from './unicode-range'

type FontRequirements = ReturnType<typeof getFontRequirements>

export { buildSubsetFamilyChain, renameSubsetFonts, resolveSubsetChain } from './font-subsets'
export { codepointsIntersectRanges, extractCodepoints, parseUnicodeRange } from './unicode-range'

export interface LoadFontsOptions {
  /**
   * Font source formats the renderer can take.
   * Satori: ttf, otf, woff
   * Takumi: ttf, otf, woff, woff2. The loader inflates WOFF, which Takumi's WASM build rejects.
   */
  supportedFormats: Set<FontFormat>
  /** Component pascalName — filters fonts to only what this component needs */
  component?: string
  /** When set, ensures this font family is included even if not in requirements */
  fontFamilyOverride?: string
  /** Codepoints present in the template — fonts whose unicodeRange doesn't intersect are skipped */
  codepoints?: Set<number>
}

const _warnedFontKeys = new Set<string>()

function warnOnce(key: string, message: string) {
  if (_warnedFontKeys.has(key))
    return
  if (_warnedFontKeys.size >= 100)
    _warnedFontKeys.clear()
  _warnedFontKeys.add(key)
  logger.warn(message)
}

async function loadFont(event: H3Event, font: FontConfig, src: string): Promise<BufferSource | null> {
  // Include src in cache key to differentiate font subsets (e.g. latin vs cyrillic)
  const cacheKey = `${font.family}-${font.weight}-${font.style}-${src}`
  const cached = fontCache.get(cacheKey)
  if (cached)
    return cached
  // `absolutePath` is the file for `font.src`, never for a Satori static fallback
  const data = await resolve(event, { ...font, src, absolutePath: src === font.src ? font.absolutePath : undefined }, 'build').catch((err) => {
    logger.warn(`Failed to load font ${font.family}: ${err.message}`)
    return null
  })
  if (!data)
    return null
  const binary = await parseFontBinary(data)
  if (binary._tag === 'Err') {
    warnOnce(`binary-${src}`, `OG images skip font "${font.family}" (${src}) because ${binary.reason}. Serve it as TTF, OTF, WOFF or WOFF2.`)
    return null
  }
  fontCache.set(cacheKey, binary.data)
  return binary.data
}

function findClosestWeight(target: number, available: number[]): number {
  return available.reduce((closest, w) =>
    Math.abs(w - target) < Math.abs(closest - target) ? w : closest,
  )
}

/**
 * Select fonts matching requirements with closest-weight fallback.
 * Groups by family and for each required weight picks exact match or closest available.
 */
function selectFontsForRequirements(allFonts: FontConfig[], requirements: FontRequirements): FontConfig[] {
  if (requirements.hasDynamicBindings)
    return [...allFonts]

  // Group style-matched fonts by family, filtering to required families when specified
  const fallbackFonts: FontConfig[] = []
  const byFamily = new Map<string, FontConfig[]>()
  const requiredFamilies = requirements.families.length > 0 ? new Set(requirements.families) : null
  for (const f of allFonts) {
    // Fallback fonts always survive filtering
    if (f.fallback) {
      fallbackFonts.push(f)
      continue
    }
    if (!requirements.styles.includes(f.style as 'normal' | 'italic'))
      continue
    if (requiredFamilies && !requiredFamilies.has(f.family))
      continue
    const arr = byFamily.get(f.family) || []
    arr.push(f)
    byFamily.set(f.family, arr)
  }

  const selected: FontConfig[] = []
  for (const [, familyFonts] of byFamily) {
    const availableWeights = [...new Set(familyFonts.map(f => f.weight))].toSorted((a, b) => a - b)
    if (availableWeights.length === 0)
      continue
    const selectedWeights = new Set<number>()
    for (const w of requirements.weights) {
      if (availableWeights.includes(w)) {
        selectedWeights.add(w)
      }
      else {
        selectedWeights.add(findClosestWeight(w, availableWeights))
      }
    }
    selected.push(...familyFonts.filter(f => selectedWeights.has(f.weight)))
  }
  // Append fallback fonts after selected fonts so they're lowest priority
  selected.push(...fallbackFonts)
  return selected
}

// Satori uses a WeakMap font cache keyed by array identity — returning the same
// array reference across requests lets satori skip re-parsing font binaries.
// fontArrayCache is imported from ./cache/lru (bounded unstorage LRU, max 20)

export function loadAllFontsDebug(component?: string) {
  const map = getComponentFontMap()
  const componentReqs = component ? (map as Record<string, FontRequirements>)[component] : null
  return {
    component,
    componentReqs: componentReqs ? { families: componentReqs.families, weights: componentReqs.weights, hasDynamicBindings: componentReqs.hasDynamicBindings } : null,
    globalReqs: { families: getFontRequirements().families, weights: getFontRequirements().weights },
    componentFontMapKeys: Object.keys(map),
    resolvedFontFamilies: [...new Set((getFonts() as FontConfig[]).map(f => f.family))],
  }
}

function selectFonts(options: LoadFontsOptions) {
  const map = getComponentFontMap()
  const componentReqs = options.component ? (map as Record<string, FontRequirements>)[options.component] : null
  const usingGlobalFallback = !!(componentReqs && componentReqs.hasDynamicBindings)
  const reqs = (componentReqs && !componentReqs.hasDynamicBindings) ? componentReqs : getFontRequirements()
  const fonts = selectFontsForRequirements(getFonts() as FontConfig[], reqs)

  // Supplement with override family from available (unfiltered) fonts if not already loaded
  if (options.fontFamilyOverride) {
    const loadedFamilies = new Set(fonts.map(f => f.family))
    if (!loadedFamilies.has(options.fontFamilyOverride)) {
      // Check unfiltered @nuxt/fonts first, then fall back to resolved fonts
      // (which includes bundled Inter when no other fonts are configured)
      const overrideFonts = (getAvailableFonts() as FontConfig[]).filter(f => f.family === options.fontFamilyOverride)
      if (overrideFonts.length > 0) {
        fonts.push(...overrideFonts)
      }
      else {
        const resolvedOverride = (getFonts() as FontConfig[]).filter(f => f.family === options.fontFamilyOverride)
        fonts.push(...resolvedOverride)
      }
    }
  }

  // Resolve the effective src per font up-front: primary src when supported, else satoriSrc.
  const resolved: Array<{ font: FontConfig, src: string, isStaticFallback: boolean }> = []
  for (const f of fonts) {
    const selection = selectFontSource(f, options.supportedFormats)
    if (selection)
      resolved.push({ font: f, ...selection })
  }

  // Filter out font subsets whose unicodeRange doesn't intersect the template's codepoints.
  // Skip entries using the full static fallback — its glyph coverage isn't described by the
  // parent @font-face unicodeRange (which only applied to the WOFF2 subset).
  const selected = options.codepoints && options.codepoints.size > 0
    ? resolved.filter(({ font: f, isStaticFallback }) => {
        if (isStaticFallback || !f.unicodeRange)
          return true
        const ranges = parseUnicodeRange(f.unicodeRange)
        if (!ranges)
          return true
        return codepointsIntersectRanges(options.codepoints!, ranges)
      })
    : resolved

  return { fonts, reqs, usingGlobalFallback, selected }
}

function warnMissingWeights(
  options: LoadFontsOptions,
  { reqs, usingGlobalFallback }: Pick<ReturnType<typeof selectFonts>, 'reqs' | 'usingGlobalFallback'>,
  loaded: Array<Pick<FontConfig, 'family' | 'weight'>>,
) {
  if (!import.meta.dev || reqs.weights.length === 0 || isCommunityComponent(options.component))
    return
  const families = reqs.families.length > 0 ? reqs.families : [...new Set(loaded.map(f => f.family))]
  const component = options.component ? ` (${options.component})` : ''
  const fallbackNote = usingGlobalFallback ? ' Note: using global font requirements because this component has dynamic font bindings.' : ''
  for (const family of families) {
    const loadedWeights = [...new Set(loaded.filter(f => f.family === family).map(f => f.weight))].toSorted((a, b) => a - b)
    if (loadedWeights.length === 0)
      continue
    for (const reqWeight of reqs.weights) {
      if (loadedWeights.includes(reqWeight))
        continue
      const closest = findClosestWeight(reqWeight, loadedWeights)
      const warnKey = `${family}-${reqWeight}-${closest}-${options.component || ''}`
      if (_warnedFontKeys.has(warnKey))
        continue
      if (_warnedFontKeys.size >= 100)
        _warnedFontKeys.clear()
      _warnedFontKeys.add(warnKey)
      logger.warn(`Font "${family}" weight ${reqWeight} not configured${component}, using ${closest} instead.${fallbackNote}`)
    }
  }
}

// Skip warnings for bundled community templates — users can't control their font usage
function isCommunityComponent(component: string | undefined): boolean {
  return !!component && (getComponentFontMap() as Record<string, any>)[component]?.category === 'community'
}

export async function loadAllFonts(event: H3Event, options: LoadFontsOptions): Promise<RuntimeFontConfig[]> {
  const { fonts, reqs, usingGlobalFallback, selected: filtered } = selectFonts(options)

  const results = await Promise.all(
    filtered.map(async ({ font: f, src: initialSrc, isStaticFallback }) => {
      let src = initialSrc
      let data = await loadFont(event, f, src)
      // Fall back to primary src if the static alternative fails to load (e.g. 404)
      if (!data && src !== f.src && options.supportedFormats.has(fontFormat(f.src))) {
        data = await loadFont(event, f, f.src)
        if (data) {
          src = f.src
          isStaticFallback = false
        }
      }
      if (!data)
        return null
      // A WOFF2 file can hide behind another extension
      if (!options.supportedFormats.has('woff2') && isWoff2Binary(data)) {
        warnOnce(`woff2-${src}`, `OG images skip font "${f.family}" (${src}) for this renderer because it is a WOFF2 file. Satori reads TTF, OTF and WOFF.`)
        return null
      }
      // Reflect the src actually loaded so downstream dedupe (takumi) keys on the real binary.
      // Drop unicodeRange when using the full static fallback — the subset range doesn't apply
      // to the static TTF, and takumi's subset-chain logic would otherwise split the family.
      return {
        ...f,
        src,
        ...(isStaticFallback ? { unicodeRange: undefined } : {}),
        cacheKey: `${f.family}-${f.weight}-${f.style}-${src}`,
        data,
      } satisfies RuntimeFontConfig
    }),
  )
  const loaded = results.filter((f): f is RuntimeFontConfig => f !== null)

  // Return a stable array reference so satori's WeakMap font cache hits
  const fingerprint = loaded.map(f => f.cacheKey).sort().join('|')
  const cachedArray = fontArrayCache.get(fingerprint)
  if (cachedArray)
    return cachedArray
  fontArrayCache.set(fingerprint, loaded)

  // Warn when rendering with Satori and only variable fonts are available (deduplicated)
  if (!options.supportedFormats.has('woff2') && loaded.length === 0 && fonts.length > 0 && !isCommunityComponent(options.component)) {
    const variableFamilies = [...new Set(fonts.map(f => f.family))]
    const warnKey = `variable-fonts-${variableFamilies.join(',')}`
    if (!_warnedFontKeys.has(warnKey)) {
      if (_warnedFontKeys.size >= 100)
        _warnedFontKeys.clear()
      _warnedFontKeys.add(warnKey)
      logger.warn(`All fonts are variable fonts (${variableFamilies.join(', ')}). Variable fonts are not supported by Satori renderer. Falling back to bundled Inter font. Consider using the 'takumi' renderer for variable font support.`)
    }
  }
  warnMissingWeights(options, { reqs, usingGlobalFallback }, loaded)

  return loaded
}

export interface LazyRuntimeFontConfig extends Omit<RuntimeFontConfig, 'data'> {
  /** Reads the font bytes on demand. Rejects when the file cannot be loaded. */
  data: () => Promise<Uint8Array>
}

/**
 * Select fonts like `loadAllFonts`, but read each file only when the renderer asks for it.
 * Takumi picks unicode-range subsets from the rendered text, so unused CJK subsets never load.
 */
export function selectLazyFonts(event: H3Event, options: LoadFontsOptions): LazyRuntimeFontConfig[] {
  const { reqs, usingGlobalFallback, selected } = selectFonts(options)
  warnMissingWeights(options, { reqs, usingGlobalFallback }, selected.map(({ font }) => font))
  return selected.map(({ font, src, isStaticFallback }) => ({
    ...font,
    src,
    ...(isStaticFallback ? { unicodeRange: undefined } : {}),
    cacheKey: `${font.family}-${font.weight}-${font.style}-${src}`,
    data: async () => {
      const data = await loadFont(event, font, src)
      if (!data)
        throw new Error(`Failed to load font ${font.family} (${src})`)
      return toUint8Array(data)
    },
  }))
}

function toUint8Array(data: BufferSource): Uint8Array {
  if (data instanceof Uint8Array)
    return data
  if (data instanceof ArrayBuffer)
    return new Uint8Array(data)
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

// Defence-in-depth bounds for attacker-controlled `defineOgImage({ fonts })`
// (the `fonts` param is decoded from the URL). Cap the count so a single request
// can't trigger an unbounded fan-out of font fetches, and cap the path length so
// an oversized URL can't be smuggled in. `data:` URIs carry the font inline so
// they're legitimately long; they're exempt from the path cap and bounded by the
// HTTP request-size limit instead (no network fetch happens for them).
const MAX_DEFINED_FONTS = 10
const MAX_FONT_PATH_LENGTH = 2048

function isDataUri(path: string): boolean {
  return path.trimStart().toLowerCase().startsWith('data:')
}

/** Coerce an attacker-supplied weight to a sane numeric CSS weight. */
function normalizeFontWeight(weight: unknown): number {
  const n = typeof weight === 'number' ? weight : typeof weight === 'string' ? Number(weight) : Number.NaN
  if (!Number.isFinite(n))
    return 400
  return Math.min(Math.max(Math.round(n), 1), 1000)
}

/**
 * Load additional fonts specified via defineOgImage({ fonts: [...] }).
 * Only object format ({ name, weight, path }) with a path is supported.
 *
 * Field values arrive from the attacker-controlled `fonts` URL param, so each is
 * parsed at this boundary (require string name/path, coerce weight) and the
 * array is bounded before any font is fetched.
 */
export async function loadDefinedFonts(event: OgImageRenderEventContext, fontDefs: any[], supportedFormats: Set<FontFormat>): Promise<RuntimeFontConfig[]> {
  const results: RuntimeFontConfig[] = []
  const defs = Array.isArray(fontDefs) ? fontDefs : []
  if (import.meta.dev && defs.length > MAX_DEFINED_FONTS)
    logger.warn(`defineOgImage fonts capped at ${MAX_DEFINED_FONTS}; ${defs.length - MAX_DEFINED_FONTS} ignored.`)
  for (const def of defs.slice(0, MAX_DEFINED_FONTS)) {
    if (!def || typeof def !== 'object')
      continue

    const name = typeof def.name === 'string' ? def.name.trim() : ''
    const path = typeof def.path === 'string' ? def.path : ''
    if (!name || !path || (path.length > MAX_FONT_PATH_LENGTH && !isDataUri(path)))
      continue

    const weight = normalizeFontWeight(def.weight)
    const style: 'normal' | 'italic' = def.style === 'italic' ? 'italic' : 'normal'

    const fontConfig = { family: name, weight, style, src: path, localPath: path } satisfies FontConfig
    const data = await resolve(event.e, fontConfig).catch(() => {
      // Invalid user-defined fonts are skipped so bundled fallbacks can render.
      return null
    })
    if (!data)
      continue
    const binary = await parseFontBinary(data)
    if (binary._tag === 'Err') {
      // The path comes from the request URL, so only development names the rejected font.
      if (import.meta.dev)
        warnOnce(`binary-${path}`, `defineOgImage() font "${name}" is skipped because ${binary.reason}. Use a TTF, OTF, WOFF or WOFF2 file.`)
      continue
    }
    if (!supportedFormats.has('woff2') && isWoff2Binary(binary.data)) {
      if (import.meta.dev)
        warnOnce(`woff2-${path}`, `defineOgImage() font "${name}" is skipped because Satori cannot read WOFF2. Use a TTF, OTF or WOFF file.`)
      continue
    }
    results.push({
      ...fontConfig,
      cacheKey: `custom-${name}-${weight}-${style}-${path}`,
      data: binary.data,
    } satisfies RuntimeFontConfig)
  }
  return results
}

export interface LoadFontsForRendererOptions extends LoadFontsOptions {
  /** Custom font definitions from defineOgImage({ fonts: [...] }) — satori only */
  fontDefs?: any[]
}

/**
 * Shared font loading sequence used by both renderers.
 * Loads base fonts via loadAllFonts, then appends any custom font definitions.
 */
export async function loadFontsForRenderer(event: OgImageRenderEventContext, options: LoadFontsForRendererOptions): Promise<RuntimeFontConfig[]> {
  const baseFonts = await loadAllFonts(event.e, options)
  const customFonts = Array.isArray(options.fontDefs) && options.fontDefs.length > 0
    ? await loadDefinedFonts(event, options.fontDefs, options.supportedFormats)
    : []
  const allFonts = customFonts.length > 0 ? [...baseFonts, ...customFonts] : baseFonts
  return allFonts
}

/** Get the default font family override from options or first resolved font */
export function getDefaultFontFamily(options: { props?: Record<string, any> }): { fontFamilyOverride: string | undefined, defaultFont: string | undefined } {
  const fontFamilyOverride = (options.props as Record<string, any>)?.fontFamily
  const defaultFont = (getFonts() as FontConfig[])[0]?.family
  return { fontFamilyOverride, defaultFont }
}
