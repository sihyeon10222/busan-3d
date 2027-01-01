/** 장면이 끊기는 순간의 번쩍임. 흐리고 색이 빠진 화면이 금세 돌아온다 */
export const flashCut = (host: HTMLElement) => {
  host.querySelector('.cut')?.remove()
  const d = document.createElement('div')
  d.className = 'cut'
  d.addEventListener('animationend', () => d.remove())
  host.append(d)
}
