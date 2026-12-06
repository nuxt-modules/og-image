import { defineNuxtPlugin } from '#app'
import { routeRuleOgImage } from '../../utils/plugins'

export default defineNuxtPlugin({
    name: 'nuxt-og-image:zero-runtime-route-rule',
    setup(nuxtApp) {
        if (import.meta.dev || import.meta.prerender) {
            return routeRuleOgImage(nuxtApp)
        }
    },
})
