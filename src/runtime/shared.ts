import type { ResolvableMeta } from '@unhead/vue'
import type { OgImageOptions, OgImageOptionsInternal, OgImagePrebuilt } from './types'
import { defu } from 'defu'
import { toValue } from 'vue'

export { extractSocialPreviewTags, toBase64Image } from './pure'
export { dropUnsupportedExtension, isOgImageExtension, OG_IMAGE_EXTENSIONS, resolveOgImageExtension, unsupportedExtensionWarning } from './shared/extension'
export { buildOgImageUrl, decodeOgImageParams, encodeOgImageParams, extractEncodedSegment, hashOgImageOptions, parseOgImageUrl, signEncodedParams, verifyOgImageSignature } from './shared/urlEncoding'

const RE_KEBAB_CASE = /-([a-z])/g
const RE_IMAGE_EXTENSION = /\.(?:png|jpe?g|webp)(?=$|\?)/

/** The MP4 rendition of an OG image lives at the same URL with an `.mp4` extension. */
export function toVideoUrl(imageUrl: string) {
  return imageUrl.replace(RE_IMAGE_EXTENSION, '.mp4')
}

/**
 * The options without the `video` opt-in, for meta tags only. URL builders keep `video`, so every
 * builder hashes the same options and points at the same file.
 */
export function withoutVideo<T extends object>(options: T): T {
  const { video: _video, ...rest } = options as T & { video?: unknown }
  return rest as T
}

export interface GenerateMetaOptions {
  /**
   * Emit Twitter card meta tags (`twitter:card`, `twitter:image`, etc).
   *
   * @default true
   */
  includeTwitter?: boolean
  /** Also emit Twitter tags for the default OG image when Twitter tags are enabled. */
  includeTwitterOnOgKey?: boolean
}

export function generateMeta(url: OgImagePrebuilt['url'] | string, resolvedOptions: OgImageOptions | OgImagePrebuilt, metaOptions: GenerateMetaOptions = {}): ResolvableMeta[] {
  const key = resolvedOptions.key || 'og'
  const isTwitterOnly = key === 'twitter'
  const includeTwitter = metaOptions.includeTwitter !== false
    && (isTwitterOnly || (key === 'og' && metaOptions.includeTwitterOnOgKey !== false))

  const meta: ResolvableMeta[] = []

  if (includeTwitter) {
    // The card type is a default. A page that sets its own twitter:card keeps it.
    meta.push({ name: 'twitter:card', content: 'summary_large_image', tagPriority: 'low' })
    meta.push({ name: 'twitter:image', content: url })
  }

  if (!isTwitterOnly) {
    meta.push({ property: 'og:image', content: url })
    const type = getImageMimeType(toValue(url) as string, resolvedOptions.extension)
    // A prebuilt URL can have no file extension. A guessed type would be invalid.
    if (type)
      meta.push({ property: 'og:image:type', content: type })
  }

  if (resolvedOptions.width) {
    if (!isTwitterOnly)
      meta.push({ property: 'og:image:width', content: resolvedOptions.width })
  }
  if (resolvedOptions.height) {
    if (!isTwitterOnly)
      meta.push({ property: 'og:image:height', content: resolvedOptions.height })
  }
  // A prebuilt image has no rendered MP4 next to it.
  const isPrebuilt = 'url' in resolvedOptions && !!resolvedOptions.url
  if ('video' in resolvedOptions && resolvedOptions.video && !isTwitterOnly && !isPrebuilt) {
    const videoUrl = () => toVideoUrl(toValue(url) as string)
    meta.push({ property: 'og:video', content: videoUrl })
    meta.push({ property: 'og:video:secure_url', content: videoUrl })
    meta.push({ property: 'og:video:type', content: 'video/mp4' })
    if (resolvedOptions.width)
      meta.push({ property: 'og:video:width', content: resolvedOptions.width })
    if (resolvedOptions.height)
      meta.push({ property: 'og:video:height', content: resolvedOptions.height })
  }
  if (resolvedOptions.alt) {
    if (!isTwitterOnly)
      meta.push({ property: 'og:image:alt', content: resolvedOptions.alt })
    if (includeTwitter)
      meta.push({ name: 'twitter:image:alt', content: resolvedOptions.alt })
  }
  // Image tags outrank image fallbacks from other modules.
  for (const tag of meta)
    tag.tagPriority ??= 'high'
  return meta
}

export function isInternalRoute(path: string) {
  return path.startsWith('/_') || path.startsWith('@')
}

export interface ResponseStatusEventLike {
  context?: { _ogImageErrorPage?: boolean }
  node?: { res?: { statusCode?: number } }
  res?: { status?: number, statusCode?: number }
}

export function getEventStatusCode(event: ResponseStatusEventLike | undefined): number | undefined {
  return event?.res?.status ?? event?.node?.res?.statusCode
}

export function isErrorResponseEvent(event: ResponseStatusEventLike | undefined): boolean {
  if (event?.context?._ogImageErrorPage)
    return true
  const statusCode = getEventStatusCode(event)
  return typeof statusCode === 'number' && statusCode >= 400
}

function filterIsOgImageOption(key: string) {
  const keys: (keyof OgImageOptionsInternal)[] = [
    'url',
    'extension',
    'width',
    'height',
    'alt',
    'props',
    'renderer',
    'component',
    'emojis',
    '_query',
    '_hash',
    'fonts',
    'satori',
    'resvg',
    'sharp',
    'screenshot',
    'takumi',
    'video',
    'cacheMaxAgeSeconds',
    'cacheKey',
    'key',
  ]
  return keys.includes(key as keyof OgImageOptionsInternal)
}

export function separateProps(options: OgImageOptions | undefined, ignoreKeys: string[] = []): OgImageOptions {
  options = options || {}
  const _props = defu(options.props as Record<string, any>, Object.fromEntries(
    Object.entries({ ...options })
      .filter(([k]) => !filterIsOgImageOption(k) && !ignoreKeys.includes(k)),
  ))
  // need to make sure all props are camelCased
  const props: Record<string, any> = {}
  Object.entries(_props)
    .forEach(([key, val]) => {
      // with a simple kebab case conversion
      props[key.replace(RE_KEBAB_CASE, g => String(g[1]).toUpperCase())] = val
    })
  const result: Record<string, any> = Object.fromEntries(
    Object.entries({ ...options })
      .filter(([k]) => filterIsOgImageOption(k) || ignoreKeys.includes(k)),
  )
  if (Object.keys(props).length > 0)
    result.props = props
  return result as OgImageOptions
}

const DANGEROUS_ATTRS = new Set(['autofocus', 'contenteditable', 'tabindex', 'accesskey'])

/**
 * Strip HTML event handlers and dangerous attributes from props to prevent
 * reflected XSS via Vue fallthrough attributes (GHSA-mg36-wvcr-m75h).
 */
export function sanitizeProps(props: Record<string, any>): Record<string, any> {
  const clean: Record<string, any> = {}
  for (const key of Object.keys(props)) {
    if (key.startsWith('on') || DANGEROUS_ATTRS.has(key.toLowerCase()))
      continue
    clean[key] = props[key]
  }
  return clean
}

export function withoutQuery(path: string) {
  return path.split('?')[0]
}

const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
}

/**
 * MIME type of an image URL, read from its file extension.
 * A URL without an extension uses `fallbackExtension`. An unknown extension returns `undefined`.
 */
export function getImageMimeType(url: string, fallbackExtension?: string): string | undefined {
  const lastSegment = withoutQuery(url)!.split('/').pop() || ''
  const dot = lastSegment.lastIndexOf('.')
  const extension = dot === -1 ? fallbackExtension : lastSegment.slice(dot + 1)
  return extension ? IMAGE_MIME_TYPES[extension.toLowerCase()] : undefined
}

// A prebuilt image has its own size and format, so these defaults would describe a different image.
const PREBUILT_SKIPPED_DEFAULTS = new Set(['width', 'height', 'extension'])

/**
 * Fill each option the caller left `undefined` from the module defaults.
 * A prebuilt `url` image does not take the default size or extension.
 */
export function applyOgImageDefaults<T extends object>(options: T, defaults: Record<string, unknown>): T {
  const target = options as Record<string, unknown>
  const isPrebuilt = !!target.url
  for (const key in defaults) {
    if (target[key] === undefined && !(isPrebuilt && PREBUILT_SKIPPED_DEFAULTS.has(key)))
      target[key] = defaults[key]
  }
  return options
}
