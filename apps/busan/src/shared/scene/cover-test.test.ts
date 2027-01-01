import { Box3, Vector3 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { CoverTest, settleCover } from './cover-test'

describe('settleCover', () => {
  it('한동안 줄곧 가려져야 감추고, 보이면 곧바로 푼다', () => {
    const it = { seen: 0, hidden: false }
    settleCover(it, true, 300)
    expect(it.hidden).toBe(false)
    settleCover(it, true, 900)
    expect(it.hidden).toBe(true)
    settleCover(it, false, 910)
    expect(it).toEqual({ seen: 910, hidden: false })
    settleCover(it, true, 1200)
    expect(it.hidden).toBe(false)
  })
})

describe('CoverTest', () => {
  const box = new Box3(new Vector3(500, 0, 0), new Vector3(600, 40, 100))

  it('하늘에서는 재지 않고 아무것도 가려지지 않은 것으로 친다', () => {
    const c = new CoverTest()
    c.watch('a', box)
    c.update(new Vector3(), 300, 0)
    expect(c.group.visible).toBe(false)
    expect(c.hidden('a')).toBe(false)
  })

  it('바로 곁의 상자는 재지 않는다', () => {
    const c = new CoverTest()
    c.watch('near', box)
    c.watch('far', new Box3(new Vector3(2000, 0, 0), new Vector3(3000, 90, 1000)))
    c.update(new Vector3(490, 2, 50), 2, 0)
    expect(c.group.visible).toBe(true)
    expect(c.group.children.map((m) => m.visible)).toEqual([false, true])
  })
})
