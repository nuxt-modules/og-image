export {}

declare module 'vue' {
  interface GlobalComponents {
    // The render pipeline handles Icon tags even when the fixture omits Nuxt Icon.
    Icon: typeof import('@nuxt/icon/runtime/components/index.js')['default']
  }
}
