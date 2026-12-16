# Changelog

## 7.4.1

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.4.0...v7.4.1)

### Changes

- Nuxt 5: the default image adds only Open Graph tags. Add Twitter tags with `key: 'twitter'` or set `ogImage.includeTwitter: true`. [#869](https://github.com/nuxt-modules/og-image/pull/869)
- Nitro 3: the default image cache no longer makes Nitro install `lru-cache` in the app. [#870](https://github.com/nuxt-modules/og-image/pull/870)
- Nuxt 5: the island hash runtime resolves from the installed Nuxt package, and deferred callbacks keep the Nuxt context. [#858](https://github.com/nuxt-modules/og-image/pull/858), [#860](https://github.com/nuxt-modules/og-image/pull/860)
- Satori wires HarfBuzz only when the installed Satori depends on it. [#859](https://github.com/nuxt-modules/og-image/pull/859)
- A request that times out cancels its queued and active Takumi and resvg renders. The queue waits for a canceled worker to exit and uses idle workers first. [#856](https://github.com/nuxt-modules/og-image/pull/856), [#863](https://github.com/nuxt-modules/og-image/pull/863), [#867](https://github.com/nuxt-modules/og-image/pull/867), [#876](https://github.com/nuxt-modules/og-image/pull/876)
- Takumi keeps rendering when several fonts fail to load. [#864](https://github.com/nuxt-modules/og-image/pull/864)
- Satori debug renders keep their own warnings and return the SVG on both Cloudflare Workers module registries. [#865](https://github.com/nuxt-modules/og-image/pull/865), [#873](https://github.com/nuxt-modules/og-image/pull/873)
- Raw cache entries with BigInt values keep the byte limit. [#872](https://github.com/nuxt-modules/og-image/pull/872)
- PNG prerenders are faster. resvg skips system font scans when no text needs them and uses two workers on machines with several CPUs. [#862](https://github.com/nuxt-modules/og-image/pull/862), [#874](https://github.com/nuxt-modules/og-image/pull/874), [#875](https://github.com/nuxt-modules/og-image/pull/875)
- A cache hit uses one storage read on drivers that support it. [#871](https://github.com/nuxt-modules/og-image/pull/871)

Thanks [@danielroe](https://github.com/danielroe) for the Nuxt 5 runtime and HarfBuzz fixes.

## 7.4.0

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.3.1...v7.4.0)

### Changes

- An image set with `url` no longer gets the default `width` 1200 and `height` 600 tags. Pass `width` and `height` if you want those tags. [#843](https://github.com/nuxt-modules/og-image/pull/843)
- The `og:image:type` tag now uses a MIME type from the file extension. An unknown type omits the tag. Before, URLs such as `/img/abc123?w=1200` gave `image/abc123`. [#843](https://github.com/nuxt-modules/og-image/pull/843)
- Error responses and resolver redirects are no longer sent with `immutable` cache headers. A CDN no longer keeps a failed render for the full TTL. [#841](https://github.com/nuxt-modules/og-image/pull/841)
- When the preset cannot run sharp, a Satori JPEG request now renders as PNG at runtime instead of a 500. The `og:image:type` tag still says `image/jpeg` for these URLs. [#848](https://github.com/nuxt-modules/og-image/pull/848)
- Nuxt Fonts is detected when another module installs it, such as `@nuxt/ui`. [#839](https://github.com/nuxt-modules/og-image/pull/839)
- Nuxt plugins have names in traces. [#837](https://github.com/nuxt-modules/og-image/pull/837), [#850](https://github.com/nuxt-modules/og-image/pull/850)
- Docs examples and version floors match the source. [#842](https://github.com/nuxt-modules/og-image/pull/842), [#846](https://github.com/nuxt-modules/og-image/pull/846)

Thanks [@lutejka](https://github.com/lutejka) for the plugin names in traces.

## 7.3.1

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.3.0...v7.3.1)

### Changes

- Validate per-image `colorScheme` and global `colorPreference` values for browser screenshots. Unsupported values now log a warning and fall back instead of failing the request, and browser screenshot build cache keys now include the resolved color scheme so theme changes invalidate cached screenshots. [#829](https://github.com/nuxt-modules/og-image/pull/829)

Thanks [@tberk](https://github.com/tberk) for the browser screenshot color scheme validation and build cache fix.

## 7.3.0

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.2.1...v7.3.0)

### Changes

- If your server cannot fetch its own public fonts, set `ogImage.bundleFonts` to `true`. Satori and Takumi can read local fonts bundled at build time. On Vercel Edge, these fonts count toward the compressed function size limit. [#825](https://github.com/nuxt-modules/og-image/pull/825)
- Use the configured `app.cdnURL` for runtime fonts resolved at build time. If the CDN returns HTML, the module tries its other font sources. [#827](https://github.com/nuxt-modules/og-image/pull/827)
- Fix Satori startup on Vercel Edge by deduplicating identical HarfBuzz WASM callbacks. [#826](https://github.com/nuxt-modules/og-image/pull/826)
- Apply `colorScheme` and `colorPreference` to browser screenshots. [#820](https://github.com/nuxt-modules/og-image/pull/820)
- Allow newer Satori releases in the supported peer range. [#819](https://github.com/nuxt-modules/og-image/pull/819)
- Add types for the documented `nuxt-og-image:takumi:nodes` Nitro hook. [#821](https://github.com/nuxt-modules/og-image/pull/821)
- Skip the production debug warning during `nuxt prepare`. [#822](https://github.com/nuxt-modules/og-image/pull/822)

Thanks [@tberk](https://github.com/tberk) for the browser, Satori compatibility, Takumi hook, and debug fixes.

## 7.2.1

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.2.0...v7.2.1)

### Changes

- Cache the route-rule matcher across requests, read H3 v2 response status codes cleanly, and skip automatic OG image work on error pages while keeping explicit `defineOgImage()` calls in `error.vue`. [#816](https://github.com/nuxt-modules/og-image/pull/816)
- Remove the regex lookbehind in URL option decoding so Safari below 16.4 (iOS 15 and older iPadOS) no longer throws a `SyntaxError` during page hydration. Thanks [@aaziztemel](https://github.com/aaziztemel). [#807](https://github.com/nuxt-modules/og-image/pull/807)
- Keep static `/_og/s/` OG image prerendering enabled when `security.strict` is `true` (including `zeroRuntime: true`), with no `NUXT_APP_SECRET` needed at build time. Add `'/_og/s/'` to `nitro.prerender.ignore` if you want prerendered pages to emit signed `/_og/d/` URLs instead. [#814](https://github.com/nuxt-modules/og-image/pull/814)
- Leave page query parameters out of template OG image URLs so tracking params like `?utm_source=` stop splitting CDN caches and triggering redundant renders. Hash-mode `/_og/s/o_*.png` filenames change once on rebuild. `defineOgImageScreenshot()` still keeps page query parameters and now forwards them to the browser renderer. Thanks [@danielroe](https://github.com/danielroe). [#809](https://github.com/nuxt-modules/og-image/pull/809), [#812](https://github.com/nuxt-modules/og-image/pull/812)
- Render `useSeoMeta()` title and description in hash-mode prerendered images even when `defineOgImage()` props are empty, and stop plain `useHead({ title })` from overriding `useSeoMeta()` titles in prerendered or DevTools payloads. Thanks [@danielroe](https://github.com/danielroe). [#810](https://github.com/nuxt-modules/og-image/pull/810), [#813](https://github.com/nuxt-modules/og-image/pull/813)

## 7.2.0

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.1.1...v7.2.0)

### Changes

- Set the new `video` option to render a Takumi template's CSS animations to an MP4. Pages get `og:video` tags, which Messages on iOS and macOS plays in link previews. Rendering needs `ffmpeg` on the server or at build time, so edge runtimes need prerendered pages. Runtime videos need URL signing, which is on by default. Prototype by [@onmax](https://github.com/onmax). [#802](https://github.com/nuxt-modules/og-image/pull/802)
- Runtime cache keys now include the image extension, so each cached image renders once more after you upgrade. [#802](https://github.com/nuxt-modules/og-image/pull/802)
- Keep template images served by Nitro server routes in prerendered OG images. [#803](https://github.com/nuxt-modules/og-image/pull/803)
- In dev, refresh component props and hashes after you edit an OG component. Component changes in a Nuxt 4 `app/` directory and on Windows now trigger updates. Thanks [@sawa-ko](https://github.com/sawa-ko). [#801](https://github.com/nuxt-modules/og-image/pull/801)

## 7.1.1

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.1.0...v7.1.1)

### Changes

- Let Nuxt select Nitro 2 or 3. Strict installs can use Nitro 2.13.4, and the Nuxt peer accepts Nuxt 5.0.0 prereleases. [#799](https://github.com/nuxt-modules/og-image/pull/799)
- Escape apostrophes in runtime OG Image URLs and keep punctuation in prop names intact. Existing signed URLs with raw apostrophes still work. [#798](https://github.com/nuxt-modules/og-image/pull/798)

## 7.1.0

[Compare changes](https://github.com/nuxt-modules/og-image/compare/v7.0.7...v7.1.0)

### Upgrade

If you pin Takumi below 2.19, install `@takumi-rs/core@^2.19.0` or `@takumi-rs/wasm@^2.19.0` for your renderer before upgrading OG Image. The renderer now requires Takumi’s `prepare()` API. Takumi loads only the font subsets used by the image text. [#778](https://github.com/nuxt-modules/og-image/pull/778)

If your project pins `@unhead/vue` directly, update it to 3.5.0 or later in the 3.x series. [#796](https://github.com/nuxt-modules/og-image/pull/796)

### Changes

- Use `nuxt-og-image/content/valibot` when your Nuxt Content collections use Valibot. [#794](https://github.com/nuxt-modules/og-image/pull/794)
- Preserve server-rendered image tags during hydration. [#792](https://github.com/nuxt-modules/og-image/pull/792)
- Keep the dev server running when OG components introduce new font weights or families. [#795](https://github.com/nuxt-modules/og-image/pull/795)
- Preprocess styles in OG components and read font sources without format hints. [#785](https://github.com/nuxt-modules/og-image/pull/785), [#790](https://github.com/nuxt-modules/og-image/pull/790)
- Restore DevTools previews and use KV storage mounts on Nitro 3. [#789](https://github.com/nuxt-modules/og-image/pull/789), [#784](https://github.com/nuxt-modules/og-image/pull/784)
- Reuse signing keys while preserving existing OG Image secrets and signed URLs. [#793](https://github.com/nuxt-modules/og-image/pull/793)
- Require Site Config 5.0.4 or later in the 5.x series.

## v6.9.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.9.0...main)

### 🩹 Fixes

- Hash static og paths holding reserved characters ([#695](https://github.com/nuxt-modules/og-image/pull/695))
- Require explicit opt-in for page screenshots ([#697](https://github.com/nuxt-modules/og-image/pull/697))

### 🏡 Chore

- Bump ([422f588f](https://github.com/nuxt-modules/og-image/commit/422f588f))

### ✅ Tests

- Enable screenshots in the hash-mode fixture ([#701](https://github.com/nuxt-modules/og-image/pull/701))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.8.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.8.0...main)

### 🚀 Enhancements

- **nitro:** Expose getOgImageUrl for server handlers ([#691](https://github.com/nuxt-modules/og-image/pull/691))

### 🩹 Fixes

- **satori:** Require satori 0.33.5 or later ([#692](https://github.com/nuxt-modules/og-image/pull/692))
- **sharp:** Require sharp 0.35.4 or later ([#694](https://github.com/nuxt-modules/og-image/pull/694))

### 🏡 Chore

- Bump ([1f7f6f40](https://github.com/nuxt-modules/og-image/commit/1f7f6f40))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.7.8...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.8...main)

### 🚀 Enhancements

- Option to disable automatic twitter tags ([#681](https://github.com/nuxt-modules/og-image/pull/681))

### 🔥 Performance

- Let the bundler filter the build plugins ([#676](https://github.com/nuxt-modules/og-image/pull/676))

### 🩹 Fixes

- **devtools:** Replace `__dirname` with `import.meta.url` in layer config ([#674](https://github.com/nuxt-modules/og-image/pull/674))
- **fonts:** Keep subset family names stable across renders ([#682](https://github.com/nuxt-modules/og-image/pull/682))
- Do not set headers on a finished response ([#685](https://github.com/nuxt-modules/og-image/pull/685))

### 🏡 Chore

- **lint:** Adopt shared eslint base config ([#675](https://github.com/nuxt-modules/og-image/pull/675))
- Bump ([e5e7a7a1](https://github.com/nuxt-modules/og-image/commit/e5e7a7a1))
- **ci:** Report edge startup benchmarks on pull requests ([#686](https://github.com/nuxt-modules/og-image/pull/686))
- **ci:** Benchmark the merged pull request checkout ([#687](https://github.com/nuxt-modules/og-image/pull/687))
- **ci:** Match benchmark comments to package size reports ([#689](https://github.com/nuxt-modules/og-image/pull/689))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Yves-riot <yves@tryriot.com>
- Daniel Roe ([@danielroe](https://github.com/danielroe))

## v6.7.7...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.7...main)

### 🩹 Fixes

- Encode asterisks in OG image URLs ([#672](https://github.com/nuxt-modules/og-image/pull/672))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.7.6...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.6...main)

### 🚀 Enhancements

- **ci:** Add package size reporting ([#655](https://github.com/nuxt-modules/og-image/pull/655))

### 🩹 Fixes

- Use Nitro 3 internal fetch bridge ([#656](https://github.com/nuxt-modules/og-image/pull/656))
- **types:** Require Nitro runtime config secret ([#668](https://github.com/nuxt-modules/og-image/pull/668))
- Reuse Nuxt Fonts assets for Satori and Takumi ([#664](https://github.com/nuxt-modules/og-image/pull/664))
- **devtools:** Send refresh broadcasts as events ([#671](https://github.com/nuxt-modules/og-image/pull/671))

### 🏡 Chore

- Adopt nuxtseo-shared 5.3.11 ([#661](https://github.com/nuxt-modules/og-image/pull/661))
- Bump ([d000ae71](https://github.com/nuxt-modules/og-image/commit/d000ae71))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.7.5...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.5...main)

### 🩹 Fixes

- **docs:** Remove redirected compatibility route ([67a6ece7](https://github.com/nuxt-modules/og-image/commit/67a6ece7))
- Isolate worker render failures under concurrent prerendering ([#652](https://github.com/nuxt-modules/og-image/pull/652))
- Support Nitro 3 runtime imports ([#653](https://github.com/nuxt-modules/og-image/pull/653))
- **fonts:** Suppress Takumi fallback warning ([#654](https://github.com/nuxt-modules/og-image/pull/654))

### 🏡 Chore

- Trim runtime dependency footprint ([#639](https://github.com/nuxt-modules/og-image/pull/639))
- Broken lock ([63692b19](https://github.com/nuxt-modules/og-image/commit/63692b19))
- Bump deps ([82e97e85](https://github.com/nuxt-modules/og-image/commit/82e97e85))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Matthias Amon <matthias@lupinum.com>

## v6.7.4...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.4...main)

### 🩹 Fixes

- Warn when secure signing is disabled ([3db1f129](https://github.com/nuxt-modules/og-image/commit/3db1f129))
- Clamp Lightning CSS integer infinity ([#644](https://github.com/nuxt-modules/og-image/pull/644))
- Remove obsolete extreme value clamp ([#647](https://github.com/nuxt-modules/og-image/pull/647))
- Wrap plugin entrypoints ([#650](https://github.com/nuxt-modules/og-image/pull/650))

### 🏡 Chore

- Code cleanup sweep ([#643](https://github.com/nuxt-modules/og-image/pull/643))
- Bump ([5af3de4a](https://github.com/nuxt-modules/og-image/commit/5af3de4a))
- Adopt nuxtseo-shared 5.3.4 APIs ([5fcfcfbb](https://github.com/nuxt-modules/og-image/commit/5fcfcfbb))
- Adopt nuxtseo-shared 5.3.4 APIs ([#646](https://github.com/nuxt-modules/og-image/pull/646))
- Bump ([5ab6d4cd](https://github.com/nuxt-modules/og-image/commit/5ab6d4cd))
- Types ([a3aa0a7a](https://github.com/nuxt-modules/og-image/commit/a3aa0a7a))
- Types ([cbcbdb9f](https://github.com/nuxt-modules/og-image/commit/cbcbdb9f))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.7.3...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.3...main)

### 🩹 Fixes

- Parse queries from event paths ([#642](https://github.com/nuxt-modules/og-image/pull/642))

### 🏡 Chore

- Bump deps ([5bd2bdb3](https://github.com/nuxt-modules/og-image/commit/5bd2bdb3))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.7.2...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.2...main)

### 🩹 Fixes

- Takumi v2 stable ([e9c55d28](https://github.com/nuxt-modules/og-image/commit/e9c55d28))
- Source island hash from Nuxt ([#641](https://github.com/nuxt-modules/og-image/pull/641))

### 📖 Documentation

- Content audit sweep (grammar, links, structure) ([#640](https://github.com/nuxt-modules/og-image/pull/640))

### 🏡 Chore

- Bump ([2e25076b](https://github.com/nuxt-modules/og-image/commit/2e25076b))
- Sync pnpm lockfile ([085d4dfc](https://github.com/nuxt-modules/og-image/commit/085d4dfc))
- Bump deps ([2c311a2a](https://github.com/nuxt-modules/og-image/commit/2c311a2a))
- Bump deps ([bd24d920](https://github.com/nuxt-modules/og-image/commit/bd24d920))
- Ts issue ([69ae0368](https://github.com/nuxt-modules/og-image/commit/69ae0368))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.7.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.7.0...main)

### 🩹 Fixes

- Support takumi v2 rc ([d74273de](https://github.com/nuxt-modules/og-image/commit/d74273de))

### 🏡 Chore

- Bump deps ([fe267f40](https://github.com/nuxt-modules/og-image/commit/fe267f40))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.6.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.6.0...main)

### 🚀 Enhancements

- Support Takumi v2 compatibility ([#635](https://github.com/nuxt-modules/og-image/pull/635))
- Sign og image urls by default ([#638](https://github.com/nuxt-modules/og-image/pull/638))

### 🩹 Fixes

- Point Takumi installs at v2 beta ([#636](https://github.com/nuxt-modules/og-image/pull/636))
- Prevent unauthenticated SSRF via font URL parameter ([#637](https://github.com/nuxt-modules/og-image/pull/637))

### 🏡 Chore

- **devtools:** Drop redundant shiki/carbon devDependencies ([#633](https://github.com/nuxt-modules/og-image/pull/633))
- Bump deps ([f194c9a8](https://github.com/nuxt-modules/og-image/commit/f194c9a8))
- Bump deps ([26183703](https://github.com/nuxt-modules/og-image/commit/26183703))
- Bump deps ([9290ad7d](https://github.com/nuxt-modules/og-image/commit/9290ad7d))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.5.1...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.5.1...main)

### 🩹 Fixes

- Block embedded-IPv4 IPv6 bypasses ([#624](https://github.com/nuxt-modules/og-image/pull/624))
- **content:** Declare zod as optional peer dependency ([#622](https://github.com/nuxt-modules/og-image/pull/622), [#625](https://github.com/nuxt-modules/og-image/pull/625))
- Resolve #og-image alias when no subpath is given ([#615](https://github.com/nuxt-modules/og-image/pull/615), [#617](https://github.com/nuxt-modules/og-image/pull/617))
- Skip renderer prompt in non-interactive environments ([#623](https://github.com/nuxt-modules/og-image/pull/623))
- Degrade gracefully when cache backend is unreachable ([#613](https://github.com/nuxt-modules/og-image/pull/613), [#619](https://github.com/nuxt-modules/og-image/pull/619))
- Skip runtime buffer cache during prerender ([#613](https://github.com/nuxt-modules/og-image/pull/613), [#626](https://github.com/nuxt-modules/og-image/pull/626))

### 🏡 Chore

- Bump ([c3610177](https://github.com/nuxt-modules/og-image/commit/c3610177))
- Bump ([f23a010a](https://github.com/nuxt-modules/og-image/commit/f23a010a))

### ✅ Tests

- Bump `setupTimeout` for public-sans-repro fixture ([#616](https://github.com/nuxt-modules/og-image/pull/616))
- Refresh takumi emoji snapshot after takumi-rs 1.5.x bump ([#620](https://github.com/nuxt-modules/og-image/pull/620))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Daniel Roe ([@danielroe](https://github.com/danielroe))

## v6.5.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.5.0...main)

### 🩹 Fixes

- Nuxt 4.4.6 island validation ([7a28d322](https://github.com/nuxt-modules/og-image/commit/7a28d322))

### 🏡 Chore

- Bump ([57bf33ee](https://github.com/nuxt-modules/og-image/commit/57bf33ee))
- Tests ([ec3c8901](https://github.com/nuxt-modules/og-image/commit/ec3c8901))
- Tests ([232ddd4e](https://github.com/nuxt-modules/og-image/commit/232ddd4e))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.4.11...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.4.11...main)

### 🚀 Enhancements

- **nuxt-ui:** Color mode aware token resolution via `data-theme` ([#598](https://github.com/nuxt-modules/og-image/pull/598))

### 🩹 Fixes

- **fonts:** Skip fontaine fallbacks ([aa33012c](https://github.com/nuxt-modules/og-image/commit/aa33012c))
- **takumi:** Treat single-entry variable fonts as axis-driven (defensive) ([#599](https://github.com/nuxt-modules/og-image/pull/599))
- **takumi:** Keep variable WOFF2 over per-weight static fallback ([#600](https://github.com/nuxt-modules/og-image/pull/600))

### 🏡 Chore

- Bump ([01efcf4e](https://github.com/nuxt-modules/og-image/commit/01efcf4e))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.4.9...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.4.9...main)

### 🩹 Fixes

- More helpful font warnings ([78ca997b](https://github.com/nuxt-modules/og-image/commit/78ca997b))
- Resolve Cloudflare runtime og image secret ([#596](https://github.com/nuxt-modules/og-image/pull/596))

### 🏡 Chore

- Bump ([2185ff08](https://github.com/nuxt-modules/og-image/commit/2185ff08))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.4.8...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.4.8...main)

### 🩹 Fixes

- Runtime secret override via NUXT_OG_IMAGE_SECRET ([#593](https://github.com/nuxt-modules/og-image/pull/593))
- **security:** Harden SSRF guard with redirect validation and IPv6 coverage ([#594](https://github.com/nuxt-modules/og-image/pull/594))
- Harden takumi WASM lock and expand Server-Timing instrumentation ([#592](https://github.com/nuxt-modules/og-image/pull/592))

### 🏡 Chore

- Lint ([334015c9](https://github.com/nuxt-modules/og-image/commit/334015c9))
- Add hookable types explicitly ([#588](https://github.com/nuxt-modules/og-image/pull/588))
- Bump ([0fa3badb](https://github.com/nuxt-modules/og-image/commit/0fa3badb))
- CI ([8a0be5b8](https://github.com/nuxt-modules/og-image/commit/8a0be5b8))
- CI ([294e39d6](https://github.com/nuxt-modules/og-image/commit/294e39d6))
- Broken test ([9a4ca09e](https://github.com/nuxt-modules/og-image/commit/9a4ca09e))

### ✅ Tests

- Bump e2e hook timeout to 240s ([#590](https://github.com/nuxt-modules/og-image/pull/590))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Daniel Roe ([@danielroe](https://github.com/danielroe))

## v6.4.7...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.4.7...main)

### 🩹 Fixes

- **takumi:** Restore non-latin glyph support regressed in v6.2.0 ([#587](https://github.com/nuxt-modules/og-image/pull/587))

### 🏡 Chore

- Bump deps ([e7e115b4](https://github.com/nuxt-modules/og-image/commit/e7e115b4))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.4.4...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.4.4...main)

### 🩹 Fixes

- **takumi:** Serialize WASM calls ([#583](https://github.com/nuxt-modules/og-image/pull/583))

### 🏡 Chore

- Bump deps ([0509eb75](https://github.com/nuxt-modules/og-image/commit/0509eb75))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.4.2...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.4.2...main)

### 🩹 Fixes

- Dispose prior og:image head entry on client navigation ([d709ecf1](https://github.com/nuxt-modules/og-image/commit/d709ecf1))
- Add image fetch timeouts and Server-Timing instrumentation ([#581](https://github.com/nuxt-modules/og-image/pull/581))

### 🏡 Chore

- Bump deps ([62671921](https://github.com/nuxt-modules/og-image/commit/62671921))
- Sync tests ([53364387](https://github.com/nuxt-modules/og-image/commit/53364387))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.10...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.10...main)

### 🚀 Enhancements

- Add `/_og/r/<path>` resolver endpoint ([#572](https://github.com/nuxt-modules/og-image/pull/572))

### 🩹 Fixes

- Avoid leaking useHead title into og:image URL ([#573](https://github.com/nuxt-modules/og-image/pull/573), [#574](https://github.com/nuxt-modules/og-image/pull/574))

### 🏡 Chore

- Bump deps ([39a558d7](https://github.com/nuxt-modules/og-image/commit/39a558d7))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.9...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.9...main)

### 🏡 Chore

- Bump deps ([72f3540d](https://github.com/nuxt-modules/og-image/commit/72f3540d))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.8...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.8...main)

### 🩹 Fixes

- Fallback to internal handler when font origin is unreachable ([#566](https://github.com/nuxt-modules/og-image/pull/566))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.7...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.7...main)

### 🩹 Fixes

- Resolve :style object literal bindings to inline CSS ([#562](https://github.com/nuxt-modules/og-image/pull/562))
- Misc cache improvements ([#564](https://github.com/nuxt-modules/og-image/pull/564))

### 🏡 Chore

- Takumi v1 ([cdf161b3](https://github.com/nuxt-modules/og-image/commit/cdf161b3))
- **test:** Update takumi wasm import for new package structure ([#565](https://github.com/nuxt-modules/og-image/pull/565))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.6...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.6...main)

### 🩹 Fixes

- **prerender:** Compat issue with html validator ([51aa00d3](https://github.com/nuxt-modules/og-image/commit/51aa00d3))

### 🏡 Chore

- Wrong copy ([70eab6f5](https://github.com/nuxt-modules/og-image/commit/70eab6f5))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.5...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.5...main)

### 🩹 Fixes

- **prerender:** Edge cases in option caching ([93ab1c67](https://github.com/nuxt-modules/og-image/commit/93ab1c67))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.4...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.4...main)

### 🩹 Fixes

- **prerender:** Sign dynamic URLs in strict mode and handle orphan hashes ([#560](https://github.com/nuxt-modules/og-image/pull/560))

### 🏡 Chore

- Sync ([4529b9e7](https://github.com/nuxt-modules/og-image/commit/4529b9e7))
- Broken i18n fixture ([c96607be](https://github.com/nuxt-modules/og-image/commit/c96607be))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.3...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.3...main)

### 🩹 Fixes

- Add missing nitro presets to compatibility map ([#559](https://github.com/nuxt-modules/og-image/pull/559))

### 🏡 Chore

- Sync ([e2dcc301](https://github.com/nuxt-modules/og-image/commit/e2dcc301))
- Sync ([bd3b422f](https://github.com/nuxt-modules/og-image/commit/bd3b422f))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.3.2...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.2...main)

### 🩹 Fixes

- Expand variable font weights for all renderers ([#549](https://github.com/nuxt-modules/og-image/pull/549))
- Fall back across unicode-range font subsets for CJK rendering ([#554](https://github.com/nuxt-modules/og-image/pull/554))
- Auto-inject title and description from useSeoMeta into OG image props ([b4290b37](https://github.com/nuxt-modules/og-image/commit/b4290b37))
- Remove eager prerender path write to prevent stale URL race ([f17c7f94](https://github.com/nuxt-modules/og-image/commit/f17c7f94))
- Import injectHead from nuxt/app instead of @unhead/vue ([6d6d74d3](https://github.com/nuxt-modules/og-image/commit/6d6d74d3))
- Capture runtime config eagerly for lazy meta callback ([5e7a687a](https://github.com/nuxt-modules/og-image/commit/5e7a687a))
- Use Takumi `no-bundler` path so binary not included when `zeroRuntime: true` ([#556](https://github.com/nuxt-modules/og-image/pull/556))
- Auto-inject title and description from useSeoMeta into OG image props ([#555](https://github.com/nuxt-modules/og-image/pull/555))
- Move devtools-only deps to devDependencies ([0ea13015](https://github.com/nuxt-modules/og-image/commit/0ea13015))

### 🏡 Chore

- Bump ([0ebf894d](https://github.com/nuxt-modules/og-image/commit/0ebf894d))
- Bump ([7ae2246b](https://github.com/nuxt-modules/og-image/commit/7ae2246b))
- Sync ([f9935be6](https://github.com/nuxt-modules/og-image/commit/f9935be6))
- Sync ([05da4f64](https://github.com/nuxt-modules/og-image/commit/05da4f64))

### ✅ Tests

- Add e2e tests for useSeoMeta auto-injection into OG image props ([60eac224](https://github.com/nuxt-modules/og-image/commit/60eac224))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Kane Wang ([@yeecord](https://github.com/yeecord))

## v6.3.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.3.0...main)

### 🩹 Fixes

- Prefer runtime config for secret ([651962d0](https://github.com/nuxt-modules/og-image/commit/651962d0))

### 🏡 Chore

- Bump ([8cf8dc3e](https://github.com/nuxt-modules/og-image/commit/8cf8dc3e))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.2.6...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.2.6...main)

### 🚀 Enhancements

- **security:** Add URL signing to prevent parameter tampering ([#546](https://github.com/nuxt-modules/og-image/pull/546))

### 🩹 Fixes

- **security:** Strict mode, deprecate `html` ([#545](https://github.com/nuxt-modules/og-image/pull/545))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.2.4...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.2.4...main)

### 🩹 Fixes

- Hydration-issue warning due to SSR generated DateTime value ([#535](https://github.com/nuxt-modules/og-image/pull/535))
- Sanitize component props ([#543](https://github.com/nuxt-modules/og-image/pull/543))
- Harden security defaults ([#540](https://github.com/nuxt-modules/og-image/pull/540))
- Whitelist component props to prevent cache key DoS ([#544](https://github.com/nuxt-modules/og-image/pull/544))

### 🏡 Chore

- Bump deps ([a8a65b66](https://github.com/nuxt-modules/og-image/commit/a8a65b66))
- Bump deps ([bcad7915](https://github.com/nuxt-modules/og-image/commit/bcad7915))
- Artifact ([284540a7](https://github.com/nuxt-modules/og-image/commit/284540a7))
- Sync ([e7deb1f7](https://github.com/nuxt-modules/og-image/commit/e7deb1f7))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Loïs Bégué ([@khatastroffik](https://github.com/khatastroffik))

## v6.2.2...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.2.2...main)

### 🔥 Performance

- **devtools:** Drop json-editor-vue ([14a585b7](https://github.com/nuxt-modules/og-image/commit/14a585b7))

### 🩹 Fixes

- **cloudflare:** Detect legacy assets mode ([7f60a480](https://github.com/nuxt-modules/og-image/commit/7f60a480))

### 🏡 Chore

- Bump deps ([362cee2a](https://github.com/nuxt-modules/og-image/commit/362cee2a))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.2.1...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.2.1...main)

### 🏡 Chore

- Bump deps ([caf70605](https://github.com/nuxt-modules/og-image/commit/caf70605))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.2.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.2.0...main)

### 🩹 Fixes

- Missing compatibility config ([4541033c](https://github.com/nuxt-modules/og-image/commit/4541033c))
- **devtools:** Broken resolution ([57ac2647](https://github.com/nuxt-modules/og-image/commit/57ac2647))

### 🏡 Chore

- Label devtools layout ([ed041041](https://github.com/nuxt-modules/og-image/commit/ed041041))
- Bump deps ([41fa2371](https://github.com/nuxt-modules/og-image/commit/41fa2371))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.1.2...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.1.2...main)

### 🚀 Enhancements

- **content:** Add `defineOgImageSchema()` composable ([#520](https://github.com/nuxt-modules/og-image/pull/520))

### 🩹 Fixes

- Update pnpm-lock.yaml ([0784c378](https://github.com/nuxt-modules/og-image/commit/0784c378))
- Broken slash decoding in some cases ([6f8ac765](https://github.com/nuxt-modules/og-image/commit/6f8ac765))
- **client:** Resolve layer-devtools path via import.meta.resolve ([dd4e0578](https://github.com/nuxt-modules/og-image/commit/dd4e0578))
- **cloudflare:** Resolve fonts via localFetch when ASSETS binding unavailable ([#527](https://github.com/nuxt-modules/og-image/pull/527))
- B64 encode props with URL-sensitive characters ([#530](https://github.com/nuxt-modules/og-image/pull/530))
- Resolve CI issues ([f3e3045b](https://github.com/nuxt-modules/og-image/commit/f3e3045b))
- Use explicit imports mapping for #nuxtseo-shared ([08594505](https://github.com/nuxt-modules/og-image/commit/08594505))
- Use direct nuxtseo-shared/runtime imports, bump to ^0.3.0 ([31b1a991](https://github.com/nuxt-modules/og-image/commit/31b1a991))
- Resolve CI failures in lint, build, typecheck, and tests ([47e85d35](https://github.com/nuxt-modules/og-image/commit/47e85d35))
- Use dot-notation for ambiguous CalcTest component in type test ([3ba63fef](https://github.com/nuxt-modules/og-image/commit/3ba63fef))

### 💅 Refactors

- Migrate to nuxtseo-shared for shared utilities ([f909f014](https://github.com/nuxt-modules/og-image/commit/f909f014))
- **client:** Migrate devtools to nuxtseo-shared layer ([48c15483](https://github.com/nuxt-modules/og-image/commit/48c15483))
- Use published nuxtseo-layer-devtools package ([74393aa3](https://github.com/nuxt-modules/og-image/commit/74393aa3))
- Remove dead defensive prerender initialization ([3b0dae14](https://github.com/nuxt-modules/og-image/commit/3b0dae14))
- Use nuxtseo-shared subpath exports, bump to ^0.5.0 ([bd50740f](https://github.com/nuxt-modules/og-image/commit/bd50740f))
- Migrate to nuxtseo-shared ([#521](https://github.com/nuxt-modules/og-image/pull/521))

### 🏡 Chore

- Sync ([1f7cb2c4](https://github.com/nuxt-modules/og-image/commit/1f7cb2c4))
- Sync ([ca0fb5b0](https://github.com/nuxt-modules/og-image/commit/ca0fb5b0))
- Update lockfile ([162799b7](https://github.com/nuxt-modules/og-image/commit/162799b7))
- Bump nuxtseo-shared to ^0.2.0 ([ecf3d6b0](https://github.com/nuxt-modules/og-image/commit/ecf3d6b0))
- Bump nuxtseo-shared to ^0.4.0, revert runtime to #alias ([b368142f](https://github.com/nuxt-modules/og-image/commit/b368142f))
- Sync ([f173a2a7](https://github.com/nuxt-modules/og-image/commit/f173a2a7))
- Sync ([eb106f60](https://github.com/nuxt-modules/og-image/commit/eb106f60))
- Sync ([0f4b0f27](https://github.com/nuxt-modules/og-image/commit/0f4b0f27))
- Sync ([50f5e65e](https://github.com/nuxt-modules/og-image/commit/50f5e65e))
- Sync ([787a087e](https://github.com/nuxt-modules/og-image/commit/787a087e))
- Remove unrelated files from PR ([5f8ed2f2](https://github.com/nuxt-modules/og-image/commit/5f8ed2f2))
- Examples ([73c36536](https://github.com/nuxt-modules/og-image/commit/73c36536))
- Sync ([837a3e66](https://github.com/nuxt-modules/og-image/commit/837a3e66))
- Sync ([2d63ada7](https://github.com/nuxt-modules/og-image/commit/2d63ada7))

### ✅ Tests

- Update cloudflare-takumi snapshots after template redesign ([66c2a80a](https://github.com/nuxt-modules/og-image/commit/66c2a80a))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.1.1...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.1.1...main)

### 🩹 Fixes

- Auto-detect NuxtHub KV for cache storage ([#517](https://github.com/nuxt-modules/og-image/pull/517))
- **tw4:** Use safe module resolution to prevent throws for unresolvable plugins ([#519](https://github.com/nuxt-modules/og-image/pull/519))

### 🏡 Chore

- Sync ([7019fa01](https://github.com/nuxt-modules/og-image/commit/7019fa01))
- Sync ([46d07288](https://github.com/nuxt-modules/og-image/commit/46d07288))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.1.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.1.0...main)

### 🩹 Fixes

- Add missing option keys to URL encoding and prop separation ([#516](https://github.com/nuxt-modules/og-image/pull/516))
- Defer x-nitro-prerender header to prevent stale hash URLs during prerender ([#514](https://github.com/nuxt-modules/og-image/pull/514))
- Base64-encode non-ASCII values in URL path params ([#515](https://github.com/nuxt-modules/og-image/pull/515))

### 🏡 Chore

- Lint ([26863d01](https://github.com/nuxt-modules/og-image/commit/26863d01))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.0.7...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.7...main)

### 🚀 Enhancements

- **devtools:** Add production preview toggle ([#509](https://github.com/nuxt-modules/og-image/pull/509))
- **cli:** Add `create` and `switch` commands with DX improvements ([#508](https://github.com/nuxt-modules/og-image/pull/508))
- **devtools:** Add component creation from empty state ([#510](https://github.com/nuxt-modules/og-image/pull/510))

### 🩹 Fixes

- **encoding:** Avoid pre decoded params to be truncated ([#504](https://github.com/nuxt-modules/og-image/pull/504))
- **fonts:** Detect font families from script setup computed properties ([#507](https://github.com/nuxt-modules/og-image/pull/507))
- **devtools:** Use actual content width for preview scaling ([#506](https://github.com/nuxt-modules/og-image/pull/506))
- Recover from v5 defineOgImage syntax ([1e882060](https://github.com/nuxt-modules/og-image/commit/1e882060))

### 🏡 Chore

- Bump ([f9725ffd](https://github.com/nuxt-modules/og-image/commit/f9725ffd))
- Lint ([9bcb8358](https://github.com/nuxt-modules/og-image/commit/9bcb8358))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))
- Baptiste Leproux ([@larbish](https://github.com/larbish))

## v6.0.6...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.6...main)

### 🩹 Fixes

- Broken windows path resolutions ([dd1ae90b](https://github.com/nuxt-modules/og-image/commit/dd1ae90b))

### 🏡 Chore

- Bump ([923c9f83](https://github.com/nuxt-modules/og-image/commit/923c9f83))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.0.5...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.5...main)

### 🩹 Fixes

- Prevent crash when defineOgImage runs client-side during layout transitions ([#502](https://github.com/nuxt-modules/og-image/pull/502))
- **takumi:** Use real font family names for correct font-weight matching ([#503](https://github.com/nuxt-modules/og-image/pull/503))

### 🏡 Chore

- Bump deps ([06f54419](https://github.com/nuxt-modules/og-image/commit/06f54419))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.0.4...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.4...main)

### 🏡 Chore

- Broken mock still ([1f93bf7f](https://github.com/nuxt-modules/og-image/commit/1f93bf7f))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.0.3...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.3...main)

### 🩹 Fixes

- Don't mock null bindings ([c46560be](https://github.com/nuxt-modules/og-image/commit/c46560be))

### 🏡 Chore

- Bump ([47f57f51](https://github.com/nuxt-modules/og-image/commit/47f57f51))

### ❤️ Contributors

- Harlan Wilton <harlan@harlanzw.com>

## v6.0.2...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.2...main)

### 🩹 Fixes

- Normalize font casing ([61f8fb36](https://github.com/nuxt-modules/og-image/commit/61f8fb36))
- Svg dimensions not properly resolving in runtime instances ([4a5c8324](https://github.com/nuxt-modules/og-image/commit/4a5c8324))
- Resolve lint errors for CI ([aac48d30](https://github.com/nuxt-modules/og-image/commit/aac48d30))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.0.1...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.1...main)

### 🩹 Fixes

- **takumi:** Broken font weight matching ([3f0c5eaa](https://github.com/nuxt-modules/og-image/commit/3f0c5eaa))
- **migration:** Broken warning ([d87d88a1](https://github.com/nuxt-modules/og-image/commit/d87d88a1))
- **takumi:** Html -> nodes attr ordering ([35ea6145](https://github.com/nuxt-modules/og-image/commit/35ea6145))
- **satori:** Better css var matching ([251f1ee4](https://github.com/nuxt-modules/og-image/commit/251f1ee4))
- **satori:** Infer SVG dimensions from parent ([94ef0abc](https://github.com/nuxt-modules/og-image/commit/94ef0abc))

### 💅 Refactors

- Drop `sanitizeTakumiStyles` ([#498](https://github.com/nuxt-modules/og-image/pull/498))
- Runtime font loading unify ([4c87a57c](https://github.com/nuxt-modules/og-image/commit/4c87a57c))

### 🏡 Chore

- Re-do test infastructure ([704a6d4d](https://github.com/nuxt-modules/og-image/commit/704a6d4d))
- Sync ([9d98db9c](https://github.com/nuxt-modules/og-image/commit/9d98db9c))
- Test ([1d4f49ce](https://github.com/nuxt-modules/og-image/commit/1d4f49ce))
- Sync ([5762d157](https://github.com/nuxt-modules/og-image/commit/5762d157))
- Sync ([8ba3de55](https://github.com/nuxt-modules/og-image/commit/8ba3de55))
- Sync ([fb35f0f9](https://github.com/nuxt-modules/og-image/commit/fb35f0f9))
- CI ([127df981](https://github.com/nuxt-modules/og-image/commit/127df981))
- CI ([04b106b6](https://github.com/nuxt-modules/og-image/commit/04b106b6))

### ❤️ Contributors

- Harlan Wilton <harlan@harlanzw.com>
- Kane Wang <kane@yeecord.com>

## v6.0.0...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.0...main)

### 🚀 Enhancements

- Add `defineOgImageUrl` composable for pre-prepared images ([acff3941](https://github.com/nuxt-modules/og-image/commit/acff3941))

### 🩹 Fixes

- Support node cluster ([e5c2571c](https://github.com/nuxt-modules/og-image/commit/e5c2571c))
- Add defineOgImageUrl to tree-shake plugin, fix mock type and doc anchor ([c1a85a56](https://github.com/nuxt-modules/og-image/commit/c1a85a56))
- Lint error in defineOgImageUrl docs ([da9dc452](https://github.com/nuxt-modules/og-image/commit/da9dc452))
- Use element loc instead of child loc in ultrahtml SFC parser ([d5cd4f95](https://github.com/nuxt-modules/og-image/commit/d5cd4f95))
- **migration:** `defineOgImage({ url })` -> `useSeoMeta` ([#496](https://github.com/nuxt-modules/og-image/pull/496))

### 💅 Refactors

- Drop defineOgImageUrl, use useSeoMeta for pre-prepared images ([ccbaa48f](https://github.com/nuxt-modules/og-image/commit/ccbaa48f))
- Replace HTML template regex with ultrahtml AST in CLI migration ([32a49eeb](https://github.com/nuxt-modules/og-image/commit/32a49eeb))
- Use ultrahtml for SFC block extraction, remove last regex parsers ([15b7b998](https://github.com/nuxt-modules/og-image/commit/15b7b998))

### 🏡 Chore

- Remove beta flag ([c6d8e981](https://github.com/nuxt-modules/og-image/commit/c6d8e981))
- Bump deps ([350bc579](https://github.com/nuxt-modules/og-image/commit/350bc579))
- Bump deps ([499500e3](https://github.com/nuxt-modules/og-image/commit/499500e3))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

## v6.0.0-beta.48...main

[compare changes](https://github.com/nuxt-modules/og-image/compare/v6.0.0-beta.48...main)

### 🩹 Fixes

- Support .webp with takumi ([5f5700a3](https://github.com/nuxt-modules/og-image/commit/5f5700a3))
- Cli v6 migration gaps ([70a4987c](https://github.com/nuxt-modules/og-image/commit/70a4987c))
- **takumi:** Warn on missing css vars ([a0a2fec2](https://github.com/nuxt-modules/og-image/commit/a0a2fec2))
- Skip community templates from renderer selection ([f9d18ea6](https://github.com/nuxt-modules/og-image/commit/f9d18ea6))

### 🏡 Chore

- Bump deps ([6b896dd9](https://github.com/nuxt-modules/og-image/commit/6b896dd9))
- Tutorial test ([5d9e5e06](https://github.com/nuxt-modules/og-image/commit/5d9e5e06))
- Sync ([a5e465df](https://github.com/nuxt-modules/og-image/commit/a5e465df))

### ❤️ Contributors

- Harlan Wilton ([@harlan-zw](https://github.com/harlan-zw))

