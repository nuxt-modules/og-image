import type { ParsedFont } from './fonts'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'pathe'
import { getFontAssetPath } from '../runtime/shared/font-assets.ts'
import { STATIC_FONTS_PREFIX } from './fonts.ts'

const STATIC_FONT_DIRECTORY = `${STATIC_FONTS_PREFIX.slice(1)}/`

function readOptionalFont(path: string) {
  return readFile(path).catch((error: NodeJS.ErrnoException) => {
    // A URL can be served by a route instead of a file.
    if (error.code === 'ENOENT' || error.code === 'EISDIR')
      return undefined
    throw error
  })
}

export async function bundleResolvedFontAssets(options: {
  dir: string
  fonts: ParsedFont[]
  publicDir: string
  staticFontCacheDir: string
  baseURL: string
  readNuxtFont?: (url: string) => Promise<Buffer | undefined>
}) {
  const { dir, fonts, publicDir, staticFontCacheDir, baseURL, readNuxtFont } = options
  const sources = new Map<string, { src: string, absolutePath?: string }>()
  for (const font of fonts) {
    const path = getFontAssetPath(font.src, baseURL)
    if (path)
      sources.set(path, font)
    if (font.satoriSrc) {
      const fallbackPath = getFontAssetPath(font.satoriSrc, baseURL)
      if (fallbackPath && !sources.has(fallbackPath))
        sources.set(fallbackPath, { src: font.satoriSrc })
    }
  }

  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  await Promise.all(Array.from(sources, async ([path, { src, absolutePath }]) => {
    const fallbackFile = absolutePath ?? (path.startsWith(STATIC_FONT_DIRECTORY)
      ? join(staticFontCacheDir, path.slice(STATIC_FONT_DIRECTORY.length))
      : undefined)
    const bytes = await readOptionalFont(join(publicDir, path))
      ?? await readNuxtFont?.(src)
      ?? (fallbackFile ? await readOptionalFont(fallbackFile) : undefined)
    if (!bytes?.length)
      return
    const destination = join(dir, path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, bytes)
  }))
}
