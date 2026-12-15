import { defineNuxtPlugin } from '#app'
import { ogImageCanonicalUrls } from '../utils/plugins'

export default defineNuxtPlugin({
  name: 'nuxt-og-image:canonical-urls',
  setup: nuxtApp => ogImageCanonicalUrls(nuxtApp),
})
