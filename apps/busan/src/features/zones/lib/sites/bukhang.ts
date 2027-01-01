import { Vector3, type Material, type Mesh, type MeshPhysicalNodeMaterial, type Object3D, type PerspectiveCamera } from 'three/webgpu'
import { loadBin } from '../../../../shared/lib/loader'
import { uniform, vec3, type N } from '../../../../shared/tsl/tsl'
import { BladeField } from '../blade-field'
import { lawnMap } from '../blade-map'
import { HiddenBerths, type Berth } from '../hide-berths'
import { patient } from '../patient'
import { createRoadMaterial } from '../road-material'
import type { SiteModule } from '../sites'
import { patchCityLight } from '../city-light-patch'

/**
 * 수로는 폭이 좁아 물에 비치는 것이 건물이 아니라 호안과 둔덕, 나무다. 구역 재질은 이름에 frame·ground가 있어
 * 바다의 반사 그림(sea/lib/mirror.ts)이 건너뛰므로, 이 구역에서 쓰는 셋만 이름을 바꿔 비치게 한다.
 */
const settle = (root: Object3D) => {
  const seen: Record<string, string> = { 'zone-plain-frame': 'zone-plain-canal', 'zone-leaf-frame': 'zone-leaf-canal', 'zone-park-ground': 'zone-park-canal' }
  root.traverse((o) => {
    const m = (o as Mesh).material as Material | undefined
    if (m && seen[m.name]) m.name = seen[m.name]
    // 해가 7도라 5m 둔덕의 그늘이 40m를 간다. 남쪽 산책로는 원본에서도 둔덕 그늘 속이다
    if (m?.name === 'zone-park-canal') o.castShadow = true
  })
}

/**
 * 공원 북쪽 주차장과 길의 아스팔트에 곱하는 색(끄려면 1). 주차장 가운데를 구역의 북쪽 변이 가르는데, 원본의 누런 회색이
 * 도시 쪽의 짙은 아스팔트와 만나 곧은 경계가 졌다. 위에서 잰 화면 값 (125, 113, 97)을 도시의 (70, 70, 75)에 맞춘다
 */
export const lotTone = uniform(new Vector3(0.4, 0.45, 0.54))

const toned = (m: Material): Material => {
  const g = m as MeshPhysicalNodeMaterial
  g.colorNode = vec3(g.colorNode as unknown as N).mul(lotTone) as never
  return m
}

/** 북항 구역에만 있는 것: 잔디 풀잎, 해가 드는 바닥 높이, 물에 비치는 재질, 감추는 배. 쓸 수 있는 갈고리는 docs/web/zones.md. */
export const site: SiteModule = {
  materials: { road: (p) => toned(createRoadMaterial(p.surfaces, p.light)) },
  async dress({ ctx, info, paints }) {
    const park = await patient(() => loadBin(`zones/${info.zone}/park.bin`))
    patchCityLight(ctx.renderer, park)
    const lawn = new BladeField(lawnMap(park), paints.light)
    const berths = new HiddenBerths(ctx.scene, (info as unknown as { berths: Berth[] }).berths)
    let frame = 0
    return {
      root: lawn.group,
      shown: (on) => void (berths.on = on),
      update(camera: PerspectiveCamera) {
        const root = lawn.group.parent
        berths.update()
        // 가까운 칸의 재질은 걸으며 처음 만들어지므로 가끔 다시 본다
        if (root && frame++ % 60 === 0) settle(root)
        lawn.update(camera, ctx.quality.distance, ctx.renderer.domElement.height)
      },
    }
  },
}
