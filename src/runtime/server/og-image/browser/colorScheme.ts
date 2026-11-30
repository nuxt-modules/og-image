import type { OgImageOptions } from '../../../types'

export type ScreenshotColorScheme = 'light' | 'dark'

export function isScreenshotColorScheme(value: unknown): value is ScreenshotColorScheme {
  return value === 'light' || value === 'dark'
}

/**
 * The color scheme a browser screenshot renders with. A per-image `colorScheme` wins over the
 * global `colorPreference`. Both come from untyped input (URL options, runtime config), so any
 * value other than `light` or `dark` is ignored rather than passed on to the browser.
 */
export function resolveScreenshotColorScheme(
  options: Pick<OgImageOptions, 'screenshot'>,
  colorPreference: unknown,
): ScreenshotColorScheme | undefined {
  const perImage = options.screenshot?.colorScheme
  if (isScreenshotColorScheme(perImage))
    return perImage
  return isScreenshotColorScheme(colorPreference) ? colorPreference : undefined
}
