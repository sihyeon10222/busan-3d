import { LoadMeter } from './load-meter'
import { text } from './messages'

/** 아직 덜 받은 화면을 다 된 것으로 알지 않게, 구석에서 얼마나 받았는지 보인다 */
export const createLoadBadge = () => {
  const root = document.createElement('div')
  root.className = 'loadbadge'
  root.hidden = true
  const line = document.createElement('p')
  const note = document.createElement('small')
  const bar = document.createElement('i')
  root.append(line, note, bar)
  const meter = new LoadMeter()
  return {
    root,
    update(left: number, now: number) {
      const v = meter.update(left, now)
      if (root.hidden !== !v) root.hidden = !v
      if (!v) return
      const said = text.filling.line(v.percent)
      if (line.textContent !== said) {
        line.textContent = said
        bar.style.width = `${v.percent}%`
      }
      const why = v.slow ? text.filling.slow : text.filling.note
      if (note.textContent !== why) note.textContent = why
    },
  }
}
