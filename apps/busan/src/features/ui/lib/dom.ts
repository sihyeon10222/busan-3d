type Child = Node | string | null | undefined | boolean

interface Props {
  class?: string
  text?: string
  attrs?: Record<string, string | number | boolean | undefined>
  on?: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void }
}

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag)
  if (props.class) n.className = props.class
  if (props.text !== undefined) n.textContent = props.text
  for (const [k, v] of Object.entries(props.attrs ?? {})) if (v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : String(v))
  for (const [k, f] of Object.entries(props.on ?? {})) n.addEventListener(k, f as EventListener)
  n.append(...children.filter((c): c is Node | string => !!c && c !== true))
  return n
}

export const button = (label: string, onClick: () => void, props: Props = {}) =>
  el('button', {
    ...props,
    text: label,
    attrs: { type: 'button', ...props.attrs },
    on: {
      click: (e) => {
        // 마우스로 누른 뒤 초점이 단추에 남으면 다음 스페이스 키가 단추를 다시 누른다
        if (e.detail > 0) (e.currentTarget as HTMLElement).blur()
        onClick()
      },
    },
  })

/** 마우스로 고른 라디오 단추는 초점을 놓는다. 남아 있으면 방향키가 카메라 대신 선택을 바꾼다. */
export const releaseAfterPointer = (root: HTMLElement) => {
  let pointer = false
  root.addEventListener('pointerdown', () => (pointer = true))
  root.addEventListener('keydown', () => (pointer = false))
  root.addEventListener('change', (e) => pointer && setTimeout(() => (e.target as HTMLElement).blur()))
}

/** 글자가 바뀔 때만 DOM을 건드린다(매 프레임 불러도 된다). */
export const setText = (n: HTMLElement, s: string) => {
  if (n.textContent !== s) n.textContent = s
}
