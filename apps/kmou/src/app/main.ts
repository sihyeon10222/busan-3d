import { Ui, text } from '../features/ui'

const root = document.getElementById('app')!
/** 화면을 찍을 때(freeze)는 글자와 단추를 띄우지 않는다 */
const ui = new URLSearchParams(location.search).has('freeze') ? null : new Ui(root)

const start = async () => {
  // 여는 화면이 먼저 뜨도록 three와 캠퍼스는 그다음에 받는다
  const { startCampus } = await import('./campus-screen')
  await startCampus(root, ui)
}

start().catch((e: unknown) => {
  console.error(e)
  const kind = (e as { kind?: string } | null)?.kind
  const message = kind === 'graphics' ? text.error.graphics : text.error.start(e instanceof Error ? e.message : String(e))
  if (ui) ui.fail(message)
  else root.textContent = message
})
