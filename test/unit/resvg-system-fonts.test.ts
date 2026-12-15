import { describe, expect, it } from 'vitest'
import { shouldLoadSystemFonts } from '../../src/runtime/server/og-image/bindings/resvg/node-dev'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const logo = `<image x="72" y="202" width="120" height="63" href="${png}" preserveAspectRatio="none"/>`

describe('resvg system font loading', () => {
  it('skips the system font scan when Satori outlines all text', () => {
    expect(shouldLoadSystemFonts('<svg><path d="M0 0h10v10z"/></svg>')).toBe(false)
  })

  it('skips scans for outlined cards with multiple embedded PNGs', () => {
    expect(shouldLoadSystemFonts(`<svg><path/>${logo}<image xlink:href='${png}'/></svg>`)).toBe(false)
  })

  it.each([
    '<text x="0">Title</text>',
    '<svg:text>Title</svg:text>',
    '<image href="data:image/svg+xml;base64,PHN2Zy8+"/>',
    '<feImage href="logo.svg"/>',
    '<image href="logo.png"/>',
    '<image href="data:image/png;base64,PHN2Zy8+"/>',
    `<image data-href="${png}" href="logo.svg"/>`,
    `<image href="${png}" xlink:href="logo.svg"/>`,
    `<image title=' href="${png}"' href="logo.svg"/>`,
    `<feImage href="${png}"/>`,
  ])('keeps fonts available for %s alongside a PNG', (content) => {
    expect(shouldLoadSystemFonts(`<svg>${logo}${content}</svg>`)).toBe(true)
  })

  it('respects explicit font choices in either direction', () => {
    expect(shouldLoadSystemFonts(`<svg>${logo}</svg>`, true)).toBe(true)
    expect(shouldLoadSystemFonts('<svg><text>Hi</text></svg>', false)).toBe(false)
  })
})
