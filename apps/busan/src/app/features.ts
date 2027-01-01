import type { CityContext, CreateFeature, Feature } from '../shared/lib/feature'

/** 도시 위에 얹는 기능들. 하나가 실패해도 나머지는 돈다. 주소의 features=a,b로 골라 켤 수 있다. */
const registry: Record<string, () => Promise<{ create: CreateFeature }>> = {
  landmarks: () => import('../features/landmarks'),
  vegetation: () => import('../features/vegetation'),
  props: () => import('../features/props'),
  traffic: () => import('../features/traffic'),
  zones: () => import('../features/zones'),
  night: () => import('../features/night'),
}

/** 주소에서 고른 기능인지. 시작에 실패한 기능은 켜지지 않은 것으로 친다. */
const failed = new Set<string>()
export const isOn = (params: URLSearchParams, name: string) => {
  const only = params.get('features')?.split(',')
  return name in registry && !failed.has(name) && (!only || only.includes(name))
}

/**
 * 하늘에서 여는 첫 화면에서는 작아서 없어도 티가 나지 않는 기능. 첫 화면이 열린 뒤에 받아 켠다(합쳐 19MB쯤).
 * 밤에 열면 불빛(night)은 처음부터 있어야 한다.
 */
export const lateFeatures = (night: boolean) => ['vegetation', 'props', 'traffic', ...(night ? [] : ['night'])]

/**
 * 켜지는 대로 onReady로 하나씩 넘긴다. 느린 기능 하나가 나머지를 붙잡지 않게 하려는 것이다.
 * late.names의 기능은 late.when이 끝난 뒤에 시작하고 done과 total에 세지 않는다. 첫 화면은 그것들을 기다리지 않는다.
 */
export const startFeatures = async (
  ctx: CityContext,
  onReady?: (f: Feature | null, done: number, total: number) => void,
  late: { names: string[]; when: Promise<void> } = { names: [], when: Promise.resolve() },
): Promise<Feature[]> => {
  const names = Object.keys(registry).filter((k) => isOn(ctx.params, k))
  const first = names.filter((k) => !late.names.includes(k))
  const on: Feature[] = []
  let done = 0
  const start = async (k: string, counted: boolean) => {
    let feature: Feature | null = null
    try {
      feature = await (await registry[k]()).create(ctx)
    } catch (e) {
      failed.add(k)
      console.error(`기능을 켜지 못함: ${k}`, e)
    }
    if (feature) on.push(feature)
    onReady?.(feature, counted ? ++done : done, first.length)
  }
  onReady?.(null, 0, first.length)
  await Promise.all([
    ...first.map((k) => start(k, true)),
    late.when.then(() => Promise.all(names.filter((k) => late.names.includes(k)).map((k) => start(k, false)))),
  ])
  return on
}
