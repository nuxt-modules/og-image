/**
 * The unit test checks these calls with TypeScript and the Vue content mapper.
 * Each line exercises a real defineOgImage call against the generated types.
 */
import { defineOgImage } from '#imports'

// App component with typed props (CustomFonts.satori.vue has: colorMode, title, description)
defineOgImage('CustomFonts', { title: 'Hello', description: 'World' })

// Dot-notation variant
defineOgImage('CustomFonts.satori', { colorMode: 'dark' })

// Community component
defineOgImage('NuxtSeo.satori', { title: 'Test' })

// Bare shorthand (unambiguous component)
defineOgImage('Creal', { title: 'Test' })

// Ambiguous component (has both .satori and .takumi variants, so must use dot-notation)
defineOgImage('CalcTest.satori', {})

// Getter function for reactive props
defineOgImage('CustomFonts', { title: () => 'reactive' })
