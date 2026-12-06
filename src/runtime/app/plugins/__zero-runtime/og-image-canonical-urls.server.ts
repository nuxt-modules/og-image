import { defineNuxtPlugin } from '#app'
import { ogImageCanonicalUrls } from '../../utils/plugins'

export default defineNuxtPlugin({
    name: 'nuxt-og-image:zero-runtime-canonical-urls',
    setup(nuxtApp) {
        if (import.meta.dev || import.meta.prerender) {
            return ogImageCanonicalUrls(nuxtApp)
        }
    },
})
