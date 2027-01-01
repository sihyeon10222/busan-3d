// 소리를 귀 대신 수로 확인하는 시험. 개발 서버(npm run dev)가 떠 있어야 한다.
// 실행: node test/ui/audio.mjs [--only bake,app] [--q "quality=high"]
//   bake  앱과 같은 소리 그래프를 OfflineAudioContext로 구워 크기, 음색, 좌우, 울림, 이음매를 잰다(3차원 화면을 띄우지 않는다)
//   app   앱을 실제로 열어 켜짐, 가려진 탭에서 멈춤, 걷는 자리의 바닥과 울림, 소리 크기의 저장을 본다
// 실패하면 0이 아닌 값으로 끝난다. 소리가 듣기 좋은지는 이 시험이 말해 주지 않는다.
import { mkdirSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { takeSlot } from '../support/slot.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const only = arg('--only', 'bake,app').split(',')
const base = `http://127.0.0.1:${process.env.KMOU_PORT ?? 5390}/`
const fails = []
const check = (ok, what) => {
  console.log(ok ? '  통과' : '  실패', what)
  if (!ok) fails.push(what)
}
/** 이보다 튀면 딱 소리로 본다. 물가 소리에 0.02(-34dB)짜리 층을 내면 이 값을 넘는다(시험이 매번 확인한다). 잎과 풀벌레가 섞이면 그만한 층은 묻혀 잡히지 않는다 */
const CLICK = 8
const t0 = Date.now()
const launch = () =>
  chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--mute-audio'],
  })

/** 화면 쪽에서 도는 도구들: 굽기와 재기 */
const tools = async () => {
  const [{ createSynth }, { mixFor }, { seeded }, { acousticsOf, measureDecay }, { firingAt }, { createReverb }, { createKit }, { makeStock }] =
    await Promise.all(['synth', 'mix', 'noise', 'acoustics', 'engine', 'reverb', 'kit', 'stock'].map((n) => import(`/src/features/audio/lib/${n}.ts`)))
  const RATE = 48000
  // 머리 모양 자료(HRTF)를 처음 받는 일이 굽는 도중에 걸리면 크롬의 굽기가 스무 번에 한 번쯤 멎는다. 미리 받아 둔다(앱의 실시간 소리는 멎지 않는다)
  const warm = new AudioContext({ sampleRate: RATE })
  const head = warm.createPanner()
  head.panningModel = 'HRTF'
  head.connect(warm.destination)
  await new Promise((r) => setTimeout(r, 400))
  const db = (v) => 20 * Math.log10(Math.max(v, 1e-9))
  /** 듣는 사람은 원점의 눈높이에서 북쪽(-z)을 본다 */
  const front = { x: 0, y: 0, z: -1 }
  const up = { x: 0, y: 1, z: 0 }
  const T = {
    warm,
    RATE,
    db,
    mixFor,
    acousticsOf,
    measureDecay,
    createReverb,
    createKit,
    makeStock,
    seeded,
    firingAt,
    front,
    up,
    calm: { x: 0, y: 0, z: 300 },
    /** seconds만큼 굽는다. at = { 초: 그때 할 일 }. 앱처럼 소리가 흐르는 동안 값을 바꾼다 */
    async bake(seconds, at, o = {}) {
      const ac = new OfflineAudioContext(2, Math.floor(RATE * seconds), RATE)
      const s = createSynth(ac, { rand: seeded(o.seed ?? 5), hrtf: o.hrtf ?? false })
      s.open(true)
      s.listen({ x: 0, y: 1.7, z: 0 }, front, up)
      const plan = Object.entries(at).map(([t, f]) => [Number(t), f])
      // 0초에 할 일은 굽기 전에, 나머지는 그 시각에 멈춰 세우고 한다
      for (const [t, f] of plan)
        if (t <= 0) f(s)
        else
          void ac.suspend(t).then(() => {
            f(s)
            void ac.resume()
          })
      const b = await ac.startRendering()
      return [b.getChannelData(0), b.getChannelData(1)]
    },
    cut: ([l, r], a, b) => [l.subarray(a * RATE, b * RATE), r.subarray(a * RATE, b * RATE)],
    rms: (d) => Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length),
    stats(ch) {
      let peak = 0
      let bad = 0
      let step = 0
      let sum = 0
      let sq = 0
      for (const d of ch)
        for (let i = 0; i < d.length; i++) {
          const v = d[i]
          if (!Number.isFinite(v)) bad++
          peak = Math.max(peak, Math.abs(v))
          if (i) step = Math.max(step, Math.abs(v - d[i - 1]))
          sum += v
          sq += v * v
        }
      const n = ch.length * ch[0].length
      return { peak: db(peak), rms: db(Math.sqrt(sq / n)), dc: Math.abs(sum / n), bad, step }
    },
    /** 힘의 스펙트럼(왼쪽과 오른쪽의 합). 창 크기 4096을 절반씩 겹친다 */
    spectrum(ch) {
      const N = 4096
      const out = new Float64Array(N / 2)
      const re = new Float64Array(N)
      const im = new Float64Array(N)
      for (const d of ch)
        for (let from = 0; from === 0 || from + N <= d.length; from += N / 2) {
          for (let i = 0; i < N; i++) {
            re[i] = (d[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
            im[i] = 0
          }
          for (let i = 1, j = 0; i < N; i++) {
            let bit = N >> 1
            for (; j & bit; bit >>= 1) j ^= bit
            j ^= bit
            if (i < j) [re[i], re[j]] = [re[j], re[i]]
          }
          for (let len = 2; len <= N; len <<= 1) {
            const a = (-2 * Math.PI) / len
            for (let i = 0; i < N; i += len)
              for (let k = 0; k < len / 2; k++) {
                const [c, s] = [Math.cos(a * k), Math.sin(a * k)]
                const p = i + k
                const q = p + len / 2
                const x = re[q] * c - im[q] * s
                const y = re[q] * s + im[q] * c
                re[q] = re[p] - x
                im[q] = im[p] - y
                re[p] += x
                im[p] += y
              }
          }
          for (let k = 0; k < N / 2; k++) out[k] += re[k] ** 2 + im[k] ** 2
        }
      return out
    },
    /** 음색의 밝기: 힘의 무게 가운데(Hz) */
    centroid(ch) {
      const p = T.spectrum(ch)
      let a = 0
      let b = 0
      p.forEach((v, k) => {
        a += (v * k * RATE) / 4096
        b += v
      })
      return a / b
    },
    band(ch, lo, hi) {
      const p = T.spectrum(ch)
      let a = 0
      let b = 0
      p.forEach((v, k) => {
        const f = (k * RATE) / 4096
        b += v
        if (f >= lo && f < hi) a += v
      })
      return a / b
    },
    /** 오른쪽이 왼쪽보다 큰 만큼(dB) */
    lean: (ch) => db(T.rms(ch[1])) - db(T.rms(ch[0])),
    /** 20ms마다의 크기 가운데 이웃과 견주어 가장 크게 튄 걸음(표본 사이의 차이)을, 그 언저리의 보통 걸음으로 나눈 값 */
    click(d, from, to) {
      const w = Math.floor(RATE * 0.02)
      const diff = (i) => Math.abs(d[i] - 2 * d[i - 1] + d[i - 2])
      let worst = 0
      for (let i = Math.floor(from * RATE) + 2; i < to * RATE - w; i += w) {
        let top = 0
        for (let k = 0; k < w; k++) top = Math.max(top, diff(i + k))
        let sq = 0
        let n = 0
        for (let k = -w * 4; k < w * 5; k++)
          if (d[i + k - 2] !== undefined && d[i + k] !== undefined && (k < 0 || k >= w)) {
            sq += diff(i + k) ** 2
            n++
          }
        worst = Math.max(worst, top / Math.sqrt(sq / n + 1e-12))
      }
      return worst
    },
  }
  window.T = T
}

const bake = async () => {
  console.log('구워서 재기')
  const b = await launch()
  const ctx = await b.newContext()
  // 앱을 띄우지 않고 개발 서버의 모듈만 쓴다
  await ctx.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>소리</title>' }))
  const errors = []
  /** 새 쪽을 열어 run을 돌린다. 멎으면 어디인지 알리고 끝낸다 */
  const page = async (name, run) => {
    let stage = '쪽 열기'
    const work = async () => {
      const p = await ctx.newPage()
      p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
      p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text().slice(0, 300)))
      await p.goto(`${base}blank`)
      stage = '모듈 받기'
      await p.evaluate(tools)
      stage = '굽기'
      const v = await p.evaluate(run)
      await p.close()
      return v
    }
    const late = new Promise((_, no) => setTimeout(() => no(new Error(`${name}: ${stage}에서 멎음`)), 20000).unref())
    return Promise.race([work(), late])
  }
  const all = await Promise.all([
    // 효과음 하나씩과 한꺼번에
    page('효과음', async () => {
      const out = {}
      for (const name of [
        'door',
        'doorClose',
        'lift',
        'switch',
        'sit',
        'gull',
        'horn',
        'wave',
        'brake',
        'button',
        'drop',
        'pick',
        'openCan',
        'pour',
        'sip',
        'blind',
        'motor',
        'wipe',
        'marker',
      ])
        out[name] = T.stats(
          await T.bake(name === 'horn' ? 7 : 5, { 0.1: (s) => s.play(name, name === 'horn' ? { x: 200, y: 5, z: 0 } : { x: 1, y: 1.5, z: -1 }) }),
        )
      // 볼륨을 다 올리고, 울리는 방에서, 온갖 소리를 같은 순간에 곁에서 낸다
      const storm = await T.bake(4, {
        0: (s) => {
          s.volumes({ master: 1, ambience: 1, effects: 1 })
          s.set(
            { ...T.mixFor({ shore: 0, height: 400, indoors: false, night: 1, gust: 1, room: null }), sea: 1, wind: 1, room: 1, insects: 1 },
            T.calm,
            [0, 1, 2, 3].map((k) => ({ x: k, y: 2, z: k, amount: 1 })),
          )
          s.room({ kind: 'stair', area: 21, height: 3.6 })
        },
        1: (s) => {
          for (const n of ['door', 'doorClose', 'lift', 'switch', 'sit', 'wave', 'brake', 'gull', 'horn', 'doorClose', 'door', 'doorClose', 'brake', 'wave'])
            s.play(n, { x: 0.3, y: 1.7, z: 0 })
          for (let i = 0; i < 6; i++) s.step('deck', 1.4)
          s.loop('bus', { x: 0, y: 1.7, z: 1 }, 9)
        },
      })
      // 작은 소리는 눌러 담는 길을 크기 그대로 지나야 한다: 효과음의 크기를 절반으로 하면 정확히 절반이 나오는가
      const door = (v) => T.bake(1.5, { 0: (s) => s.volumes({ master: 1, ambience: 1, effects: v }), 0.5: (s) => s.play('door', { x: 0, y: 1.7, z: -4 }) })
      const [one, half] = [T.stats(await door(1)).rms, T.stats(await door(Math.SQRT1_2)).rms]
      return { out, storm: T.stats(storm), linear: one - half }
    }),
    // 바닥마다의 발소리
    page('발소리', async () => {
      const out = {}
      for (const f of [
        'asphalt',
        'concrete',
        'paving',
        'grass',
        'soil',
        'leaves',
        'sand',
        'rock',
        'vinyl',
        'terrazzo',
        'tile',
        'wood',
        'carpet',
        'rubber',
        'stairs',
        'deck',
      ]) {
        // 여덟 걸음을 내어 걸음마다의 흔들림을 고른다
        const ch = await T.bake(4.4, { 0: (s) => [0, 1, 2, 3, 4, 5, 6, 7].forEach((i) => s.step(f, 1, 0.1 + i * 0.5)) })
        const st = T.stats(ch)
        // 첫 걸음의 소리가 남은 시간: 가장 클 때보다 40dB 작아지기까지
        const d = ch[0].subarray(0.1 * T.RATE, 0.6 * T.RATE)
        let top = 0
        let last = 0
        for (const v of d) top = Math.max(top, Math.abs(v))
        d.forEach((v, i) => Math.abs(v) > top / 100 && (last = i))
        out[f] = { hz: Math.round(T.centroid(ch)), peak: st.peak, dc: st.dc, bad: st.bad, ms: Math.round((last / T.RATE) * 1000) }
      }
      return out
    }),
    // 자리: 왼쪽에서 오른쪽으로 지나가는 버스, 고개 돌리기, 거리, 엔진의 높이
    page('자리', async () => {
      const out = {}
      for (const hrtf of [false, true]) {
        const at = {}
        for (let t = 0; t < 5.98; t += 0.05) at[t.toFixed(2)] = (s) => s.loop('bus', { x: -24 + 8 * t, y: 1.5, z: -5 }, 8)
        const ch = await T.bake(6, at, { hrtf })
        out[hrtf ? 'hrtf' : 'plain'] = {
          left: T.lean(T.cut(ch, 1, 2)),
          right: T.lean(T.cut(ch, 4, 5)),
          click: Math.max(T.click(ch[0], 1, 5.5), T.click(ch[1], 1, 5.5)),
          ...T.stats(ch),
        }
        // 고개만 돌린다: 동쪽에서 난 소리는 북쪽을 볼 때 오른쪽, 남쪽을 볼 때 왼쪽이다
        const turn = await T.bake(
          3,
          {
            0.2: (s) => s.play('switch', { x: 3, y: 1.7, z: 0 }),
            1.4: (s) => s.listen({ x: 0, y: 1.7, z: 0 }, { x: 0, y: 0, z: 1 }, T.up),
            1.8: (s) => s.play('switch', { x: 3, y: 1.7, z: 0 }),
          },
          { hrtf },
        )
        out[hrtf ? 'hrtfTurn' : 'plainTurn'] = [T.lean(T.cut(turn, 0.2, 0.8)), T.lean(T.cut(turn, 1.8, 2.4))]
      }
      const far = {}
      for (const d of [2, 10, 40]) far[d] = T.stats(T.cut(await T.bake(1, { 0.1: (s) => s.play('door', { x: 0, y: 1.7, z: -d }) }), 0.1, 0.6)).rms
      /** 엔진의 기본 높이(Hz): 25~120Hz에서 스스로와 가장 닮는 주기 */
      const pitch = (d) => {
        let best = [0, 0]
        for (let lag = Math.floor(T.RATE / 120); lag < T.RATE / 25; lag++) {
          let a = 0
          for (let i = 0; i + lag < d.length; i += 3) a += d[i] * d[i + lag]
          if (a > best[0]) best = [a, lag]
        }
        return T.RATE / best[1]
      }
      const run = {}
      for (let t = 0; t < 8.98; t += 0.05) run[t.toFixed(2)] = (s) => s.loop('bus', { x: 0, y: 1.5, z: -5 }, t < 2 ? 0 : 9)
      const drive = await T.bake(9, run)
      // 화면의 버스처럼 달리다 단번에 선다. 0.25초 창마다의 높이와 크기
      const halt = {}
      for (let t = 0; t < 5.98; t += 0.05) halt[t.toFixed(2)] = (s) => s.loop('bus', { x: 0, y: 1.5, z: -5 }, t < 2 ? 9 : 0)
      const stop = await T.bake(6, halt)
      const windows = [2, 2.5, 3, 3.5, 4, 4.5, 5].map((t) => [pitch(stop[0].subarray(t * T.RATE, (t + 0.4) * T.RATE)), T.stats(T.cut(stop, t, t + 0.4)).rms])
      // 초에 세 번만 그리는 화면: 앱의 시간은 프레임마다 0.1초만 흐르고, 세 프레임에 한 번 부른다
      const slow = {}
      for (let i = 0; i < 24; i++)
        slow[(i / 3).toFixed(3)] = (s) => {
          s.tick(0.1)
          if (i % 3 === 0) s.loop('bus', { x: 0, y: 1.5, z: -5 }, 0)
        }
      const crawl = await T.bake(8, slow)
      return {
        out,
        far,
        idle: pitch(drive[0].subarray(1 * T.RATE, 1.6 * T.RATE)),
        cruise: pitch(drive[0].subarray(8 * T.RATE, 8.6 * T.RATE)),
        idleHz: T.centroid(T.cut(drive, 1, 2)),
        cruiseHz: T.centroid(T.cut(drive, 8, 9)),
        firing: [T.firingAt(0), T.firingAt(9)],
        windows,
        crawl: [2, 3, 4, 5, 6, 7].map((t) => T.stats(T.cut(crawl, t, t + 1)).rms),
        bus: [T.stats(T.cut(drive, 1, 2)), T.stats(T.cut(drive, 8, 9))],
        // 부르기를 멈추면 저절로 잦아든다
        gone: T.stats(
          T.cut(
            await T.bake(5, {
              ...Object.fromEntries([0, 0.4, 0.8, 1.2].map((t) => [t, (s) => s.loop('bus', { x: 0, y: 1.5, z: -5 }, 0)])),
              2: (s) => s.tick(0.7),
              2.1: (s) => s.volumes({ master: 1, ambience: 0, effects: 1 }),
            }),
            4,
            5,
          ),
        ).rms,
      }
    }),
    // 방의 울림: 실제 그래프에 짧은 소리를 내고 꼬리를 잰다
    page('울림', async () => {
      const out = {}
      for (const [kind, area, height] of [
        ['court', 1375, 10.6],
        ['auditorium', 1000, 9.6],
        ['stair', 21, 3.6],
        ['corridor', 80, 2.5],
        ['office', 23, 2.7],
        ['reading', 131, 3.5],
        ['none', 0, 0],
      ]) {
        const ch = await T.bake(4.5, { 0: (s) => s.room(kind === 'none' ? null : { kind, area, height }), 0.8: (s) => s.play('switch') })
        // 딸깍 소리 자체(50ms)가 지난 뒤의 꼬리에서 잔향을 잰다
        out[kind] = {
          rt: T.measureDecay(ch[0].subarray(0.88 * T.RATE), T.RATE),
          tail: T.stats(T.cut(ch, 0.9, 1.4)).rms,
          late: T.stats(T.cut(ch, 1.2, 1.4)).rms,
        }
      }
      // 방을 옮겨 다니는 동안 튀는 소리가 없는가: 고른 음을 울림에 흘려 넣으며 방을 바꾸고, 울림만 듣는다
      const ac = new OfflineAudioContext(2, 6 * T.RATE, T.RATE)
      const reverb = T.createReverb(T.createKit(ac, T.seeded(2), false, T.makeStock(T.seeded(2))), ac.destination)
      const tone = ac.createOscillator()
      tone.frequency.value = 330
      const soft = ac.createGain()
      soft.gain.value = 0.2
      tone.connect(soft).connect(reverb.input)
      tone.start(0)
      const seen = []
      // 앱처럼 0.2초마다 부른다. 0.5초마다 다른 방이라 넘기는 도중에도 바뀐다
      const kinds = ['court', 'office', 'corridor', null, 'stair', 'reading', 'court', 'wc_m', null, 'auditorium']
      for (let t = 0; t < 5.9; t += 0.2)
        void ac.suspend(t).then(() => {
          const kind = kinds[Math.floor(t / 0.5) % kinds.length]
          reverb.set(kind && T.acousticsOf({ kind, area: 60, height: 3 }))
          if (reverb.key() !== seen.at(-1)) seen.push(reverb.key())
          void ac.resume()
        })
      const b = await ac.startRendering()
      const ch = [b.getChannelData(0), b.getChannelData(1)]
      return { out, walk: { ...T.stats(ch), click: Math.max(T.click(ch[0], 0.1, 5.9), T.click(ch[1], 0.1, 5.9)), changes: seen.length } }
    }),
    // 바탕 소리: 자리마다의 크기와 음색, 고리의 이음매, 안팎을 드나들 때
    page('바탕', async () => {
      const trees = [1, 0.8, 0.1, 0].map((amount, k) => ({ x: k < 2 ? 9 : -9, y: 5, z: k % 2 ? 9 : -9, amount }))
      const scene = (o) => ({ shore: 1e3, height: 2, indoors: false, night: 0, gust: 0.5, room: null, ...o })
      const hear = async (o, t = [], shore = T.calm, sec = 5) => {
        const ch = await T.bake(sec, { 0: (s) => s.set(T.mixFor(scene(o)), shore, t) }, { seed: 3 })
        const steady = T.cut(ch, 3, sec)
        return {
          ...T.stats(steady),
          hz: Math.round(T.centroid(steady)),
          bugs: T.band(steady, 2800, 4800),
          high: T.stats(steady).rms + T.db(Math.sqrt(T.band(steady, 1500, 2e4))),
          lean: T.lean(steady),
        }
      }
      const east = { x: 6, y: 0, z: 0 }
      const out = {
        shore: await hear({ shore: 6 }, [], east),
        deck: await hear({ shore: 0 }, [], { ...east, open: 1 }),
        inland: await hear({}),
        forest: await hear({ gust: 1 }, trees),
        field: await hear({ gust: 1 }),
        night: await hear({ night: 1 }, trees),
        nightField: await hear({ night: 1 }),
        high: await hear({ height: 300 }),
        office: await hear({ shore: 6, indoors: true, room: 'office' }, [], east),
      }
      // 가장 긴 고리(9.1초, 빠르기 0.81이면 11.3초)가 한 바퀴 넘게 돈다
      const lap = async (night, t) => T.bake(13, { 0: (s) => s.set({ ...T.mixFor(scene({ shore: 6, night, gust: 1 })), room: 0.4 }, east, t) }, { seed: 3 })
      const [long, leafy] = [await lap(0, []), await lap(1, trees)]
      // 이 잣대가 정말 튀는 소리를 잡는지: 같은 소리에 작은 층(0.02, -34dB)을 하나 내어 본다
      const broken = long[0].slice()
      for (let i = 6 * T.RATE; i < broken.length; i++) broken[i] += 0.02
      const door = {}
      for (let t = 2; t < 9.9; t += 0.2)
        door[t.toFixed(1)] = (s) =>
          s.set(
            T.mixFor(scene({ shore: 20, indoors: Math.floor(t / 2) % 2 === 1, room: Math.floor(t / 2) % 2 ? 'office' : null, gust: 0.5 + 0.5 * Math.sin(t) })),
            east,
            trees,
          )
      const inOut = await T.bake(10, door, { seed: 3 })
      const flag = (p) =>
        T.bake(3, Object.fromEntries(Array.from({ length: 30 }, (_, i) => [(i / 10).toFixed(1), (s) => s.loop('flag', { x: 2, y: 5, z: -3 }, p)])), { seed: 3 })
      const car = async (v) =>
        T.stats(
          T.cut(
            await T.bake(
              4,
              Object.fromEntries(Array.from({ length: 39 }, (_, i) => [(i / 10).toFixed(1), (s) => s.loop('car', { x: 3, y: 0.5, z: -5 }, v, 3)])),
              { seed: 3 },
            ),
            2,
            4,
          ),
        )
      const cars = [await car(0), await car(10)]
      const ship = await T.bake(
        3,
        Object.fromEntries(Array.from({ length: 30 }, (_, i) => [(i / 10).toFixed(1), (s) => s.loop('ship', { x: -14, y: 5, z: -10 }, 1)])),
      )
      return {
        out,
        long: [long, leafy].map((ch) => ({ ...T.stats(T.cut(ch, 2, 13)), click: Math.max(T.click(ch[0], 2, 12.5), T.click(ch[1], 2, 12.5)) })),
        control: T.click(broken, 2, 12.5),
        inOut: { ...T.stats(inOut), click: Math.max(T.click(inOut[0], 1.5, 9.5), T.click(inOut[1], 1.5, 9.5)) },
        flag: [T.stats(T.cut(await flag(0.4), 1, 3)).rms, T.stats(T.cut(await flag(1), 1, 3)).rms],
        cars,
        ship: { ...T.stats(T.cut(ship, 1, 3)), lean: T.lean(T.cut(ship, 1, 3)) },
      }
    }),
    // 크기 손잡이와 켜고 끄기
    page('손잡이', async () => {
      const at = (v) => ({
        0: (s) => {
          s.volumes(v)
          s.set(T.mixFor({ shore: 5, height: 2, indoors: false, night: 0, gust: 0.5, room: null }), { x: 5, y: 0, z: 0 }, [])
        },
        3: (s) => s.play('doorClose', { x: 0, y: 1.7, z: -1 }),
      })
      const part = async (v) => {
        const ch = await T.bake(4.5, at(v))
        return { bed: T.stats(T.cut(ch, 2, 3)).rms, door: T.stats(T.cut(ch, 3.3, 3.7)).rms }
      }
      const mute = await T.bake(4, { ...at({ master: 1, ambience: 1, effects: 1 }), 2: (s) => s.open(false), 3.2: (s) => s.open(true) })
      return {
        full: await part({ master: 1, ambience: 1, effects: 1 }),
        noBed: await part({ master: 1, ambience: 0, effects: 1 }),
        noFx: await part({ master: 1, ambience: 1, effects: 0 }),
        none: await part({ master: 0, ambience: 1, effects: 1 }),
        muted: T.stats(T.cut(mute, 2.12, 3)),
        click: T.click(mute[0], 1.5, 3),
        // 손님의 기기에서 얼마나 무거운지: 다 켠 소리를 굽는 데 드는 시간
        cost: await Promise.all(
          [
            [true, false],
            [false, false],
            // 앱처럼 듣는 사람이 걷고 고개를 돌리며, 자리 계산이 쉬지 않을 때
            [true, true],
            [false, true],
          ].map(async ([hrtf, moving]) => {
            const t = performance.now()
            const on = (s) => {
              at({ master: 1, ambience: 1, effects: 1 })[0](s)
              s.room({ kind: 'court', area: 1375, height: 10.6 })
            }
            const plan = { 0: on }
            if (moving)
              for (let t = 0.016; t < 7.98; t += 0.016)
                plan[t.toFixed(3)] = (s) => s.listen({ x: t * 4, y: 1.7, z: 0 }, { x: Math.sin(t), y: 0, z: -Math.cos(t) }, T.up)
            await T.bake(8, plan, { hrtf })
            return (performance.now() - t) / 8000
          }),
        ),
      }
    }),
  ])
  const [fx, steps, place, rooms, beds, knobs] = all
  const n = (v, d = 1) => v.toFixed(d)
  const sound = (s) => s.bad === 0 && s.dc < 1e-3
  for (const [k, s] of Object.entries(fx.out))
    check(sound(s) && s.peak < -14 && s.peak > -32, `${k}: 꼭대기 ${n(s.peak)}dBFS, 평균 ${n(s.rms)}dB, 치우침 ${s.dc.toExponential(1)}`)
  check(sound(fx.storm) && fx.storm.peak < -1, `모든 소리를 한순간에 내도 넘치지 않는다: 꼭대기 ${n(fx.storm.peak, 2)}dBFS, 평균 ${n(fx.storm.rms)}dB`)
  check(Math.abs(fx.linear - 6.02) < 0.3, `작은 소리는 눌리지 않는다: 크기를 절반으로 하면 ${n(fx.linear, 2)}dB 작아진다`)
  console.log(
    '  발소리(밝기 Hz, 꼭대기 dB, 남는 시간 ms):',
    Object.entries(steps)
      .map(([k, s]) => `${k} ${s.hz}/${n(s.peak, 0)}/${s.ms}`)
      .join(', '),
  )
  check(
    Object.values(steps).every((s) => sound(s) && s.peak < -10 && s.peak > -32),
    '발소리는 모두 -32~-10dBFS 사이다',
  )
  const hz = (k) => steps[k].hz
  check(
    hz('grass') < hz('asphalt') * 0.8 && hz('grass') < hz('paving') * 0.7,
    `잔디(${hz('grass')})가 아스팔트(${hz('asphalt')})와 보도블록(${hz('paving')})보다 어둡다`,
  )
  check(hz('carpet') < hz('vinyl') * 0.8 && hz('vinyl') < hz('terrazzo'), `카펫(${hz('carpet')}) < 비닐(${hz('vinyl')}) < 테라조(${hz('terrazzo')})`)
  check(steps.deck.ms > steps.terrazzo.ms * 1.8, `철 갑판은 테라조보다 오래 울린다: ${steps.deck.ms} / ${steps.terrazzo.ms}ms`)
  for (const [k, name] of [
    ['plain', '가벼운 단계'],
    ['hrtf', '높은 단계'],
  ]) {
    const m = place.out[k]
    check(m.left < -3 && m.right > 3, `${name}: 버스가 지나가면 왼쪽(${n(m.left)}dB)에서 오른쪽(${n(m.right)}dB)으로 넘어간다`)
    check(m.click < CLICK, `${name}: 지나가는 동안 튀는 소리가 없다(${n(m.click)})`)
    const [a, c] = place.out[`${k}Turn`]
    check(a > 2.5 && c < -2.5, `${name}: 고개를 돌리면 좌우가 바뀐다(${n(a)} -> ${n(c)}dB)`)
  }
  check(
    place.far[2] - place.far[10] > 10 && place.far[10] - place.far[40] > 9,
    `멀수록 작다: 2m ${n(place.far[2])}, 10m ${n(place.far[10])}, 40m ${n(place.far[40])}dB`,
  )
  // 스스로 닮는 주기는 폭발 하나일 수도, 반 박자가 섞여 둘일 수도 있다
  const tuned = (got, want) => [1, 2].some((k) => Math.abs((got * k) / want - 1) < 0.05)
  check(
    tuned(place.idle, place.firing[0]) && tuned(place.cruise, place.firing[1]),
    `엔진의 높이: 공회전 ${n(place.idle)}Hz(정한 값 ${n(place.firing[0])}), 달릴 때 ${n(place.cruise)}Hz(${n(place.firing[1])}의 하나 또는 절반)`,
  )
  check(
    place.cruiseHz > place.idleHz * 1.2 && place.bus[1].rms > place.bus[0].rms + 2,
    `달리면 밝고 커진다: 밝기 ${n(place.idleHz, 0)} -> ${n(place.cruiseHz, 0)}Hz, 크기 ${n(place.bus[0].rms)} -> ${n(place.bus[1].rms)}dB`,
  )
  const [w, still] = [place.windows, place.bus[0].rms]
  check(
    w.slice(3).every(([f, d]) => tuned(f, place.firing[0]) && Math.abs(d - still) < 1.5) && w.every(([, d], i) => !i || d < w[i - 1][1] + 0.7),
    `버스가 서면 1.5초 안에 공회전으로 가라앉고 되살아나지 않는다(0.5초마다 ${w.map(([f, d]) => `${n(f, 0)}Hz ${n(d)}dB`).join(', ')})`,
  )
  check(
    place.crawl.every((v) => Math.abs(v - still) < 1),
    `초에 세 번만 그려도 부르는 동안 엔진이 끊기지 않는다(${place.crawl.map((v) => n(v)).join(', ')}dB)`,
  )
  check(place.gone < -70, `부르기를 멈춘 엔진은 잦아든다(${n(place.gone)}dB)`)
  const r = rooms.out
  console.log(
    '  울림(초, 꼬리 dB, 0.4초 뒤 dB):',
    Object.entries(r)
      .map(([k, v]) => `${k} ${n(v.rt, 2)}/${n(v.tail, 0)}/${n(v.late, 0)}`)
      .join(', '),
  )
  for (const [k, lo, hi] of [
    ['court', 1.6, 3.4],
    ['auditorium', 1, 2.6],
    ['stair', 0.8, 2],
    ['corridor', 0.4, 1.3],
    ['office', 0.2, 0.7],
    ['reading', 0.15, 0.65],
  ])
    check(r[k].rt > lo && r[k].rt < hi, `${k}의 잔향 ${n(r[k].rt, 2)}초(${lo}~${hi})`)
  check(r.court.late > r.corridor.late + 5 && r.corridor.late > r.office.late, '0.4초 뒤에 남은 소리: 체육관 > 복도 > 연구실')
  check(r.none.tail < -80, `밖에서는 울리지 않는다(${n(r.none.tail)}dB)`)
  check(
    sound(rooms.walk) && rooms.walk.click < CLICK && rooms.walk.changes > 7 && rooms.walk.peak > -40,
    `방을 ${rooms.walk.changes}번 옮겨 다녀도 울림이 튀지 않는다(${n(rooms.walk.click)}, 꼭대기 ${n(rooms.walk.peak)}dB)`,
  )
  const o = beds.out
  console.log(
    '  바탕(평균 dB, 밝기 Hz):',
    Object.entries(o)
      .map(([k, v]) => `${k} ${n(v.rms)}/${v.hz}`)
      .join(', '),
  )
  check(
    Object.values(o).every((v) => sound(v) && v.peak < -6 && v.rms < -20),
    '바탕 소리는 어디서나 평균 -20dB, 꼭대기 -6dB 아래다',
  )
  check(o.shore.rms > o.inland.rms + 4, `물가(${n(o.shore.rms)})가 뭍(${n(o.inland.rms)})보다 크다`)
  check(
    o.forest.rms > o.field.rms + 1.5 && o.forest.hz > o.field.hz,
    `숲(${n(o.forest.rms)}dB ${o.forest.hz}Hz)은 들판(${n(o.field.rms)}dB ${o.field.hz}Hz)보다 크고 밝다`,
  )
  check(o.shore.lean > 3 && Math.abs(o.deck.lean) < 1.5, `물가가 동쪽이면 오른쪽에서(${n(o.shore.lean)}dB), 갑판에서는 양쪽에서(${n(o.deck.lean)}dB) 난다`)
  check(o.forest.lean > 1.5, `나무가 동쪽에 많으면 오른쪽에서 난다(${n(o.forest.lean)}dB)`)
  check(
    o.night.bugs > o.nightField.bugs * 3 && o.night.bugs > 0.02,
    `밤의 나무 곁에서만 풀벌레가 운다: 3~5kHz의 몫 ${n(o.night.bugs * 100)}% / ${n(o.nightField.bugs * 100)}%`,
  )
  check(o.high.rms > o.inland.rms + 3, `높이 날면 바람이 커진다(${n(o.high.rms)}dB)`)
  check(
    o.office.rms < o.shore.rms - 6 && o.office.high < o.shore.high - 10,
    `물가의 방 안은 바깥보다 조용하고(${n(o.office.rms)} / ${n(o.shore.rms)}dB) 1.5kHz 위가 더 많이 준다(${n(o.office.high)} / ${n(o.shore.high)}dB)`,
  )
  check(beds.control > CLICK, `잣대 확인: 0.02짜리 층을 내면 ${n(beds.control)}로 잡힌다`)
  check(
    beds.long.every((v) => sound(v) && v.click < CLICK),
    `고리가 한 바퀴를 넘어도 튀는 소리가 없다(물가 ${n(beds.long[0].click)}, 밤의 숲 ${n(beds.long[1].click)})`,
  )
  check(sound(beds.inOut) && beds.inOut.click < CLICK, `안팎을 드나들어도 튀는 소리가 없다(${n(beds.inOut.click)})`)
  check(beds.flag[1] > beds.flag[0] + 6, `바람이 세면 깃발이 크게 펄럭인다(${n(beds.flag[0])} -> ${n(beds.flag[1])}dB)`)
  check(
    beds.cars.every(sound) && beds.cars[1].rms > beds.cars[0].rms + 5,
    `승용차는 달리면 바퀴 소리로 커진다(${n(beds.cars[0].rms)} -> ${n(beds.cars[1].rms)}dB)`,
  )
  check(sound(beds.ship) && beds.ship.lean < -3, `부두의 배는 그쪽(왼쪽)에서 난다(${n(beds.ship.lean)}dB, 크기 ${n(beds.ship.rms)}dB)`)
  const sum = 10 * Math.log10(10 ** (knobs.noBed.door / 10) + 10 ** (knobs.noFx.door / 10))
  check(knobs.noBed.bed < -80 && knobs.noBed.door > -45, `바탕 소리만 0으로: 바탕 ${n(knobs.noBed.bed)}dB, 문 ${n(knobs.noBed.door)}dB`)
  check(
    Math.abs(knobs.noFx.bed - knobs.full.bed) < 0.5 && Math.abs(sum - knobs.full.door) < 1,
    `효과음만 0으로: 바탕은 그대로 ${n(knobs.noFx.bed)}dB, 둘을 더하면 다 켠 크기와 같다(${n(sum)} / ${n(knobs.full.door)}dB)`,
  )
  check(knobs.none.bed < -80 && knobs.none.door < -80, '전체를 0으로 하면 아무것도 나지 않는다')
  check(knobs.muted.peak < -40 && knobs.click < CLICK, `끄면 0.12초 뒤 ${n(knobs.muted.peak)}dB이고 튀지 않는다(${n(knobs.click)})`)
  const pc = knobs.cost.map((v) => `${n(v * 100)}%`)
  check(
    Math.max(...knobs.cost) < 0.4,
    `소리를 다 켰을 때 드는 계산(실시간의 몫, 넷을 함께 구운 값): 서 있을 때 HRTF ${pc[0]}, 좌우만 ${pc[1]} / 걸을 때 ${pc[2]}, ${pc[3]}`,
  )
  check(errors.length === 0, `오류와 경고가 없다 ${[...new Set(errors)].slice(0, 3).join(' | ')}`)
  await b.close()
}

/** 층 파일의 머리말 */
const head = (name) => {
  const b = gunzipSync(readFileSync(join(root, `public/data/campus/${name}.bin`)))
  return JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString('utf8'))
}

const app = async () => {
  const free = await takeSlot()
  // 여기서부터 잰다. 화면의 자리를 기다린 시간은 시험이 걸린 시간이 아니다
  const from = Date.now()
  console.log('앱에서')
  const b = await launch()
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  p.on('console', (m) => (m.type() === 'error' || /소리 이름/.test(m.text())) && errors.push(m.text().slice(0, 300)))
  const ready = () => p.waitForFunction(() => window.__kmou?.ready, null, { timeout: 90000, polling: 200 })
  const state = () => p.evaluate(() => window.__kmou.features.find((f) => f.name === 'audio').state())
  await p.goto(`${base}?time=night&${arg('--q', 'quality=low')}`)
  await ready()
  check((await state()).context === 'suspended', '누르기 전에는 소리가 멈춰 있다')
  // 첫 누름에서 소리를 켜는 동안 화면이 멈칫하지 않는가
  const start = await p.evaluate(() => {
    const t = performance.now()
    window.dispatchEvent(new Event('touchend'))
    return performance.now() - t
  })
  check(start < 20, `첫 누름에서 소리를 켜는 시간 ${start.toFixed(0)}ms`)
  /** 한 자리에 서서 그쪽으로 W를 누르고 걷는다 */
  const stroll = async (from, to, ms = 1500) => {
    await p.evaluate(
      ([a, c]) => {
        const k = window.__kmou
        const y = a[1] ?? k.ground.at(a[0], a[2]) + 1.7
        k.camera.position.set(a[0], y, a[2])
        k.camera.lookAt(c[0], y, c[2])
        k.camera.updateMatrixWorld()
        k.controls.sync()
        k.controls.walking = true
      },
      [from, to],
    )
    await p.waitForTimeout(700)
    await ready()
    await p.keyboard.down('w')
    await p.waitForTimeout(ms)
    const s = await state()
    await p.keyboard.up('w')
    return s
  }
  // 실습선이 댄 부두 곁의 땅
  const ships = head('ships')
  const gang = ships.ships[0].gang
  const w = (q) => [ships.origin[0] + q[0], null, ships.origin[2] + q[1]]
  const [foot, top] = [w(gang.a), w(gang.b)]
  const d = [top[0] - foot[0], top[2] - foot[2]]
  const deck = await stroll([foot[0] - d[0] * 0.15, null, foot[2] - d[1] * 0.15], top, 4200)
  check(deck.context === 'running', `자판을 누르면 켜진다(${deck.context})`)
  check(deck.trod === 'deck', `현문 사다리와 갑판은 철판 소리다(${deck.trod})`)
  check(deck.loops.includes('ship:0'), `부두의 배에서 발전기 소리가 난다(${deck.loops})`)
  // 방: 복도, 계단실, 열람실에서 바닥과 울림이 그 방의 것인지
  // 바닥재는 건물의 나이에 따라 다르므로 층 파일에 적힌 것을 읽어 견준다
  const SOUND = { terrazzo: 'terrazzo', vinyl_beige: 'vinyl', vinyl_gray: 'vinyl', carpet: 'carpet', wood_floor: 'wood' }
  for (const [file, kind, cls] of [
    ['int_B1_2', 'corridor', 'corridor'],
    ['int_B3a_1', 'reading', 'dry'],
    ['int_B1_2', 'lecture', 'plain'],
  ]) {
    const h = head(file)
    const area = (q) => Math.abs(q.reduce((s, [x, z], i) => s + x * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * z, 0))
    const room = h.rooms.filter((q) => q.kind === kind).sort((x, y) => area(y.poly) - area(x.poly))[0]
    // 가장 긴 변을 따라 방의 가운데를 걷는다
    const n = room.poly.length
    const c = [0, 1].map((i) => room.poly.reduce((s, q) => s + q[i] / n, 0))
    const at = [h.origin[0] + c[0], h.y + 1.7, h.origin[2] + c[1]]
    const [a, e] = room.poly
      .map((q, i) => [q, room.poly[(i + 1) % n]])
      .sort((x, y) => Math.hypot(y[0][0] - y[1][0], y[0][1] - y[1][1]) - Math.hypot(x[0][0] - x[1][0], x[0][1] - x[1][1]))[0]
    const s = await stroll(at, [at[0] + e[0] - a[0], at[1], at[2] + e[1] - a[1]], 1300)
    const floor = SOUND[room.floor]
    check(s.trod === floor && (s.reverb ?? '').startsWith(cls), `${kind}: 바닥 ${room.floor}, 발소리 ${s.trod}, 울림 ${s.reverb}`)
  }
  // 버스 곁에서는 엔진 소리가 난다
  const bus = await p.evaluate(() => window.__kmou.scene.getObjectByName('campus-bus')?.position.toArray())
  const near = await stroll([bus[0] + 6, null, bus[2] + 6], [bus[0] + 60, null, bus[2] + 60], 500)
  check(near.loops.includes('bus:0'), `버스 곁에서 엔진 소리가 난다(${near.loops})`)
  const ground = await p.evaluate(() => {
    const k = window.__kmou
    const f = k.features.find((q) => q.surface)
    const keep = k.camera.position.clone()
    const count = {}
    for (let x = -500; x < 500; x += 10)
      for (let z = -500; z < 500; z += 10) {
        if (!k.ground.isLand(x, z)) continue
        k.camera.position.set(x, 0, z)
        k.camera.updateMatrixWorld()
        const s = f.surface() ?? 'null'
        count[s] = (count[s] ?? 0) + 1
      }
    k.camera.position.copy(keep)
    k.camera.updateMatrixWorld()
    return count
  })
  const known = Object.entries(ground).reduce((s, [k, v]) => s + (k === 'null' ? 0 : v), 0)
  check(Object.keys(ground).length >= 5 && known / (known + (ground.null ?? 0)) > 0.97, `캠퍼스의 땅은 바닥을 안다: ${JSON.stringify(ground)}`)
  // 물소리의 방향: 땅의 여러 자리에서, 2m씩 72방향으로 찾은 가장 가까운 물가와 견준다
  const shore = await p.evaluate(async () => {
    const { nearestShore } = await import('/src/features/audio/lib/shore.ts')
    const { ground } = window.__kmou
    const wet = (x, z) => ground.at(x, z) <= 0.05
    const off = []
    const far = []
    const cost = []
    for (let x = -590; x < 600; x += 30)
      for (let z = -590; z < 600; z += 30) {
        if (wet(x, z)) continue
        let [r, sx, sz] = [2, 0, 0]
        for (; r <= 150 && !sx && !sz; r += 2)
          for (let k = 0; k < 72; k++) {
            const [c, s] = [Math.cos((k * Math.PI) / 36), Math.sin((k * Math.PI) / 36)]
            if (wet(x + c * r, z + s * r)) ((sx += c), (sz += s))
          }
        if (!sx && !sz) continue
        const t = performance.now()
        const s = nearestShore(wet, x, z)
        cost.push(performance.now() - t)
        const d = Math.abs(Math.atan2(s.z - z, s.x - x) - Math.atan2(sz, sx)) % (2 * Math.PI)
        off.push((Math.min(d, 2 * Math.PI - d) * 180) / Math.PI)
        far.push(Math.abs(s.far - (r - 2)))
      }
    const at = (v, q) => v.sort((a, b) => a - b)[Math.floor((v.length - 1) * q)]
    return {
      n: off.length,
      mid: at(off, 0.5),
      wide: off.filter((v) => v > 45).length / off.length,
      back: off.filter((v) => v > 90).length / off.length,
      far: at(far, 0.95),
      ms: at(cost, 0.95),
    }
  })
  check(
    shore.mid < 10 && shore.wide < 0.07 && shore.far < 8,
    `물소리의 방향(${shore.n}곳): 가운데 오차 ${shore.mid.toFixed(0)}도, 45도 넘는 곳 ${(shore.wide * 100).toFixed(1)}%, 90도 넘는 곳 ${(shore.back * 100).toFixed(1)}%, 거리 오차(95%) ${shore.far.toFixed(1)}m, 한 번에 ${shore.ms.toFixed(2)}ms`,
  )
  // 화면이 느려도(초에 네 번) 부르는 소리는 끊겼다 다시 시작하지 않는다. 다시 시작하면 자리(PannerNode)를 새로 만든다. 물결이나 갈매기가 하나쯤 낄 수 있다
  const kept = await p.evaluate(async () => {
    const make = BaseAudioContext.prototype.createPanner
    let made = 0
    BaseAudioContext.prototype.createPanner = function () {
      made++
      return make.call(this)
    }
    const end = performance.now() + 3000
    while (performance.now() < end) {
      await new Promise((r) => requestAnimationFrame(r))
      const t = performance.now()
      while (performance.now() - t < 250);
    }
    BaseAudioContext.prototype.createPanner = make
    return { made, loops: window.__kmou.features.find((f) => f.name === 'audio').state().loops }
  })
  check(
    kept.made <= 2 && kept.loops.length >= 3,
    `초에 네 번만 그려도 이어지는 소리(${kept.loops})가 다시 시작하지 않는다: 3초에 새로 만든 자리 ${kept.made}개`,
  )
  // 크기 손잡이: 바로 적용되고 다시 열어도 남는다
  await p.click(`button[aria-label="소리와 그래픽 설정"]`)
  const rows = p.locator('.volume')
  check((await rows.count()) === 3, '설정에 소리 크기 손잡이가 셋 있다')
  await rows.nth(1).locator('input').fill('35')
  // 손잡이에 초점이 남아 있어도 자판은 먹는다
  await rows.nth(1).locator('input').focus()
  const walking = () => p.evaluate(() => [document.activeElement.type, window.__kmou.controls.walking])
  const [before, after] = [await walking(), (await p.keyboard.press('f'), await walking())]
  check(before[0] === 'range' && after[0] === 'range' && before[1] !== after[1], `손잡이를 옮긴 뒤에도 F가 먹는다(${before} -> ${after})`)
  mkdirSync(join(root, 'work/shots'), { recursive: true })
  await p.screenshot({ path: join(root, 'work/shots/audio_sheet.png') })
  await p.setViewportSize({ width: 375, height: 812 })
  await p.waitForTimeout(400)
  const over = await p.evaluate(() => {
    const b = document.querySelector('.sheet').getBoundingClientRect()
    return b.left >= 0 && b.right <= innerWidth && [...document.querySelectorAll('.volume')].every((e) => e.scrollWidth <= e.clientWidth + 1)
  })
  await p.screenshot({ path: join(root, 'work/shots/audio_sheet_phone.png') })
  check(over, '휴대폰 폭에서도 창과 손잡이가 화면을 넘지 않는다')
  await p.setViewportSize({ width: 1280, height: 800 })
  const saved = await p.evaluate(() => localStorage.getItem('kmou.volume'))
  check(JSON.parse(saved ?? '{}').ambience === 0.35, `저장된 값 ${saved}`)
  // 가려진 탭에서는 멈추고, 돌아오면 이어진다
  const hide = async (v) => {
    await p.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h })
      document.dispatchEvent(new Event('visibilitychange'))
    }, v)
    await p.waitForTimeout(500)
    return (await state()).context
  }
  const [off, back] = [await hide(true), await hide(false)]
  check(off === 'suspended' && back === 'running', `탭을 가리면 ${off}, 돌아오면 ${back}`)
  await p.click('button[aria-label="소리 끄기"]')
  await p.waitForTimeout(400)
  const muted = (await state()).context
  await p.click('button[aria-label="소리 켜기"]')
  await p.waitForTimeout(400)
  check(muted === 'suspended' && (await state()).context === 'running', `소리를 끄면 ${muted}, 다시 켜면 이어진다`)
  // 소리 장치가 없는 기기: 만들다 예외가 나도 앱은 열려야 한다
  await p.addInitScript(() => {
    window.AudioContext = class {
      constructor() {
        throw new DOMException('no audio hardware', 'NotSupportedError')
      }
    }
  })
  await p.reload()
  await ready()
  await p.keyboard.press('f')
  check((await state()).context === null, '소리 장치를 열지 못해도 앱은 소리 없이 열린다')
  await p.click(`button[aria-label="소리와 그래픽 설정"]`)
  check((await rows.nth(1).locator('input').inputValue()) === '35', '다시 열어도 소리 크기가 남아 있다')
  check(errors.length === 0, `오류가 없다 ${errors.slice(0, 3).join(' | ')}`)
  console.log(`  앱에서 걸린 시간 ${((Date.now() - from) / 1000).toFixed(0)}초`)
  await b.close()
  free()
}

// 화면을 띄우지 않는 쪽과 띄우는 쪽은 서로 기다릴 까닭이 없다
if (only.includes('bake')) await bake()
if (only.includes('app')) await app()
console.log(fails.length ? `실패 ${fails.length}개` : '모두 통과', `${((Date.now() - t0) / 1000).toFixed(0)}초`)
process.exit(fails.length ? 1 : 0)
