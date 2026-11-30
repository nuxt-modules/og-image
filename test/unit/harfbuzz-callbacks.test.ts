import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it, vi } from 'vitest'
import { createHarfBuzzCallbackModule, prepareHarfBuzzCallbacks } from '../../src/build/harfbuzz'

describe('harfBuzz callback modules', () => {
  it.each([
    ['vi', [42], undefined],
    ['iiiii', [1, 2, 3, 4], 17],
    ['viiiffi', [1, 2, 3, 1.5, 2.5, 4], undefined],
    ['ippip', [1, 2, 3, 4], 17],
  ] as const)('forwards %s arguments and its return value', async (signature, args, result) => {
    const callback = vi.fn(() => result)
    const module = await WebAssembly.compile(createHarfBuzzCallbackModule(signature))
    const instance = new WebAssembly.Instance(module, { e: { f: callback } })
    const call = instance.exports.f as (...args: number[]) => number | undefined
    expect(call(...args)).toBe(result)
    expect(callback).toHaveBeenCalledWith(...args)
  })

  it('loads equivalent callback signatures in a runtime that rejects duplicate WASM assets', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'og-image-harfbuzz-'))
    try {
      const adapter = join(dir, 'adapter.js')
      const entry = join(dir, 'callbacks.mjs')
      await writeFile(adapter, `
        addFunction(() => 0, 'iiiii')
        addFunction(() => 0, 'ippip')
        addFunction(() => {}, 'vi')
      `)
      await writeFile(entry, await prepareHarfBuzzCallbacks(adapter, dir))

      const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
        import { readFileSync } from 'node:fs'
        import { registerHooks } from 'node:module'
        import { pathToFileURL } from 'node:url'

        const binaries = new Set()
        registerHooks({
          load(url, context, nextLoad) {
            if (!url.endsWith('.wasm?module'))
              return nextLoad(url, context)
            const bytes = readFileSync(new URL(url))
            const key = bytes.toString('hex')
            if (binaries.has(key))
              throw new Error('Duplicate WASM asset')
            binaries.add(key)
            return {
              format: 'module',
              shortCircuit: true,
              source: 'export default new WebAssembly.Module(Uint8Array.of(' + bytes.join(',') + '))',
            }
          },
        })

        const { default: callbacks } = await import(pathToFileURL(process.argv[1]).href)
        const results = ['iiiii', 'ippip'].map(signature => {
          const instance = new WebAssembly.Instance(callbacks[signature], { e: { f: (a, b, c, d) => a + b + c + d } })
          return instance.exports.f(1, 2, 3, 4)
        })
        let received
        const notify = new WebAssembly.Instance(callbacks.vi, { e: { f: value => { received = value } } })
        notify.exports.f(42)
        console.log(JSON.stringify({ results, received }))
      `, entry])
      expect(JSON.parse(stdout)).toEqual({ results: [10, 10], received: 42 })
    }
    finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
