const RE_IMAGE_EXT = /\.(png|jpeg|jpg|webp)$/

export function getImageDebugPath(pathname: string): string | undefined {
  // Resolver URLs identify pages. Use the panel's route-based fallback for these.
  if (pathname.includes('/_og/r/'))
    return
  return pathname.replace(RE_IMAGE_EXT, '.json')
}
