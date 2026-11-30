import { joinURL, withoutBase, withoutTrailingSlash } from 'ufo'
import { fetchWithRedirectValidation } from '../../../util/ssrf'
import { hasFontSignature } from '../../font-binary'
import { isDataFontUrl, isExternalFontUrl } from './external-url'

export async function fetchCdnFont(
  path: string,
  app: { baseURL: string, cdnURL?: string },
  timeout: number,
): Promise<{ path: string, data: ArrayBuffer | null } | undefined> {
  if (!app.cdnURL || !path || isDataFontUrl(path))
    return

  let cdn: URL
  let asset: URL
  try {
    cdn = new URL(app.cdnURL)
    asset = new URL(path, cdn.origin)
  }
  catch {
    // An invalid CDN URL leaves the original font source available.
    return
  }
  if ((cdn.protocol !== 'https:' && cdn.protocol !== 'http:') || cdn.username || cdn.password || cdn.search || cdn.hash)
    return

  const isAbsolute = isExternalFontUrl(path)
  const cdnPrefix = cdn.pathname === '/' ? '' : withoutTrailingSlash(cdn.pathname)
  if (isAbsolute && (asset.origin !== cdn.origin || asset.username || asset.password || !asset.pathname.startsWith(`${cdnPrefix}/`)))
    return

  const assetPath = `${withoutBase(asset.pathname, isAbsolute ? cdnPrefix : app.baseURL)}${asset.search}`
  const url = isAbsolute ? asset.href : joinURL(cdn.href, assetPath)
  const bytes = await fetchWithRedirectValidation(url, { timeout })
  const originPath = isAbsolute ? joinURL(app.baseURL, assetPath) : path
  return { path: originPath, data: bytes && hasFontSignature(bytes) ? bytes : null }
}
