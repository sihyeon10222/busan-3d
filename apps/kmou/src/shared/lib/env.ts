/** 자료 주소. 다른 곳에 올린 자료를 쓰려면 VITE_DATA_BASE_URL만 바꾼다. */
const base = (import.meta.env.VITE_DATA_BASE_URL as string | undefined) ?? `${import.meta.env.BASE_URL}data`

/** 두 지도를 고르는 첫 화면의 주소. 그 아래에 올릴 때만 준다. 비어 있으면 돌아가는 길을 내지 않는다 */
export const homeUrl = import.meta.env.VITE_HOME_URL as string | undefined

/** 올린 자료의 지문(vite.config.ts). 개발 서버에서는 비어 있다 */
const version = import.meta.env.VITE_DATA_VERSION as string | undefined

export const dataUrl = (path: string) => new URL(`${base.replace(/\/$/, '')}/${path}${version ? `?v=${version}` : ''}`, location.href).href
