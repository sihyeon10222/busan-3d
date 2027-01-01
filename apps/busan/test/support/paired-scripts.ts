import { existsSync } from 'node:fs'
import { basename, resolve } from 'node:path'

/**
 * 이 작업 공간과 짝인 생성기 폴더의 파일 경로. 갈래의 작업 공간(web-<이름>)은 scripts-<이름>을, 합친 뒤의 web은 scripts를 읽는다.
 * 시험이 생성기와 맞물린 약속(종류 수, 변형 수)을 확인할 때 쓴다.
 */
export const scriptPath = (file: string) => {
  const pair = resolve('..', basename(process.cwd()).replace(/^web/, 'scripts'))
  return resolve(existsSync(pair) ? pair : resolve('..', 'scripts'), file)
}
