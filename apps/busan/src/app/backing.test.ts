import { describe, expect, it } from 'vitest'
import { isWebKit } from './backing'

describe('isWebKit', () => {
  it('Safari와 iOS의 브라우저만 가린다', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15'
    const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/160.0.0.0 Mobile/15E148 Safari/604.1'
    const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36'
    const firefox = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0'
    expect([mac, ios, chrome, `${chrome} Edg/160.0.0.0`, firefox].map(isWebKit)).toEqual([true, true, false, false, false])
  })
})
