import { describe, expect, it } from 'vitest'
import { shouldLoadSystemFonts } from '../../src/runtime/server/og-image/bindings/resvg/node-dev'

describe('resvg system font loading', () => {
  it('skips the system font scan when Satori outlines all text', () => {
    expect(shouldLoadSystemFonts('<svg><path d="M0 0h10v10z"/></svg>')).toBe(false)
  })

  it.each([
    '<text x="0">Title</text>',
    '<svg:text>Title</svg:text>',
    '<image href="data:image/svg+xml;base64,PHN2Zy8+"/>',
    '<feImage href="logo.svg"/>',
  ])('keeps fonts available for %s', (content) => {
    expect(shouldLoadSystemFonts(`<svg>${content}</svg>`)).toBe(true)
  })

  it('respects explicit font choices in either direction', () => {
    expect(shouldLoadSystemFonts('<svg><path/></svg>', true)).toBe(true)
    expect(shouldLoadSystemFonts('<svg><text>Hi</text></svg>', false)).toBe(false)
  })
})
