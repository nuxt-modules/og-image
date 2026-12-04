# Vision

Nuxt OG Image generates Open Graph images from Vue components or page screenshots across Node and edge runtimes.

Keep rendering fast and predictable across Satori, Takumi, and browser prerendering, with full HMR in the Nuxt DevTools Playground.
Preserve edge runtime compatibility on Cloudflare Workers, Vercel Edge, and Netlify Edge.

## What belongs

- Reliable OG image rendering, font loading, emoji handling, and CSS/Tailwind/UnoCSS support across renderers.
- Faster generation, smaller server/client bundles, and cleaner caching.
- Visual layout, accessibility, and UX improvements in built-in templates and the DevTools Playground.
- Edge-safe runtime code with clear fallbacks when a renderer is unavailable.

## What to reject

- Node-only imports in edge runtime paths without runtime guards or separate entrypoints.
- Unnecessary runtime dependencies or bundle bloat in `src/runtime/**`.
- Template or DevTools changes that cause layout clipping, overflow, or broken responsive states.
- Generic image editing, video processing, or DAM features unrelated to social/OG cards.
