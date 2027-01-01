/** 자료 주소. 다른 곳에 올린 자료를 쓰려면 VITE_DATA_BASE_URL만 바꾼다. */
const base = ((import.meta.env.VITE_DATA_BASE_URL as string | undefined) ?? `${import.meta.env.BASE_URL}data`).replace(/\/$/, '')

/**
 * 시험용 덮개. 주소에 `?overlay=<폴더>`를 주면 `<폴더>/overlay.json`의 `files`에 적힌 경로는 `<폴더>/<경로>`에서 받는다.
 * 새로 만든 자료(타일, 전역 그림)를 기존 파일을 덮어쓰지 않고 앱에 끼워 보는 데 쓴다. 쉼표로 여러 폴더를 주면 뒤의 것이 이긴다.
 */
const overlays = new Map<string, string>()

export const loadOverlays = async () => {
  const names = (new URLSearchParams(location.search).get('overlay') ?? '').split(',').filter(Boolean)
  for (const name of names) {
    const r = await fetch(`${base}/${name}/overlay.json`)
    if (!r.ok) throw new Error(`덮개 ${name}의 overlay.json을 받지 못했습니다(${r.status})`)
    const { files } = (await r.json()) as { files: string[] }
    for (const f of files) overlays.set(f, `${name}/${f}`)
  }
}

/** 자료의 지문(vite.config.ts). 개발 서버에서는 비어 있다 */
const version = import.meta.env.VITE_DATA_VERSION as string | undefined

export const dataUrl = (path: string) => {
  const url = new URL(`${base}/${overlays.get(path) ?? path}`, location.href)
  if (version) url.searchParams.set('v', version)
  return url.href
}

/** 여러 지도를 고르는 첫 화면의 주소. 그 아래에 놓일 때만 빌드가 넣는다 */
export const homeUrl = import.meta.env.VITE_HOME_URL as string | undefined

/** 함께 보는 사람들의 자리를 전하는 서버(site/src/live.mjs). 첫 화면 아래에 놓일 때만 있다 */
export const liveUrl = homeUrl ? new URL(`${homeUrl}live/busan`, location.href).href.replace(/^http/, 'ws') : null
