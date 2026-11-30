import { createResolver } from '@nuxt/kit'
import { exec } from 'tinyexec'
import { describe, expect, it } from 'vitest'
import { setupImageSnapshots, SNAPSHOT_STRICT } from '../utils'

const { resolve } = createResolver(import.meta.url)
const fixtureDir = resolve('../fixtures/vercel-fonts')

setupImageSnapshots(SNAPSHOT_STRICT)

describe('bundled runtime fonts', () => {
  it.each([
    { preset: 'vercel', setting: 'unset', status: 200 },
    { preset: 'vercel', setting: 'off', status: 500 },
    { preset: 'node-listener', setting: 'on', status: 200 },
    { preset: 'node-listener', setting: 'unset', status: 500 },
  ])('honors bundleFonts on $preset when $setting', async ({ preset, setting, status }) => {
    const build = await exec('nuxt', ['build', fixtureDir], {
      nodeOptions: {
        env: { ...process.env, NITRO_PRESET: preset, NUXT_TEST_BUNDLE_FONTS: setting },
      },
    })
    expect(build.exitCode, build.stderr).toBe(0)

    // Run the function without a static asset server.
    const entry = preset === 'vercel' ? './.output/vercel/functions/__fallback.func/index.mjs' : './.output/server/index.mjs'
    const request = await exec(process.execPath, [resolve(fixtureDir, 'request-image.ts'), entry], {
      nodeOptions: { env: { ...process.env, NODE_ENV: 'production' } },
    })
    expect(request.exitCode, request.stderr).toBe(0)
    const result = JSON.parse(request.stdout.trim().split('\n').at(-1)!)
    expect(result.pathname).toContain('/preview/_og/d/')
    expect(result.status).toBe(status)
    expect(result.fontRequests.length > 0).toBe(status === 500)

    if (status === 200)
      expect(result.contentType).toContain('image/png')

    if (preset === 'vercel' && status === 200) {
      expect(Buffer.from(result.image, 'base64')).toMatchImageSnapshot({
        customSnapshotIdentifier: `${preset}-satori-bundled-font`,
      })
    }
  }, 120_000)
})
