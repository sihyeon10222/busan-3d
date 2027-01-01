import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGBAFormat, RedFormat, UnsignedByteType } from 'three/webgpu'
import type { CreateFeature } from '../../shared/lib/feature'
import { loadBin, loadPixels, type Pixels } from '../../shared/lib/loader'
import { dropPixels } from '../../shared/scene/release-uploaded'
import { device } from '../../shared/lib/device'
import { maps, nightFx } from '../../shared/tsl/world'
import { CarStreaks } from './lib/car-streaks'
import { GlintStreaks } from './lib/glint-streaks'
import { LampField } from './lib/lamp-field'

/** 한 채널만 쓰는 그림을 R8로 올린다(12m 칸 1500x1500이 2.3MB) */
const oneChannel = ({ pixels, width, height }: Pixels) => {
  const r = new Uint8Array(width * height)
  for (let i = 0; i < r.length; i++) r[i] = pixels[i * 4]
  const t = new DataTexture(r, width, height, RedFormat, UnsignedByteType)
  t.minFilter = t.magFilter = LinearFilter
  // 한 줄의 바이트 수가 4의 배수가 아닐 수 있다
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

/** 밤의 등불과 공기에 번지는 도시 불빛. 지면의 빛 웅덩이는 재질들이 읽는 lampLight가, 창과 간판은 저마다의 재질이 맡는다. */
export const create: CreateFeature = async (ctx) => {
  // 2차 효과의 처음 값은 기기 단계가 정한다. 실행 중에는 nightFx의 균일값으로 바꿔 볼 수 있다
  nightFx.shopHue.value = device.night.shopHue ? 1 : 0
  nightFx.signBand.value = device.night.signBand ? 1 : 0
  nightFx.farCore.value = device.night.farCore ? 1 : 0
  nightFx.townFill.value = device.night.townFill ? 1 : 0
  nightFx.streaks.value = device.night.streaks ? 1 : 0
  nightFx.sheen.value = device.night.sheen ? 1 : 0
  nightFx.gloss.value = device.night.gloss ? 1 : 0
  nightFx.glints.value = device.night.glints > 0 ? 1 : 0
  const [glow, lights] = await Promise.all([loadPixels('night/glow.webp'), loadBin('night/lights.bin')])
  const t = new DataTexture(new Uint8Array(glow.pixels.buffer), glow.width, glow.height, RGBAFormat, UnsignedByteType)
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  maps.glow.value = dropPixels(t)
  const lamps = new LampField(lights)
  ctx.scene.add(lamps.group)
  let streaks: CarStreaks | null = null
  let waiting = false
  /** 차로 자료(3.6MB)는 처음 어두워질 때 받는다. traffic 기능이 받은 것과 같은 파일이라 다시 내려받지는 않는다 */
  const loadStreaks = async () => {
    waiting = true
    try {
      const d = (await loadBin('traffic/lanes.bin')).data
      streaks = new CarStreaks({ pts: d.lane_pts, speed: d.lane_v, count: d.lane_n, gap: d.lane_gap })
      ctx.scene.add(streaks.group)
    } catch {
      // 차로 자료가 없으면 빛줄기 없이 둔다
    }
    waiting = false
  }
  let glints: GlintStreaks | null = null
  /** 비친 불빛의 자리(낮에는 쓰지 않는다)도 처음 어두워질 때 받는다 */
  const loadGlints = async () => {
    loading = true
    // 모래와 풀밭에는 비친 줄을 그리지 않는다. 자료가 없으면 어디에나 그린다
    await loadPixels('night/matte.webp').then(
      (m) => (maps.matte.value = dropPixels(oneChannel(m))),
      () => {},
    )
    try {
      glints = new GlintStreaks(await loadBin('night/glints.bin'), device.night.glints)
      ctx.scene.add(glints.group)
    } catch {
      // 자료가 없으면 비친 줄 없이 둔다
    }
    loading = false
  }
  let loading = false
  let asked = false
  let called = false
  return {
    name: 'night',
    busy: () => waiting || loading,
    update(dt) {
      lamps.update(dt, ctx.renderer, ctx.camera)
      if (!asked && ctx.night() > 0.25 && nightFx.streaks.value > 0) {
        asked = true
        void loadStreaks()
      }
      if (!called && ctx.night() > 0.25 && nightFx.glints.value > 0) {
        called = true
        void loadGlints()
      }
      glints?.update(ctx.renderer, ctx.camera)
      streaks?.update(dt, ctx.renderer, ctx.camera)
    },
  }
}
