/**
 * TypeScript and the Vue content mapper should report errors on every line marked @err.
 */
import { defineOgImage } from '#imports'

// @err: invalid component name
defineOgImage('DoesNotExist', {})

// @err: wrong prop type (title should be string, not number)
defineOgImage('CustomFonts', { title: 123 })

// @err: invalid colorMode value (should be 'dark' | 'light')
defineOgImage('CustomFonts', { colorMode: 'blue' })

// @err: svg is not an og:image format
defineOgImage('CustomFonts', {}, { extension: 'svg' })
