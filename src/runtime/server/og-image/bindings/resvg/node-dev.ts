import type { ResvgRenderOptions } from '@resvg/resvg-js'
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import { createWorkerQueue, parseWorkerTimeout } from '../worker-queue'

const workerCode = `
const { createRequire } = require('node:module')
const _require = createRequire(process.cwd() + '/')
const { parentPort } = require('node:worker_threads')
const { Resvg } = _require('@resvg/resvg-js')

parentPort.on('message', ({ id, svg, options }) => {
  try {
    const resvg = new Resvg(svg, options)
    const png = resvg.render().asPng()
    // Always slice to create a standard ArrayBuffer — native addon buffers
    // use external memory that can't be transferred via postMessage
    const ab = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)
    parentPort.postMessage({ _tag: 'response', id, payload: { _tag: 'success', png: ab } }, [ab])
  } catch (err) {
    parentPort.postMessage({ _tag: 'response', id, payload: { _tag: 'failure', error: err?.message || String(err) } })
  }
})
parentPort.postMessage({ _tag: 'ready' })
`

interface RenderMessage {
  id: number
  svg: string
  options?: ResvgRenderOptions
}

type RenderResponse
  = { _tag: 'success', png: ArrayBuffer }
    | { _tag: 'failure', error: string }

// Queue wait does not consume the per-render budget. Worker startup has its
// own bound so native addon load failures cannot leave prerendering hung.
const workerTimeout = parseWorkerTimeout(process.env.NUXT_OG_IMAGE_WORKER_TIMEOUT)
const workerQueue = createWorkerQueue<RenderMessage, RenderResponse>({
  concurrency: import.meta.prerender && availableParallelism() > 1 ? 2 : 1,
  createWorker: () => new Worker(workerCode, { eval: true }),
  executionTimeout: workerTimeout,
  startupTimeout: workerTimeout,
  label: 'resvg',
})

function renderPng(svg: string, options?: ResvgRenderOptions, signal?: AbortSignal): Promise<Buffer> {
  return workerQueue.enqueue(({ id }) => ({ id, svg, options }), signal).then((result) => {
    if (result._tag === 'failure')
      throw new Error(result.error)
    return Buffer.from(result.png)
  })
}

// Clean up worker on process exit — avoid SIGINT/SIGTERM signal handlers because
// they keep the event loop alive and prevent exit after prerendering completes.
// Use Symbol.for guard to prevent duplicate listeners on HMR re-imports.
const signalKey = Symbol.for('og-image:resvg-worker-cleanup')
if (!(globalThis as any)[signalKey]) {
  (globalThis as any)[signalKey] = true
  process.on('exit', workerQueue.shutdown)
}

// Satori normally outlines glyphs. Embedded SVG images can still contain live text.
const RE_FONT_DEPENDENT_ELEMENT = /<(?:[^<>\s/:]+:)?(?:text|image|feImage)\b/gi
const RE_ATTRIBUTE = /\s+([\w:.-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
// The PNG signature and first IHDR chunk distinguish PNGs from mislabeled SVGs.
const RE_INLINE_PNG = /^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUg[\w+/]+={0,2}$/

function isInlinePng(svg: string, start: number): boolean {
  const end = svg.indexOf('>', start)
  if (end === -1)
    return false

  // Read consecutive quoted attributes so a title or a second href cannot mask an SVG.
  const attributes = svg.slice(start, end)
  let offset = 0
  let found = false
  while (offset < attributes.length) {
    RE_ATTRIBUTE.lastIndex = offset
    const match = RE_ATTRIBUTE.exec(attributes)
    if (!match)
      break
    offset = RE_ATTRIBUTE.lastIndex
    const [, name, doubleQuoted, singleQuoted] = match
    if (name === 'href' || name?.endsWith(':href')) {
      if (found || (name !== 'href' && name !== 'xlink:href') || !RE_INLINE_PNG.test(doubleQuoted ?? singleQuoted ?? ''))
        return false
      found = true
    }
  }
  return found && /^\s*\/?$/.test(attributes.slice(offset))
}

export function shouldLoadSystemFonts(svg: string, explicit?: boolean): boolean {
  if (explicit !== undefined)
    return explicit
  for (const match of svg.matchAll(RE_FONT_DEPENDENT_ELEMENT)) {
    if (match[0] !== '<image' || !isInlinePng(svg, match.index + match[0].length))
      return true
  }
  return false
}

// Proxy class matching Resvg interface but delegating to worker
class ResvgWorkerProxy {
  private svg: string
  private options?: ResvgRenderOptions
  private pngPromise: Promise<Buffer> | null = null

  constructor(svg: string, options?: ResvgRenderOptions) {
    this.svg = svg
    this.options = shouldLoadSystemFonts(svg, options?.font?.loadSystemFonts)
      ? options
      : { ...options, font: { ...options?.font, loadSystemFonts: false } }
  }

  render(signal?: AbortSignal) {
    // Start rendering lazily
    if (!this.pngPromise)
      this.pngPromise = renderPng(this.svg, this.options, signal)

    return {
      asPng: () => this.pngPromise!,
    }
  }
}

export default {
  initWasmPromise: Promise.resolve(),
  Resvg: ResvgWorkerProxy,
}
