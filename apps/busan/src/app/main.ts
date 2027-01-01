import { Ui, type FatalKind } from '../features/ui'
import { loadOverlays } from '../shared/lib/env'

const root = document.getElementById('app')!
const frozen = new URLSearchParams(location.search).has('freeze')
const ui = frozen ? null : new Ui(root)

const kindOf = (e: unknown, message: string): FatalKind => {
  const kind = (e as { kind?: FatalKind } | null)?.kind
  return kind ?? (/fetch|network|import|\b[45]\d\d\b/i.test(message) ? 'network' : 'start')
}

const start = async () => {
  // 안개 화면이 먼저 뜨도록 three와 도시는 그다음에 받는다
  const [{ startCity }] = await Promise.all([import('./city-screen'), loadOverlays()])
  await startCity(root, ui)
}

start().catch((e: unknown) => {
  console.error(e)
  const message = e instanceof Error ? e.message : String(e)
  if (ui) ui.fatal(kindOf(e, message), message, () => location.reload())
  else root.textContent = `시작하지 못했습니다: ${message}`
})
