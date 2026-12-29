import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateMeta } from '../../src/runtime/shared'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('generateMeta client dev silence', () => {
  it.each([
    'https://cdn.example.com/logo.svg',
    'https://cdn.example.com/hero.avif',
  ])('does not warn on the client in dev for prebuilt %s', (url) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    generateMeta(url, { url })

    expect(warn).not.toHaveBeenCalled()
  })
})
