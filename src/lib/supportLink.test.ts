import { describe, expect, it } from 'vitest'
import { isMalformedSupportPath } from './supportLink'

describe('WhatsApp support URL recovery', () => {
  it.each(['/support%EF%BF%BD', '/support�', '/support%EF%BF%BD.', '/support.', '/support%E2%80%8B', '/support%EF%BB%BF', '/support%3F'])('recovers %s', path => {
    expect(isMalformedSupportPath(path)).toBe(true)
  })
  it.each(['/support', '/support/', '/support%broken', '/support/admin', '/support%2Fadmin', '/admin%EF%BF%BD', '/sell', '/product/foo', '/support-other', '//other.example/support�'])('does not rewrite %s', path => {
    expect(isMalformedSupportPath(path)).toBe(false)
  })
})
