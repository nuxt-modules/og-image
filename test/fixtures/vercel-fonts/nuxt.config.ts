import { defineNuxtConfig } from 'nuxt/config'
import NuxtOgImage from '../../../src/module'

const bundleFonts = process.env.NUXT_TEST_BUNDLE_FONTS

export default defineNuxtConfig({
  modules: [NuxtOgImage],
  app: { baseURL: '/preview/' },
  site: { url: 'http://127.0.0.1' },
  css: ['~/fonts.css'],
  nitro: {
    serveStatic: false,
    output: process.env.NITRO_PRESET === 'vercel' ? { dir: '.output/vercel' } : undefined,
    publicAssets: [{
      dir: '../multi-font-families/public/fonts',
      baseURL: '/_nuxt/fonts',
    }],
  },
  ogImage: {
    bundleFonts: bundleFonts === 'unset' ? undefined : bundleFonts === 'on',
    componentDirs: ['OgImage'],
    defaults: { emojis: false },
    runtimeCacheStorage: false,
    security: { restrictRuntimeImagesToOrigin: false, secret: false },
  },
  devtools: { enabled: false },
  compatibilityDate: '2026-01-27',
})
