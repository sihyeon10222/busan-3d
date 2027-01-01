import type { CampusContext, CreateFeature, Feature } from '../shared/lib/feature'

/** 토대(하늘, 바다, 지형) 위에 얹는 기능들. 하나가 실패해도 나머지는 돈다(캠퍼스만은 없으면 볼 것이 없으므로 멈추고 알린다). 주소의 features=a,b로 골라 켤 수 있다. */
const registry: Record<string, () => Promise<{ create: CreateFeature }>> = {
  campus: () => import('../features/campus'),
  vegetation: () => import('../features/vegetation'),
  grass: () => import('../features/grass'),
  life: () => import('../features/life'),
  audio: () => import('../features/audio'),
}

export const startFeatures = async (ctx: CampusContext): Promise<Feature[]> => {
  const only = ctx.params.get('features')?.split(',')
  const names = Object.keys(registry).filter((k) => !only || only.includes(k))
  const on: Feature[] = []
  await Promise.all(
    names.map(async (k) => {
      try {
        on.push(await (await registry[k]()).create(ctx))
      } catch (e) {
        if (k === 'campus') throw e
        console.error(`기능을 켜지 못함: ${k}`, e)
      }
    }),
  )
  return on
}
