import { once } from 'node:events'
import { createServer } from 'node:http'
import process from 'node:process'

const entry = new URL(process.argv[2]!, import.meta.url)
const { default: vercelListener, listener: nodeListener } = await import(entry.href)
const listener = vercelListener || nodeListener
if (typeof listener !== 'function')
  throw new TypeError('The test build did not export a listener')
const fontRequests: string[] = []
const server = createServer((req, res) => {
  if (req.url?.endsWith('.ttf'))
    fontRequests.push(req.url)
  return listener(req, res)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')

try {
  const address = server.address()
  if (typeof address !== 'object' || !address)
    throw new Error('Test server has no port')
  const origin = `http://127.0.0.1:${address.port}`
  const page = await fetch(`${origin}/preview/`)
  const html = await page.text()
  const imageUrl = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
  if (!imageUrl)
    throw new Error(`No og:image on fixture page (${page.status}): ${html.slice(0, 600)}`)
  const { pathname } = new URL(imageUrl, origin)
  const response = await fetch(new URL(pathname, origin))
  const image = Buffer.from(await response.arrayBuffer())
  process.stdout.write(`${JSON.stringify({
    pathname,
    status: response.status,
    contentType: response.headers.get('content-type'),
    fontRequests,
    image: image.toString('base64'),
  })}\n`)
}
finally {
  server.close()
  server.closeAllConnections()
}
