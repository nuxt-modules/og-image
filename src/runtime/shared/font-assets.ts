import { decodePath, withLeadingSlash, withoutBase } from 'ufo'

export const OG_IMAGE_FONT_ASSETS = 'nuxt-og-image-fonts'
const RE_URL_SUFFIX = /[?#].*$/
const RE_UNSAFE_ASSET_PATH = /[:?#\\]/

export function getFontAssetPath(url: string, baseURL: string): string | undefined {
  const pathname = url.replace(RE_URL_SUFFIX, '')
  const path = decodePath(withoutBase(withLeadingSlash(pathname), baseURL)).slice(1)
  if (RE_UNSAFE_ASSET_PATH.test(path) || path.includes('\0') || path.split('/').some(segment => !segment || segment === '.' || segment === '..'))
    return undefined
  return path
}
