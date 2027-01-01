import { dataUrl, homeUrl } from '../../../shared/lib/env'
import { el } from './dom'
import { credits, text } from './messages'

/** 조작법. 마우스가 없는 기기에서는 손가락 조작을 먼저 보인다. */
export const helpContent = () => {
  const touch = matchMedia('(pointer: coarse)').matches
  const groups = touch ? [...text.help.groups].reverse() : text.help.groups
  return [
    ...groups.map((g) =>
      el('section', { class: 'keys' }, el('h3', { text: g.name }), el('dl', {}, ...g.rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]))),
    ),
    el('p', { class: 'hint', text: text.help.idle }),
  ]
}

/** 문구 안의 주소를 누를 수 있게 나눈다. */
const withLinks = (line: string) =>
  line.split(/(https?:\/\/[^\s·]+|doi:[^\s,]+)/).map((s) => {
    if (/^https?:/.test(s)) return el('a', { text: s, attrs: { href: s, target: '_blank', rel: 'noreferrer' } })
    if (s.startsWith('doi:')) return el('a', { text: s, attrs: { href: `https://doi.org/${s.slice(4)}`, target: '_blank', rel: 'noreferrer' } })
    return s
  })

const fileLink = (f: { text: string; path: string; from: 'data' | 'app' }) =>
  el('p', {}, el('a', { text: f.text, attrs: { href: f.from === 'data' ? dataUrl(f.path) : `./${f.path}`, target: '_blank', rel: 'noreferrer' } }))

export const infoContent = () => [
  ...(homeUrl ? [el('p', { class: 'home' }, el('a', { text: text.info.home, attrs: { href: homeUrl } }))] : []),
  ...credits.map((c) =>
    el('section', { class: 'credits' }, el('h3', { text: c.heading }), ...c.lines.map((l) => el('p', {}, ...withLinks(l))), ...(c.files ?? []).map(fileLink)),
  ),
]
