import type { Group, Material } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { loadBin } from '../../../shared/lib/loader'
import { InstanceField, NO_TILT, type InstanceBlock, type Proto } from '../../../shared/scene/instance-field'
import { buildGeometry } from './building-geometry'

interface Head {
  name: string
  count: number
  /** 가까운 모양과 성긴 모양이 보이는 거리(m) */
  until: number[]
}

/** 그림자를 드리우는 것. 벽등과 배기구의 그림자는 한 화소가 안 된다 */
const SOLID = new Set(['ac_wall', 'ac_roof', 'vrf', 'tank', 'drum', 'solar', 'turbine'])
/** 현관과 벽의 등이 땅을 비추는 세기. 보도의 공 모양 등이 0.3이다 */
const WALL_LAMP = 0.1

/** 건물에 붙어 되풀이되는 설비(실외기, 물탱크, 환풍기, 태양광판, 벽등). 자리는 scripts/kit/fittings.py가 정한 추정값이다. */
export const createFittings = async (ctx: CampusContext, shared: { solid: Material; glow: Material; root: Group }) => {
  const c = await loadBin('campus/fittings.bin')
  const heads = c.head.protos as Head[]
  const solid: Proto[] = []
  const shine: Proto[] = []
  const lamps: number[][] = []
  const block = (n: number): InstanceBlock => ({
    count: n,
    proto: new Uint16Array(n),
    pos: new Float32Array(n * 4),
    scale: new Float32Array(n * 4),
    color: new Uint8Array(n * 4),
  })
  const all = block(heads.reduce((n, h) => n + h.count, 0))
  const lit = block(heads.reduce((n, h, k) => n + (c.data[`p${k}e_idx`] ? h.count : 0), 0))
  let i = 0
  let j = 0
  heads.forEach((h, k) => {
    const lods = ['i', 'j'].flatMap((tag, n) => {
      const geometry = buildGeometry(c, `p${k}${tag}`)
      // 낮은 단계는 성긴 모양만, 그림자 없이 그린다. 옥상이 비어 보이지 않을 만큼이면 된다
      if (!ctx.quality.fittings && n === 0 && h.until.length > 1) return []
      return geometry ? [{ geometry, until: h.until[n], cast: ctx.quality.fittings && SOLID.has(h.name) && (n === 0 || ctx.quality.distance >= 1) }] : []
    })
    const own = solid.push({ name: h.name, lods }) - 1
    const glow = buildGeometry(c, `p${k}e`)
    const mine = glow ? shine.push({ name: `${h.name}-glow`, lods: [{ geometry: glow, until: 420 }] }) - 1 : -1
    const xf = c.data[`inst${k}_xf`] as Float32Array | undefined
    const ct = c.data[`inst${k}_ct`] as Uint8Array | undefined
    if (!xf || !ct) return
    for (let n = 0; n < h.count; n++) {
      all.proto[i] = own
      all.pos.set(xf.subarray(n * 4, n * 4 + 4), i * 4)
      all.scale.set([1, 1, 1, NO_TILT], i * 4)
      all.color.set(ct.subarray(n * 4, n * 4 + 4), i * 4)
      i++
      if (mine < 0) continue
      const [x, y, z, a] = xf.subarray(n * 4, n * 4 + 4)
      lit.proto[j] = mine
      lit.pos.set([x, y, z, a], j * 4)
      lit.scale.set([1, 1, 1, NO_TILT], j * 4)
      lit.color.set([255, 255, 255, 0], j * 4)
      j++
      lamps.push([x + Math.cos(a) * 0.35, y - 0.1, z - Math.sin(a) * 0.35, WALL_LAMP])
    }
  })
  const field = new InstanceField(solid, shared.solid, 64, 40)
  field.distance = ctx.quality.distance * (ctx.quality.fittings ? 1 : 0.6)
  field.add('fittings', all)
  const glow = new InstanceField(shine, shared.glow, 96, 0)
  glow.add('fittings', lit)
  shared.root.add(field.group, glow.group)
  return {
    lamps,
    update() {
      field.update(ctx.camera)
      glow.update(ctx.camera)
    },
  }
}
