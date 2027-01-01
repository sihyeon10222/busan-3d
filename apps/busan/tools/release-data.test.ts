import { describe, expect, it } from 'vitest'
import { publicViews, shipped } from './release-data'

describe('배포물', () => {
  it('시험용 덮개와 숨은 파일은 싣지 않는다', () => {
    expect(['data/tiles/x01_y01_a.bin', 'data/_v2/integ6/tiles.json', 'data/.DS_Store', '', 'icon.svg'].map(shipped)).toEqual([true, false, false, true, true])
  })
  it('견주던 화각의 렌더 길과 작업용 제목을 뺀다', () => {
    expect(
      publicViews([
        { id: 'a', name: '비교용: 거리', ref: 'renders/a.png', hfov: 60 },
        { id: 'b', name: '구남로' },
      ]),
    ).toEqual([
      { id: 'a', name: '', hfov: 60 },
      { id: 'b', name: '구남로' },
    ])
  })
})
