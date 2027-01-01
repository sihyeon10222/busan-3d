import { Group } from 'three/webgpu'
import type { CreateFeature } from '../../shared/lib/feature'
import { loadBin } from '../../shared/lib/loader'
import { createFlags, type Pole } from './lib/flags'
import { createFleet } from './lib/fleet'
import { createGulls } from './lib/gulls'
import { LightPoints } from '../../shared/scene/light-points'
import { createLighthouses, type Beacon } from './lib/lighthouses'
import { createPeople } from './lib/people'
import { createShipLamps } from './lib/ship-lamps'

/** 살아 있는 캠퍼스: 걷고 서고 앉은 사람, 오가는 배와 항적, 갈매기, 깃발, 등대와 배의 등불. 자료는 scripts/build_life.py가 만든다. */
export const create: CreateFeature = async (ctx) => {
  const root = new Group()
  root.name = 'life'
  const sea = await loadBin('life/sea.bin')
  const head = sea.head as unknown as { lights: Beacon[]; poles: Pole[]; lamps: number[][]; ports: number[][]; riding: number[][] }
  const lights = new LightPoints('life')
  root.add(...lights.meshes)
  const fleet = createFleet(ctx, sea, lights, root)
  const parts: { update(dt: number): void }[] = [
    fleet,
    createLighthouses(ctx, head.lights, lights, root),
    createShipLamps(ctx, head, lights, root),
    createFlags(ctx, head.poles, root),
    createGulls(ctx, fleet.routes, root),
  ]
  parts.push(await createPeople(ctx, root))
  ctx.scene.add(root)
  return {
    name: 'life',
    update(dt) {
      lights.begin()
      for (const p of parts) p.update(dt)
      lights.end()
    },
  }
}
