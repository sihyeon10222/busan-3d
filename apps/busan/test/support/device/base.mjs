// 빈 페이지에서의 프로세스 메모리(견줄 바닥값).
import { footprints, launch, MARK, takeSlot, URL0 } from './lib.mjs'
const free = await takeSlot()
const b = await launch([MARK])
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
await p.goto(URL0 + 'icon.svg')
await p.waitForTimeout(4000)
console.log('빈 페이지', JSON.stringify(footprints()))
await b.close()
free()
