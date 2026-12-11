/**
 * The file formats a page can pick for its `og:image`.
 * Social platforms read PNG, JPEG and WebP. SVG and HTML are debug views only.
 */
export const OG_IMAGE_EXTENSIONS = ['png', 'jpeg', 'jpg', 'webp'] as const

export type OgImageExtension = typeof OG_IMAGE_EXTENSIONS[number]

export function isOgImageExtension(value: unknown): value is OgImageExtension {
  return typeof value === 'string' && (OG_IMAGE_EXTENSIONS as readonly string[]).includes(value)
}

/**
 * The extension of an og:image URL: the first candidate that is an image format, else `png`.
 * Untyped code can still pass `svg` or `html`. These never reach the og:image URL.
 */
export function resolveOgImageExtension(...candidates: unknown[]): OgImageExtension {
  return candidates.find(isOgImageExtension) || 'png'
}

/**
 * Remove an `extension` that is not an image format, so the module default applies.
 * Returns the removed value, so the caller can warn.
 * A prebuilt `url` image keeps its extension. There it only sets `og:image:type`.
 */
export function dropUnsupportedExtension(options: { extension?: unknown, url?: unknown }): string | undefined {
  if (options.url || options.extension === undefined || isOgImageExtension(options.extension))
    return undefined
  const dropped = String(options.extension)
  delete options.extension
  return dropped
}

export function unsupportedExtensionWarning(extension: string): string {
  return `[nuxt-og-image] \`extension: '${extension}'\` is not supported. og:image must be one of ${OG_IMAGE_EXTENSIONS.join(', ')}. Using the default extension.`
}

/**
 * Check the extensions that `nuxt.config` sets, so a build fails before it emits a broken og:image URL.
 */
export function parseOgImageExtensionConfig(
  defaults: { extension?: unknown } | undefined,
  routeRules: Record<string, { ogImage?: unknown }> | undefined,
): { _tag: 'Ok' } | { _tag: 'Err', reason: string } {
  const fields: [string, unknown][] = [['ogImage.defaults.extension', defaults?.extension]]
  for (const [pattern, rule] of Object.entries(routeRules || {})) {
    if (rule?.ogImage && typeof rule.ogImage === 'object')
      fields.push([`routeRules['${pattern}'].ogImage.extension`, (rule.ogImage as { extension?: unknown }).extension])
  }
  for (const [field, value] of fields) {
    if (value !== undefined && !isOgImageExtension(value)) {
      return {
        _tag: 'Err',
        reason: `${field} is '${String(value)}'. og:image must be one of ${OG_IMAGE_EXTENSIONS.join(', ')}. Social platforms do not render SVG or HTML.`,
      }
    }
  }
  return { _tag: 'Ok' }
}
