// Pruebas de la pantalla de carga posterior al login (docs/carga_handoff).
//
//   cd mobile && npx tsx scripts/probar-carga.ts
//
// Lee el código real: el motor de movimiento (`loadingMotion.ts`) y el
// orquestador (`postAuthBootstrap.ts`), este último con un reloj falso, así las
// esperas de 8 y 20 s corren en milisegundos.

import {
  advance,
  dotAt,
  easeInOut,
  initialClock,
  phraseAt,
  roadOffset,
  streakAt,
  swayAt,
} from '../src/screens/loading/loadingMotion'
import { LOADING_GEOMETRY, LOADING_TIMING } from '../src/screens/loading/loadingConfig'
import {
  PostAuthBootstrap,
  isSessionError,
  type BootstrapClock,
  type BootstrapPhase,
  type BootstrapTask,
} from '../src/services/postAuthBootstrap'

let fails = 0
const check = (name: string, cond: boolean, detail = '') => {
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!cond) fails++
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps

// ── Motor de movimiento ─────────────────────────────────────────────────────
console.log('\nMotor de movimiento')
{
  const tileH = LOADING_GEOMETRY.phone.tileHeight
  const v = tileH / LOADING_TIMING.roadSeconds.normal
  check('calle: offset en t=0 y t=tileH/v coincide (sin costura)', near(roadOffset(0, v, tileH), roadOffset(tileH / v, v, tileH), 1e-9))
  check('calle: a mitad de periodo baja medio tile', near(roadOffset(tileH / v / 2, v, tileH), tileH / 2, 1e-9))
  check('calle: velocidad normal ≈ 117.6 dp/s', near(v, 117.647, 1e-3), v.toFixed(3))
  check('calle: velocidad lenta ≈ 54 dp/s', near(tileH / LOADING_TIMING.roadSeconds.slow, 54.05, 1e-2))

  // `advance` frame a frame tiene que dar lo mismo que la fórmula cerrada.
  let c = initialClock()
  for (let i = 0; i < 600; i++) c = advance(c, 1 / 60, v, tileH, 2.2, 1)
  check('reloj: 600 frames a 60 Hz = 10 s', near(c.t, 10, 1e-9))
  check('reloj: la calle acumulada coincide con (t·v) mod tileH', near(c.road, roadOffset(10, v, tileH), 1e-6))

  // Pasar a lento no hace saltar la calle: la posición sigue desde donde estaba.
  const antes = c.road
  const despues = advance(c, 1 / 60, tileH / LOADING_TIMING.roadSeconds.slow, tileH, 3.6, 0.5).road
  check('reloj: al pasar a lento la calle no salta', Math.abs(despues - antes) < 2, `${(despues - antes).toFixed(2)} dp`)

  const s0 = swayAt(0, 3, 1.2)
  const sHalf = swayAt(0.5, 3, 1.2)
  check('moto: en fase 0 está a −3 dp y −1.2°', near(s0.x, -3) && near(s0.rotate, -1.2))
  check('moto: a mitad de periodo está a +3 dp y +1.2°', near(sHalf.x, 3) && near(sHalf.rotate, 1.2))

  const { from, to } = LOADING_GEOMETRY.phone.streak
  check('rayita: al empezar el ciclo, arriba e invisible', near(streakAt(0, 0, 0.9, from, to).y, from) && near(streakAt(0, 0, 0.9, from, to).opacity, 0))
  check('rayita: al 25 % del periodo, opacidad .5', near(streakAt(0.225, 0, 0.9, from, to).opacity, 0.5))
  check('rayita: antes de su retraso no se ve', streakAt(0.1, 0.3, 0.9, from, to).opacity === 0)

  check('ease-in-out: extremos y simetría', easeInOut(0) === 0 && easeInOut(1) === 1 && near(easeInOut(0.5), 0.5, 1e-4))
  const dPico = dotAt(0.48, 0, 1.2)
  const dReposo = dotAt(1.08, 0, 1.2)
  check('punto: en el 40 % del periodo, tamaño y opacidad plenos', near(dPico.scale, 1, 1e-4) && near(dPico.opacity, 1, 1e-4))
  check('punto: en el tramo de reposo (80–100 %) queda en .55 / .35', near(dReposo.scale, 0.55) && near(dReposo.opacity, 0.35))

  check('frase 0: visible a los 1.5 s', phraseAt(1.5, 0, 2.4, 7.2).opacity === 1)
  check('frase 1: invisible antes de los 2.4 s', phraseAt(2.0, 1, 2.4, 7.2).opacity === 0)
  check('frase 1: visible a los 3.5 s', phraseAt(3.5, 1, 2.4, 7.2).opacity === 1)
  check('frase 0: ya salió a los 3.0 s', phraseAt(3.0, 0, 2.4, 7.2).opacity === 0)
  // Nunca hay dos frases enteras a la vez.
  let solape = false
  for (let t = 0; t < 30; t += 0.01) {
    const visibles = [0, 1, 2].filter((k) => phraseAt(t, k, 2.4, 7.2).opacity > 0.99).length
    if (visibles > 1) solape = true
  }
  check('frases: nunca dos a opacidad plena a la vez', !solape)
}

// ── Orquestador ────────────────────────────────────────────────────────────

/** Reloj falso: los timers corren al avanzar, en orden, sin esperar de verdad. */
class FakeClock implements BootstrapClock {
  private t = 0
  private seq = 0
  private timers = new Map<number, { at: number; fn: () => void }>()
  now() {
    return this.t
  }
  setTimeout(fn: () => void, ms: number) {
    const id = ++this.seq
    this.timers.set(id, { at: this.t + ms, fn })
    return id
  }
  clearTimeout(h: unknown) {
    this.timers.delete(h as number)
  }
  async advance(ms: number) {
    const end = this.t + ms
    for (;;) {
      await flush()
      let next: [number, { at: number; fn: () => void }] | null = null
      for (const e of this.timers) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e
      if (!next) break
      this.timers.delete(next[0])
      this.t = next[1].at
      next[1].fn()
    }
    this.t = end
    await flush()
  }
}
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

/** Una tarea que se resuelve o falla cuando la prueba lo diga. */
function controlada(id: string) {
  let resolve!: () => void
  let reject!: (e: unknown) => void
  let runs = 0
  const task: BootstrapTask = {
    id,
    run: () => {
      runs++
      return new Promise<void>((res, rej) => {
        resolve = res
        reject = rej
      })
    },
  }
  return { task, ok: () => resolve(), fail: (e: unknown) => reject(e), runs: () => runs }
}

function montar(tasks: BootstrapTask[], clock: FakeClock) {
  const fases: BootstrapPhase[] = []
  const boot = new PostAuthBootstrap({
    tasks,
    clock,
    minVisibleMs: 800,
    slowMs: 8_000,
    taskTimeoutMs: 20_000,
    retryDelaysMs: [1_000, 2_000, 4_000],
    onPhase: (p) => fases.push(p),
  })
  boot.start()
  return { boot, fases }
}

async function pruebas() {
  console.log('\nOrquestador')

  {
    const clock = new FakeClock()
    const a = controlada('a')
    const b = controlada('b')
    const { boot, fases } = montar([a.task, b.task], clock)
    check('arranca las tareas en paralelo', a.runs() === 1 && b.runs() === 1)
    a.ok()
    b.ok()
    await clock.advance(100)
    check('rápidas: no termina antes del mínimo visible', boot.getPhase() === 'running', `t=100 → ${boot.getPhase()}`)
    await clock.advance(700)
    check('rápidas: termina al cumplir los 800 ms', boot.getPhase() === 'done' && fases.at(-1) === 'done')
  }

  {
    const clock = new FakeClock()
    const a = controlada('a')
    const { boot } = montar([a.task], clock)
    await clock.advance(7_999)
    check('lenta: a los 7.999 s sigue en normal', boot.getPhase() === 'running')
    await clock.advance(1)
    check('lenta: a los 8 s pasa a "tarda más"', boot.getPhase() === 'slow')
    a.ok()
    await clock.advance(10)
    check('lenta: si termina después, sigue sola (sin tocar Reintentar)', boot.getPhase() === 'done')
  }

  {
    const clock = new FakeClock()
    let runs = 0
    const falla: BootstrapTask = {
      id: 'red',
      run: () => {
        runs++
        return Promise.reject({ status: 0, message: 'Network error' })
      },
    }
    const ok = controlada('ok')
    const { boot, fases } = montar([falla, ok.task], clock)
    ok.ok()
    await clock.advance(1_000)
    check('fallo de red: reintenta solo con espera (1 s)', runs === 2, `intentos=${runs}`)
    await clock.advance(6_000)
    check('fallo de red: agotados los reintentos (1+3) pasa a lento', runs === 4 && boot.getPhase() === 'slow', `intentos=${runs}`)
    const okAntes = ok.runs()
    boot.retry()
    check('Reintentar: vuelve al estado normal', boot.getPhase() === 'running' && fases.includes('running'))
    check('Reintentar: corre solo lo que falló', ok.runs() === okAntes && runs === 5)
  }

  {
    // Una tarea que sigue en curso (ni ok ni fallida): Reintentar no la
    // relanza, pero sí vuelve a dar 8 s completos antes de mostrar "lento".
    const clock = new FakeClock()
    const a = controlada('colgando')
    const { boot } = montar([a.task], clock)
    await clock.advance(8_000)
    check('umbral: lento a los 8 s', boot.getPhase() === 'slow')
    await clock.advance(3_000)
    boot.retry()
    await clock.advance(7_999)
    check('Reintentar: el umbral se reinicia (7.999 s después sigue normal)', boot.getPhase() === 'running')
    await clock.advance(1)
    check('Reintentar: y a los 8 s vuelve a "lento"', boot.getPhase() === 'slow')
    check('Reintentar: no relanza lo que sigue en curso', a.runs() === 1)
  }

  {
    const clock = new FakeClock()
    let n = 0
    const sana: BootstrapTask = {
      id: 'recupera',
      run: () => (++n < 2 ? Promise.reject({ status: 503 }) : Promise.resolve()),
    }
    const { boot } = montar([sana], clock)
    await clock.advance(1_000)
    check('fallo pasajero: el reintento automático lo resuelve sin mostrar "lento"', boot.getPhase() === 'done', `${boot.getPhase()} tras ${n} intentos`)
  }

  {
    const clock = new FakeClock()
    const a = controlada('a')
    const { boot, fases } = montar([a.task], clock)
    a.fail({ status: 401, message: 'Unauthorized' })
    await clock.advance(10)
    check('sesión inválida (401): corta sin pasar a "revisa tu conexión"', boot.getPhase() === 'session-error' && !fases.includes('slow'))
    check('isSessionError: 401 y 403 sí, 500 y red no', isSessionError({ status: 401 }) && isSessionError({ status: 403 }) && !isSessionError({ status: 500 }) && !isSessionError({ status: 0 }))
  }

  {
    const clock = new FakeClock()
    const a = controlada('colgada')
    const { boot } = montar([a.task], clock)
    await clock.advance(20_000)
    check('timeout: una tarea colgada a los 20 s se vuelve fallo reintentable', a.runs() === 1 && boot.getPhase() === 'slow')
    await clock.advance(1_000)
    check('timeout: y se reintenta sola', a.runs() === 2)
  }

  {
    const clock = new FakeClock()
    const a = controlada('a')
    const { boot, fases } = montar([a.task], clock)
    boot.cancel()
    a.ok()
    await clock.advance(5_000)
    check('cancelar (pantalla desmontada): no navega después', boot.getPhase() === 'cancelled' && !fases.includes('done'))
  }

  console.log(fails === 0 ? '\nTodo bien.' : `\n${fails} fallo(s).`)
  process.exit(fails === 0 ? 0 : 1)
}

void pruebas()
