import { useRuntimeConfig, useStorage } from '#nuxtseo/nitro'
import { getFontAssetPath, OG_IMAGE_FONT_ASSETS } from '../../../../shared/font-assets'
import { hasFontSignature } from '../../font-binary'

export async function resolveBundledFont(url: string): Promise<Buffer | undefined> {
  const { app } = useRuntimeConfig()
  const path = getFontAssetPath(url, app.baseURL)
  if (!path)
    return undefined
  const bytes = await useStorage(`assets:${OG_IMAGE_FONT_ASSETS}`).getItemRaw<Uint8Array>(path)
  if (bytes && hasFontSignature(bytes))
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
