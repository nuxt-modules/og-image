import { describe, expect, it } from 'vitest'
import { getImageDebugPath } from '../../devtools/lib/og-image/util/debugPath'

describe('devtools image debug path', () => {
  it.each(['/_og/r/resources.png', '/base/_og/r/blog/post.png'])('falls back to route options for %s', (path) => {
    expect(getImageDebugPath(path)).toBeUndefined()
  })

  it('keeps the encoded options for a direct image', () => {
    expect(getImageDebugPath('/_og/d/c_Card%2Ctitle_Resources.png')).toBe('/_og/d/c_Card%2Ctitle_Resources.json')
  })
})
