import { defineNuxtPlugin } from '#app'
import { routeRuleOgImage } from '../utils/plugins'

export default defineNuxtPlugin({
  name: 'nuxt-og-image:route-rule',
  setup: nuxtApp => routeRuleOgImage(nuxtApp),
})
