import { describe, expect, it } from 'vitest'
import { applyOgImageDefaults } from '../../src/runtime/shared'

const defaults = { width: 1200, height: 600, extension: 'png', emojis: 'noto', alt: 'Site image' }

describe('applyOgImageDefaults', () => {
  it('fills missing options of a rendered image', () => {
    expect(applyOgImageDefaults({ component: 'Card', width: 800 }, defaults)).toEqual({
      component: 'Card',
      width: 800,
      height: 600,
      extension: 'png',
      emojis: 'noto',
      alt: 'Site image',
    })
  })

  it('does not give a prebuilt image the default size or extension', () => {
    expect(applyOgImageDefaults({ url: '/photo.jpg' }, defaults)).toEqual({
      url: '/photo.jpg',
      emojis: 'noto',
      alt: 'Site image',
    })
  })

  it('keeps the size a prebuilt image passes', () => {
    expect(applyOgImageDefaults({ url: '/photo.jpg', width: 800, height: 400 }, defaults)).toMatchObject({ width: 800, height: 400 })
  })
})
