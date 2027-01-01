import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu'
import { loadBin, loadPixels, type Pixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { readGround, type Ground } from './ground'
import { maps } from '../../../shared/tsl/world'

const image = (p: Pixels, o: { repeat?: boolean; mips?: boolean; anisotropy?: number } = {}) => {
  const t = new DataTexture(new Uint8Array(p.pixels.buffer), p.width, p.height, RGBAFormat, UnsignedByteType)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = o.repeat ? RepeatWrapping : ClampToEdgeWrapping
  t.generateMipmaps = o.mips ?? true
  t.minFilter = o.mips === false ? LinearFilter : LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = o.anisotropy ?? 8
  t.needsUpdate = true
  return dropPixels(t)
}

const tile = (data: Uint8Array, size: number) =>
  image({ width: size, height: size, pixels: new Uint8ClampedArray(data.buffer as ArrayBuffer) }, { repeat: true })

/**
 * 회색 그림을 같은 크기의 그림의 알파에 싣는다. 화소 셰이더가 읽는 그림 수를 줄이려는 것이다.
 * 처음부터 WebP의 알파에 담으면 브라우저의 캔버스가 색에 알파를 곱했다 나누어 색이 깨진다(docs/decisions.md D8).
 */
const withAlpha = (px: Pixels, gray: Pixels): Pixels => {
  if (gray.pixels.length !== px.pixels.length) throw new Error('범위 그림 두 장의 크기가 다릅니다')
  for (let i = 3; i < px.pixels.length; i += 4) px.pixels[i] = gray.pixels[i - 3]
  return px
}

/**
 * 모든 재질이 함께 읽는 범위 그림(그늘, 하늘 보임, 가로등 빛, 지형, 잡음)을 받아 world의 maps에 채운다.
 * small이면 그늘과 가로등 빛은 두 배 성긴 판을, 잡음은 절반 크기를 받는다.
 */
export const loadArea = async (small: boolean): Promise<Ground> => {
  const px = (name: string) => loadPixels(`global/${name}.webp`)
  const tag = small ? '_s' : ''
  const [detail, shade, shadePx, horizon, rooftop, roofline, lamps] = await Promise.all([
    loadBin(`global/detail${tag}.bin`),
    loadBin('global/shade.bin'),
    px(`shade${tag}`),
    px(`horizon${tag}`),
    px('rooftop'),
    px('roofline'),
    px(`lamps${tag}`),
  ])
  const head = shade.head.ground as { size: number; scale: number }
  const ground = readGround(shade.data.ground as Uint8Array, shade.data.land as Uint8Array, head.size, head.scale)
  maps.terrain.value = ground.texture
  // 1m 칸은 멀리서 한 화소에 여럿이 들어 줄인 그림이 없으면 반짝인다.
  // 되비친 볕(sunnyAround)은 줄인 그림을 읽으므로 작은 판에도 있어야 한다. 그늘은 흐린 값이라 비등방 거르기는 끈다(바깥의 모든 화소가 이 그림을 두 자리에서 읽는다)
  maps.shade.value = image(withAlpha(shadePx, horizon), { anisotropy: 1 })
  maps.rooftop.value = image(withAlpha(rooftop, roofline), { mips: false })
  maps.lamps.value = image(lamps, { anisotropy: 1 })
  const side = (a: Uint8Array) => Math.round(Math.sqrt(a.length / 4))
  const tiles = { noise: 'noise', voro: 'voro' } as const
  for (const [k, name] of Object.entries(tiles)) {
    const a = detail.data[name] as Uint8Array
    maps[k as keyof typeof tiles].value = tile(a, side(a))
  }
  return ground
}
