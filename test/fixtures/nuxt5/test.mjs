import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { assertRouteRules } from './test-route-rules.ts'

const fixtureDir = import.meta.dirname
const imageSnapshotUrl = new URL('__snapshots__/og-image.png', import.meta.url)

async function assertImageSnapshot(imageBuffer) {
  if (process.env.UPDATE_OG_IMAGE_SNAPSHOT === 'true') {
    await mkdir(new URL('__snapshots__/', import.meta.url), { recursive: true })
    await writeFile(imageSnapshotUrl, imageBuffer)
    return
  }

  const actual = PNG.sync.read(imageBuffer)
  const expected = PNG.sync.read(await readFile(imageSnapshotUrl))
  assert.equal(actual.width, expected.width, 'Rendered OG image width changed')
  assert.equal(actual.height, expected.height, 'Rendered OG image height changed')

  const mismatchedPixels = pixelmatch(actual.data, expected.data, null, actual.width, actual.height, {
    includeAA: false,
    threshold: 0.1,
  })
  const mismatchRatio = mismatchedPixels / (actual.width * actual.height)
  assert.ok(mismatchRatio <= 0.001, `Rendered OG image differs from its snapshot by ${(mismatchRatio * 100).toFixed(3)}%`)
}

async function run(command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: fixtureDir,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      const text = chunk.toString()
      output += text
      process.stdout.write(text)
    })
  }
  const [exitCode] = await once(child, 'exit')
  assert.equal(exitCode, 0, `${command} ${args.join(' ')} exited with code ${exitCode}`)
  return output
}

async function withServer(check) {
  const portServer = createServer()
  portServer.listen(0, '127.0.0.1')
  await once(portServer, 'listening')
  const port = portServer.address().port
  portServer.close()
  await once(portServer, 'close')

  const origin = `http://127.0.0.1:${port}`
  const server = spawn(process.execPath, ['.output/server/index.mjs'], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
    },
    stdio: 'inherit',
  })

  async function waitForServer() {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (server.exitCode !== null)
        throw new Error(`Nuxt 5 server exited with code ${server.exitCode}`)
      const response = await fetch(`${origin}/_og/debug.json`, {
        signal: AbortSignal.timeout(1_000),
      }).catch((error) => {
        // Timeouts and refused connections are expected until the child server is ready.
        if (error instanceof TypeError || error?.name === 'TimeoutError')
          return null
        throw error
      })
      if (response?.ok)
        return response
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error('Nuxt 5 server did not start')
  }

  try {
    const response = await waitForServer()
    await check(origin, response)
  }
  finally {
    server.kill()
    if (server.exitCode === null)
      await once(server, 'exit')
  }
}

async function main() {
  for (const objectCache of ['0', '1']) {
    const prepareOutput = await run('nuxt', ['prepare', 'no-renderer'], { NUXT_TEST_CACHE_OBJECT: objectCache })
    assert.doesNotMatch(prepareOutput, /"storage" option is deprecated/, 'Nuxt 5 prepare without renderers used deprecated storage configuration')
  }
  const buildOutput = await run('nuxt', ['build'])
  assert.doesNotMatch(buildOutput, /"storage" option is deprecated/, 'Nuxt 5 build used deprecated storage configuration')
  assert.doesNotMatch(buildOutput, /\[UNRESOLVED_IMPORT\]|Could not resolve ['"](?:nitropack\/runtime|h3)['"]/, 'Nuxt 5 build emitted a legacy Nitro import warning')
  assert.doesNotMatch(buildOutput, /NUXT_B7023.*static-fonts/, 'Nuxt 5 build lost the OG image font asset directory')

  const nitroManifest = JSON.parse(await readFile(new URL('.output/nitro.json', import.meta.url), 'utf8'))
  const moduleManifest = JSON.parse(await readFile(new URL('node_modules/nuxt-og-image/package.json', import.meta.url), 'utf8'))
  assert.match(nitroManifest.versions.nitro, /^3\./)

  await withServer(async (origin, response) => {
    await assertRouteRules(origin)
    const aliasBody = await (await fetch(`${origin}/api/runtime-alias?ignored=one`)).json()
    assert.match(aliasBody.url, /^https:\/\/og-image\.example\.com\//)
    assert.equal(aliasBody.url, aliasBody.nestedUrl)
    assert.equal(aliasBody.currentUrl, (await (await fetch(`${origin}/api/runtime-alias?ignored=two`)).json()).currentUrl)
    const body = await response.json()
    assert.equal(body.siteConfigUrl, 'https://og-image.example.com')
    assert.equal(body.runtimeConfig.version, moduleManifest.version)

    const pageResponse = await fetch(origin)
    assert.equal(pageResponse.status, 200)
    const html = await pageResponse.text()
    const imageUrl = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1]
    assert.ok(imageUrl, 'Rendered page is missing its og:image meta tag')
    assert.doesNotMatch(html, /<meta[^>]+name="twitter:/, 'Nuxt 5 emitted Twitter tags for the default OG image')

    const twitterPage = await fetch(`${origin}/?card=twitter`)
    assert.equal(twitterPage.status, 200)
    const twitterHtml = await twitterPage.text()
    const twitterImageUrl = twitterHtml.match(/<meta[^>]+name="twitter:image"[^>]+content="([^"]+)"/)?.[1]
    const twitterPageOgImageUrl = twitterHtml.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1]
    assert.ok(twitterImageUrl, 'A Twitter image key should render its Twitter image tag')
    assert.ok(twitterPageOgImageUrl, 'A Twitter image key should keep the Open Graph image')
    assert.notEqual(twitterImageUrl, twitterPageOgImageUrl)

    const parsedImageUrl = new URL(imageUrl)
    const resolverResponse = await fetch(`${origin}/_og/r/`, {
      redirect: 'manual',
    })
    assert.equal(resolverResponse.status, 302)
    assert.equal(resolverResponse.headers.get('location'), imageUrl)
    // The redirect target changes when the page changes, so caches must revalidate it.
    assert.doesNotMatch(resolverResponse.headers.get('cache-control') ?? '', /immutable/)
    assert.match(resolverResponse.headers.get('cache-control') ?? '', /s-maxage=\d+/)

    // Nitro 3 route rule headers apply after the handler, so they must not replace the error policy.
    for (const [path, status] of [
      ['/_og/d/o_abc123.png', 400],
      ['/_og/d/c_DoesNotExist.png', 500],
      ['/_og/r/_internal', 400],
    ]) {
      const errorResponse = await fetch(`${origin}${path}`, { redirect: 'manual' })
      assert.equal(errorResponse.status, status, `${path} status`)
      assert.equal(errorResponse.headers.get('cache-control'), 'no-store', `${path} must not be cacheable`)
    }

    const imageResponse = await fetch(`${origin}${parsedImageUrl.pathname}${parsedImageUrl.search}`, {
      headers: {
        'x-og-image-test': 'forwarded',
      },
    })
    assert.equal(imageResponse.status, 200)
    assert.equal(imageResponse.headers.get('content-type'), 'image/png')
    assert.equal(imageResponse.headers.get('cache-control'), 'public, max-age=259200, s-maxage=259200, immutable')
    const imageBuffer = Buffer.from(await imageResponse.arrayBuffer())
    assert.ok(imageBuffer.byteLength > 1_000, 'Rendered OG image is unexpectedly small')
    await assertImageSnapshot(imageBuffer)

    const cachedResponse = await fetch(`${origin}${parsedImageUrl.pathname}${parsedImageUrl.search}`, {
      headers: { 'x-og-image-test': 'forwarded' },
    })
    assert.equal(cachedResponse.status, 200)
    assert.equal(cachedResponse.headers.get('x-og-cache'), 'HIT')
    assert.deepEqual(Buffer.from(await cachedResponse.arrayBuffer()), imageBuffer)

    const satoriPage = await fetch(`${origin}/?renderer=satori`)
    const satoriHtml = await satoriPage.text()
    const satoriUrl = satoriHtml.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1]
    assert.ok(satoriUrl, 'Satori page is missing its og:image meta tag')
    const satoriResponse = await fetch(`${origin}${new URL(satoriUrl).pathname}`)
    assert.equal(satoriResponse.status, 200)
    assert.equal(satoriResponse.headers.get('content-type'), 'image/png')
    const satoriImage = PNG.sync.read(Buffer.from(await satoriResponse.arrayBuffer()))
    assert.equal(satoriImage.width, 1200)
    assert.equal(satoriImage.height, 600)
  })

  for (const includeTwitter of [true, false]) {
    await run('nuxt', ['build'], { NUXT_TEST_TWITTER_HOOK: String(includeTwitter) })
    await withServer(async (origin) => {
      const path = includeTwitter ? '/' : '/?card=twitter'
      const page = await fetch(new URL(path, origin))
      assert.equal(page.status, 200)
      const html = await page.text()
      assert.match(html, /<meta[^>]+property="og:image"/)
      assert.equal(/<meta[^>]+name="twitter:image"/.test(html), includeTwitter, `The runtime config hook should honor includeTwitter = ${includeTwitter}`)
    })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
