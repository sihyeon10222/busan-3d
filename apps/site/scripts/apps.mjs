import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** 주소의 첫 마디이자 releases 아래의 폴더 이름 */
export const APPS = ['kmou', 'busan']
/** 자료의 주소에 내용의 지문(?v=)을 붙이는 앱 */
export const FINGERPRINTED = ['kmou', 'busan']
