import { Group, type PerspectiveCamera } from 'three/webgpu'
import { loadBin, loadPixels } from '../../../../shared/lib/loader'
import { dropPixels } from '../../../../shared/scene/release-uploaded'
import { createCanopyMaterial } from '../../../city'
import { CliffBlend, blend, type CliffInfo } from '../cliff-blend'
import { createCragMaterial } from '../crag-material'
import { Grove } from '../grove'
import { HiddenBerths, type Berth } from '../hide-berths'
import { LodChunks } from '../lod-chunks'
import { patient } from '../patient'
import { leafTexture } from '../prop-materials'
import { createRingRoadMaterial } from '../ring-road-material'
import type { SiteModule } from '../sites'
import { createTowerGlassMaterial } from '../tower-glass-material'

/** 구역이 켜지면 통째로 대신하는 랜드마크. 절벽은 가까이에서만 바뀐다(cliff-blend.ts) */
const REPLACED = ['yeongdo_lighthouse']

/** 태종대 구역에만 있는 것: 거리 단계가 있는 바위, 숲, 감추는 랜드마크와 배. 쓸 수 있는 갈고리는 docs/web/zones.md. */
export const site: SiteModule = {
  materials: {
    road: (p) => createRingRoadMaterial(p.surfaces, p.light),
    glass: (p) => createTowerGlassMaterial(p.light),
  },
  async dress({ ctx, info, paints }) {
    const get = (k: string) => patient(() => loadBin(`zones/${info.zone}/${k}.bin`))
    const [rock, rock2, crag, trees, leaves] = await Promise.all([
      get('rock'),
      get('rock2'),
      get('crag'),
      get('grove'),
      patient(() => loadPixels(`zones/${info.zone}/grove.webp`)),
    ])
    const solid = createCragMaterial(paints.surfaces, paints.light)
    const fading = createCragMaterial(paints.surfaces, paints.light, true)
    const fade = { material: fading, from: () => blend.from.value, to: () => blend.to.value }
    const near = [rock, rock2].map((c) => new LodChunks(c, solid, [20, 75], 'zone-crag-near', fade))
    const far = new LodChunks(crag, solid, [70, 200], 'zone-crag-far', fade)
    const cliffs = new CliffBlend(ctx.scene, info as unknown as CliffInfo)
    const root = new Group()
    const grove = new Grove(trees, paints.light.own(dropPixels(leafTexture(leaves))), leaves.width, paints.light)
    root.add(...near.map((n) => n.group), far.group, grove.group)
    const berths = new HiddenBerths(ctx.scene, (info as unknown as { berths?: Berth[] }).berths ?? [])
    const landmarks = () => ctx.scene.getObjectByName('landmarks')?.userData.hide as ((names: string[], on: boolean) => void) | undefined
    const bare = (k: number) => void (createCanopyMaterial.handle && (createCanopyMaterial.handle.bare.value = k))
    return {
      root,
      shown(on) {
        // 풀은 바위와 땅을 그린 뒤에 그린다. 먼저 그리면 비탈에 가린 풀까지 모두 칠한다
        if (on) root.parent?.traverse((o) => void (/^zone-cover/.test(o.name) && (o.renderOrder = 2)))
        berths.on = on
        landmarks()?.(REPLACED, on)
        cliffs.show(on)
        if (!on) bare(0)
      },
      update(camera: PerspectiveCamera) {
        berths.update()
        cliffs.update(camera)
        bare(1 - blend.air.value)
        for (const n of near) n.update(camera, ctx.quality.distance)
        far.update(camera, ctx.quality.distance)
        grove.update(camera, ctx.quality.distance)
      },
    }
  },
}
