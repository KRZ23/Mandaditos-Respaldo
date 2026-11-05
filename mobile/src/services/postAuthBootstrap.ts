// Orquestador de lo que tiene que estar listo entre "sesión abierta" y "mapa"
// (docs/loading_states_policy.md §2). Lógica pura: no sabe de React ni de
// pantallas, y el reloj se inyecta, así `scripts/probar-carga.ts` la prueba con
// un reloj falso.
//
// Reglas (handoff, Fase 2B):
// - Todas las tareas corren en PARALELO.
// - La pantalla se ve al menos `minVisibleMs`, aunque todo responda al instante.
// - Un fallo de red o servidor se reintenta solo, con espera creciente.
// - Pasado `slowMs` —o agotados los reintentos de una tarea— pasa al estado
//   lento. Las tareas NO se cancelan: si terminan, se sigue sin que nadie toque.
// - "Reintentar" vuelve al estado normal, reinicia el umbral y vuelve a correr
//   SOLO lo que falló.
// - Un fallo de sesión (401/403) no es "revisa tu conexión": corta todo y avisa.

export interface BootstrapTask {
  id: string
  run: () => Promise<void>
}

export interface BootstrapClock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export type BootstrapPhase = 'running' | 'slow' | 'done' | 'session-error' | 'cancelled'

export interface BootstrapOptions {
  tasks: BootstrapTask[]
  clock?: BootstrapClock
  minVisibleMs: number
  slowMs: number
  taskTimeoutMs: number
  retryDelaysMs: readonly number[]
  onPhase: (phase: BootstrapPhase) => void
}

type TaskState = 'pending' | 'ok' | 'failed'

export const realClock: BootstrapClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
}

/** ¿El error es de la SESIÓN y no de la red? Ahí reintentar no arregla nada. */
export function isSessionError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status
  return status === 401 || status === 403
}

export class TaskTimeoutError extends Error {
  constructor(id: string, ms: number) {
    super(`La tarea ${id} no respondió en ${ms} ms`)
  }
}

export class PostAuthBootstrap {
  private readonly o: Required<BootstrapOptions>
  private readonly state = new Map<string, TaskState>()
  /** Cada corrida de una tarea lleva un número: la respuesta de una vieja se ignora. */
  private readonly generation = new Map<string, number>()
  private readonly timers = new Set<unknown>()
  private startedAt = 0
  private slowTimer: unknown = null
  private phase: BootstrapPhase = 'running'

  constructor(options: BootstrapOptions) {
    this.o = { clock: realClock, ...options }
  }

  getPhase(): BootstrapPhase {
    return this.phase
  }

  start(): void {
    this.startedAt = this.o.clock.now()
    this.armSlowTimer()
    for (const task of this.o.tasks) this.launch(task)
    this.checkDone()
  }

  /** El botón "Reintentar": vuelve al estado normal y corre solo lo fallido. */
  retry(): void {
    if (this.phase !== 'slow') return
    this.setPhase('running')
    this.armSlowTimer()
    for (const task of this.o.tasks) {
      if (this.state.get(task.id) === 'failed') this.launch(task)
    }
  }

  /** La pantalla se desmonta: nadie más escucha. */
  cancel(): void {
    if (this.phase === 'done' || this.phase === 'session-error') return
    this.setPhase('cancelled')
    this.clearTimers()
  }

  // -------------------------------------------------------------------------

  private launch(task: BootstrapTask): void {
    this.state.set(task.id, 'pending')
    const gen = (this.generation.get(task.id) ?? 0) + 1
    this.generation.set(task.id, gen)
    void this.attempt(task, gen, 0)
  }

  private async attempt(task: BootstrapTask, gen: number, tries: number): Promise<void> {
    if (this.isOver() || this.generation.get(task.id) !== gen) return
    try {
      await this.withTimeout(task)
      if (this.isOver() || this.generation.get(task.id) !== gen) return
      this.state.set(task.id, 'ok')
      this.checkDone()
    } catch (err) {
      if (this.isOver() || this.generation.get(task.id) !== gen) return
      if (isSessionError(err)) {
        this.setPhase('session-error')
        this.clearTimers()
        return
      }
      const wait = this.o.retryDelaysMs[tries]
      if (wait === undefined) {
        // Sin más reintentos automáticos: la persona decide con "Reintentar".
        this.state.set(task.id, 'failed')
        if (this.phase === 'running') this.setPhase('slow')
        return
      }
      this.later(() => void this.attempt(task, gen, tries + 1), wait)
    }
  }

  private withTimeout(task: BootstrapTask): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false
      const handle = this.later(() => {
        if (settled) return
        settled = true
        reject(new TaskTimeoutError(task.id, this.o.taskTimeoutMs))
      }, this.o.taskTimeoutMs)
      task.run().then(
        () => {
          if (settled) return
          settled = true
          this.forget(handle)
          resolve()
        },
        (err) => {
          if (settled) return
          settled = true
          this.forget(handle)
          reject(err)
        },
      )
    })
  }

  private checkDone(): void {
    if (this.isOver()) return
    for (const task of this.o.tasks) {
      if (this.state.get(task.id) !== 'ok') return
    }
    const remaining = this.o.minVisibleMs - (this.o.clock.now() - this.startedAt)
    if (remaining > 0) {
      this.later(() => this.finish(), remaining)
      return
    }
    this.finish()
  }

  private finish(): void {
    if (this.isOver()) return
    this.clearTimers()
    this.setPhase('done')
  }

  private armSlowTimer(): void {
    if (this.slowTimer !== null) this.forget(this.slowTimer)
    this.slowTimer = this.later(() => {
      this.slowTimer = null
      if (this.phase === 'running') this.setPhase('slow')
    }, this.o.slowMs)
  }

  private isOver(): boolean {
    return this.phase === 'done' || this.phase === 'session-error' || this.phase === 'cancelled'
  }

  private setPhase(phase: BootstrapPhase): void {
    if (this.phase === phase) return
    this.phase = phase
    this.o.onPhase(phase)
  }

  private later(fn: () => void, ms: number): unknown {
    const handle = this.o.clock.setTimeout(() => {
      this.timers.delete(handle)
      fn()
    }, ms)
    this.timers.add(handle)
    return handle
  }

  private forget(handle: unknown): void {
    this.o.clock.clearTimeout(handle)
    this.timers.delete(handle)
  }

  private clearTimers(): void {
    for (const h of this.timers) this.o.clock.clearTimeout(h)
    this.timers.clear()
    this.slowTimer = null
  }
}
