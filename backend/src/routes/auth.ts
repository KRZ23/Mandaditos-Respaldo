import { Router, Request, Response } from 'express'
// `bcrypt` nativo y no `bcryptjs` (2026-10-07). El de JavaScript puro hashea en
// el mismo hilo que atiende todas las peticiones: con k6, 290 logins en 10 s
// dejaron 201 sin respuesta en 60 s y subieron a 14 s el p95 de TODA la API.
// El nativo hace el trabajo en el pool de hilos de libuv y el hilo principal
// sigue atendiendo. Mismo formato `$2b$`: los hashes existentes siguen valiendo.
// Ver docs/03-pruebas-rendimiento.md §3.5.
import bcrypt from 'bcrypt'
import { randomBytes } from 'crypto'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { ACTIVE_ORDER_STATUSES } from '../services/bids'
import {
  generateToken,
  requireAuth,
  getSuspensionInfo,
  mensajeDeSuspension,
} from '../middleware/auth'
import {
  authLimiter,
  googleLimiter,
  registerLimiter,
  verifyEmailLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  refreshLimiter,
} from '../middleware/rateLimit'
import { estadoInicial } from '../config/accounts'
import {
  DNI_RE,
  MENSAJE_CELULAR,
  MENSAJE_FECHA,
  datosPorCorregir,
  mensajeNombre,
  motivoCelular,
  motivoFechaNacimiento,
  motivoNombre,
  normalizarCelular,
  normalizarNombre,
} from '../config/identidad'

/**
 * Nombre o apellido escrito por la persona (2026-11-09): sin "G G", "asd" ni
 * dígitos. Se guarda normalizado (sin espacios dobles). Ver `config/identidad.ts`.
 */
const nombreZ = (campo: 'nombres' | 'apellidos') =>
  z
    .string({ required_error: `Ingresa tus ${campo}` })
    .transform(normalizarNombre)
    .superRefine((v, ctx) => {
      const motivo = motivoNombre(v)
      if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: mensajeNombre(motivo, campo) })
    })

/**
 * Celular del registro, de Google y del perfil (2026-11-14). Antes era
 * `z.string().min(1)` y entraban "999999999" o "91416121 7". Se guarda como
 * 9 dígitos. Ver `motivoCelular` en `config/identidad.ts`.
 */
const celularZ = () =>
  z
    .string({ required_error: MENSAJE_CELULAR.formato })
    .transform(normalizarCelular)
    .superRefine((v, ctx) => {
      const motivo = motivoCelular(v)
      if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: MENSAJE_CELULAR[motivo] })
    })

/** El administrador queda fuera, como en la compuerta de términos: es un rol operativo. */
const porCorregir = (u: Pick<DbUser, 'role' | 'first_name' | 'last_name' | 'phone'>) =>
  u.role === 'PLATFORM_ADMIN' ? [] : datosPorCorregir(u)
import { sendPasswordResetEmail, sendAccountExistsEmail } from '../services/mailer'
import { clientIdsGoogle, TokenGoogleInvalido, verificarIdTokenGoogle } from '../services/googleTokens'
import {
  emitirCodigo,
  cuentaSinVerificar,
  verificarCodigo,
  REENVIO_SEGUNDOS,
} from '../services/emailVerification'
import {
  createResetToken,
  resetPassword,
  buscarEnlaceVigente,
  InvalidResetTokenError,
} from '../services/resetPassword'
import { paginaActivacion } from '../views/activarCuenta'
import { createRefreshToken, consumeRefreshToken, revokeRefreshToken } from '../services/refreshTokens'
import { cambiarDeModo, CambioDeRolError } from '../services/cambioDeRol'
import { getIo } from '../ws/io'
import { borrarCookieRefresh, refreshDeCookie, responderSesion } from '../services/webSession'
import type { DbUser } from '../types/db'

const router = Router()

/**
 * Coste del hasheo. 12 en vez de 10: cada punto duplica el trabajo, y lo que
 * para quien inicia sesión son ~200 ms, para quien prueba un diccionario robado
 * multiplica por cuatro el tiempo de toda la campaña.
 *
 * Los hashes que ya existen con coste 10 siguen validando —el coste va dentro
 * del propio hash—, así que esto solo aplica a contraseñas nuevas.
 */
const SALT_ROUNDS = 12

/**
 * Hash de relleno para cuando el correo no existe, y así el login tarda lo
 * mismo en los dos casos.
 *
 * Se calcula al arrancar sobre 32 bytes aleatorios, en vez de pegar un hash
 * literal: nadie —ni quien lea el código— conoce la contraseña que le
 * corresponde, y el coste es exactamente el mismo que el de un hash real, que
 * es justo lo que tiene que ser para que los tiempos no se distingan.
 */
const DUMMY_HASH = bcrypt.hashSync(randomBytes(32).toString('hex'), SALT_ROUNDS)

/**
 * Piso de tiempo para las respuestas de login fallido.
 *
 * El hash de relleno iguala el trabajo, pero no lo iguala del todo: un hash
 * guardado con coste 10 se verifica cuatro veces más rápido que el de relleno,
 * que usa el coste actual, y esa diferencia se mide desde fuera —medida acá:
 * 0.20 s contra 0.42 s—. El rehasheo progresivo la cierra con el tiempo; este
 * piso la cierra ahora y la deja cerrada aunque el coste vuelva a cambiar.
 *
 * Solo aplica a los fallos: quien acierta la contraseña no gana nada esperando,
 * y su respuesta ya no revela si el correo existía.
 */
const MIN_FAILED_LOGIN_MS = 600

async function padResponseTime(startedAt: number, minMs: number = MIN_FAILED_LOGIN_MS): Promise<void> {
  const restante = minMs - (Date.now() - startedAt)
  if (restante > 0) await new Promise((resolve) => setTimeout(resolve, restante))
}

/** Columnas de `users` que arman una sesión. Mismas para login y verificación. */
const COLUMNAS_SESION =
  'id, email, password_hash, first_name, last_name, phone, role, token_version, account_status, photo_file_name, terms_version, email_verification_required, email_verified_at, is_driver, driver_terms_version'

async function insigniasActivas(userId: string): Promise<Array<{ code: string; title: string; description: string }>> {
  const filas = await query<{ code: string; title: string; description: string }>(
    `SELECT bc.code, bc.title, bc.description
       FROM user_badges ub
       JOIN badge_catalog bc ON bc.id = ub.badge_id
      WHERE ub.user_id = $1 AND ub.revoked_at IS NULL
      ORDER BY ub.granted_at`,
    [userId],
  )
  return filas
}

/**
 * Lo que devuelve abrir una sesión.
 *
 * Ciclo 76: la verificación de correo abre la sesión igual que el login, con
 * el mismo payload, así la app no distingue de dónde vino.
 */
/**
 * ¿Maneja algún comercio? Lo decide la pertenencia, no el rol: una cuenta de
 * cliente vinculada como dueña de un local sigue con `role = 'CLIENT'` y entra
 * igual al panel. Con esto la app sabe si mostrarle "Pasar a modo comercio".
 */
async function esDeComercio(userId: string): Promise<boolean> {
  const fila = await queryOne<{ si: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM merchant_users WHERE user_id = $1)
              OR EXISTS (SELECT 1 FROM group_users WHERE user_id = $1) AS si`,
    [userId],
  )
  return Boolean(fila?.si)
}

async function payloadDeSesion(user: DbUser) {
  const token = generateToken({
    userId: user.id,
    email: user.email,
    role: user.role as 'CLIENT' | 'DRIVER' | 'MERCHANT',
    tokenVersion: user.token_version,
  })

  // Ciclo 42: el acceso dura 7 días; el refresh lo renueva sin volver a
  // pedir la contraseña. Se emite en cada login y en cada uso del refresh
  // (rotación).
  const refreshToken = await createRefreshToken(user.id)

  return {
    user: {
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      role: user.role,
      // Ciclo 39: un repartidor en revisión entra igual, pero la app tiene
      // que llevarlo a subir documentos y no a la lista de mandados, donde
      // solo encontraría un botón que le devuelve un 403.
      accountStatus: user.account_status,
      photoFileName: user.photo_file_name ?? null,
      termsVersion: user.terms_version ?? null,
      // Ciclo 89: si puede cambiar de modo, y qué versión aceptó con la
      // adenda de repartidor (la compuerta la exige en modo repartidor).
      isDriver: Boolean(user.is_driver),
      driverTermsVersion: user.driver_terms_version ?? null,
      isMerchant: await esDeComercio(user.id),
      badges: await insigniasActivas(user.id),
      // 2026-11-14: nombre o celular que no pasan las reglas de hoy (cuentas
      // anteriores a ellas). La app pide corregirlos antes de seguir.
      datosPorCorregir: porCorregir(user),
    },
    token,
    refreshToken,
  }
}

/**
 * El correo se normaliza SIEMPRE antes de tocar la base.
 *
 * `WHERE email = $1` es sensible a mayúsculas: quien escribía
 * "Cliente@mandaditos.pe" —el autocompletado del teclado pone la primera en
 * mayúscula— recibía un 401 "Invalid credentials" con la contraseña correcta.
 * Y en el registro permitía que `Foo@x.com` y `foo@x.com` fueran dos cuentas
 * distintas, porque el UNIQUE de la columna también distingue.
 */
const correo = z.string().trim().toLowerCase().pipe(z.string().email())

const loginSchema = z.object({
  email: correo,
  password: z.string().min(1),
})

const registerSchema = z.object({
  email: correo,
  password: z.string().min(8),
  firstName: nombreZ('nombres'),
  lastName: nombreZ('apellidos'),
  phone: celularZ(),
  /**
   * Ciclo 85: el registro público es solo para clientes.
   *
   * Aceptaba `DRIVER`, y aunque la app nunca lo mandara, cualquiera que llamara
   * a la API se creaba una cuenta de repartidor — que con la revisión apagada
   * nacía activa, sin un papel presentado. Los repartidores los da de alta el
   * panel (`POST /admin/drivers`).
   */
  role: z.literal('CLIENT', {
    errorMap: () => ({
      message: 'Las cuentas de repartidor las crea Mandaditos. Escríbenos para sumarte.',
    }),
  }),
  /**
   * Ciclo 71: la versión de términos que el usuario vio y aceptó.
   *
   * Obligatoria. Antes la casilla se comprobaba solo en la pantalla, así que
   * registrarse por API la esquivaba y no quedaba constancia de nada. Se
   * guarda junto con la fecha para poder acreditar qué aceptó y cuándo.
   */
  termsVersion: z
    .string({ required_error: 'Hay que aceptar los términos para crear una cuenta' })
    .min(1, 'Hay que aceptar los términos para crear una cuenta'),
  /**
   * 2026-11-09: una cuenta por persona. 8 dígitos; único entre las cuentas
   * vivas (`users_dni_unico`). No se coteja con RENIEC: se comprueba la forma.
   */
  dni: z
    .string({ required_error: 'Ingresa tu DNI' })
    .trim()
    .regex(DNI_RE, 'El DNI tiene 8 dígitos'),
  /**
   * `AAAA-MM-DD`. La edad se calcula con la fecha de hoy en Lima y tiene que
   * ser de 18 o más (política de privacidad, "Menores"). Ver `config/identidad.ts`.
   */
  birthDate: z
    .string({ required_error: 'Ingresa tu fecha de nacimiento' })
    .trim()
    .superRefine((v, ctx) => {
      const motivo = motivoFechaNacimiento(v)
      if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: MENSAJE_FECHA[motivo] })
    }),
})

/** El choque de DNI, que el registro sí tiene que contar (a diferencia del de correo). */
const DNI_EN_USO = {
  error: 'Ese DNI ya tiene una cuenta en Mandaditos. Si es tuya, inicia sesión o recupera tu contraseña.',
  code: 'dni_en_uso',
} as const

/**
 * ¿Puede este registro quedarse con el DNI? `propia` es la fila que el registro
 * va a reusar (correo sin verificar), si la hay.
 *
 * - Lo tiene una cuenta verificada (o anterior a la verificación de correo) →
 *   no: es de otra persona, o es suya y debe entrar con ella.
 * - Lo tiene otra cuenta SIN verificar → se libera borrándola, igual que la
 *   borraría el barrido de 7 días. Casi siempre es la misma persona que tipeó
 *   mal su correo y vuelve a registrarse; sin esto quedaría bloqueada una
 *   semana. Esa cuenta nunca tuvo sesión ni nada que perder.
 */
async function dniDisponible(dni: string, propia: string | null): Promise<boolean> {
  const dueño = await queryOne<{ id: string; verificada: boolean }>(
    `SELECT id, NOT (email_verification_required AND email_verified_at IS NULL) AS verificada
       FROM users
      WHERE dni = $1 AND deleted_at IS NULL`,
    [dni],
  )
  if (!dueño || dueño.id === propia) return true
  if (dueño.verificada) return false
  try {
    await query(
      `DELETE FROM users
        WHERE id = $1 AND email_verification_required AND email_verified_at IS NULL`,
      [dueño.id],
    )
  } catch (err) {
    // Algo la referencia y no se puede borrar: se le quita el DNI, que basta.
    console.error('[Auth] no se pudo borrar la cuenta sin verificar que tenía el DNI:', err)
    await query(`UPDATE users SET dni = NULL, birth_date = NULL WHERE id = $1 AND email_verified_at IS NULL`, [dueño.id])
  }
  return true
}

/**
 * Contraseñas demasiado fáciles de adivinar, rechazadas en registro y al
 * cambiarla. Lista corta y deliberada: no es un filtro de diccionario, sino la
 * franja que se prueba primero contra una cuenta robada. `password123` —la de
 * los usuarios de prueba— no está: se usa a diario en el piloto.
 */
const PASSWORDS_FACILES = new Set([
  'password',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty',
  'qwerty123',
  'abc12345',
  'abcdefgh',
  '11111111',
  'iloveyou',
  'admin123',
  'contraseña',
])

function motivoContraseñaFacil(pass: string): string | null {
  if (PASSWORDS_FACILES.has(pass.toLowerCase())) {
    return 'Esa contraseña es demasiado fácil de adivinar. Elige otra.'
  }
  return null
}

// Clave pública X25519 en hex (32 bytes = 64 chars). Hex porque el ack de chat
// ya usa senderPublicKey hex de hasta 64 chars — un solo formato para todo.
const publicKeySchema = z.object({
  publicKey: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'publicKey must be a 32-byte hex string'),
})

router.post('/auth/login', authLimiter, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  try {
    const { email, password } = loginSchema.parse(req.body)

    // Sin `SELECT *`: traía el hash y todo lo demás para usar cinco columnas.
    const user = await queryOne<DbUser>(
      // `lower(email)`, no `email`: cubre también las cuentas que se crearon
      // antes de normalizar y quedaron guardadas con mayúsculas.
      `SELECT ${COLUMNAS_SESION} FROM users WHERE lower(email) = $1 AND deleted_at IS NULL`,
      [email],
    )

    // El compare se hace SIEMPRE, exista el usuario o no.
    //
    // Antes se devolvía 401 de inmediato cuando el correo no estaba: esa
    // respuesta llegaba en un milisegundo, y la de una contraseña equivocada
    // tardaba los ~200 ms de bcrypt. Con esa diferencia se puede averiguar qué
    // correos tienen cuenta sin adivinar ni una contraseña.
    //
    // Plan 90: una cuenta que solo entra con Google no tiene hash. Compara
    // contra el de relleno —mismo tiempo— y nunca es válida.
    const hash = user?.password_hash ?? DUMMY_HASH
    const valid = (await bcrypt.compare(password, hash)) && Boolean(user?.password_hash)

    if (!user || !valid) {
      // Un solo mensaje para los dos casos: decir "ese correo no existe" es
      // regalar la mitad de las credenciales.
      console.warn(`[Auth] login fallido desde ${req.ip ?? 'ip desconocida'}`)
      await padResponseTime(startedAt)
      res.status(401).json({ error: 'Invalid credentials' })
      return
    }

    // Ciclo 39: una cuenta suspendida no recibe token.
    //
    // Sin esto entraba igual —el token se emitía y cada petición devolvía 403—,
    // así que veía la app cargar y fallar entera sin entender por qué. Cortarlo
    // acá permite decirle en la pantalla de login qué pasó, que es donde puede
    // leerlo.
    //
    // Va DESPUÉS de comprobar la contraseña a propósito: responder antes
    // convertiría el login en una forma de averiguar qué cuentas están
    // suspendidas sin conocer su clave.
    //
    // Ciclo 43: la suspensión puede tener fecha de fin, y una vencida ya no
    // bloquea. `getSuspensionInfo` se consulta solo en esta rama —la de las
    // cuentas suspendidas— y no en cada login de todo el mundo.
    if (user.account_status === 'SUSPENDED') {
      const { hasta } = await getSuspensionInfo(user.id)
      if (!hasta || hasta.getTime() > Date.now()) {
        await padResponseTime(startedAt)
        res.status(403).json({
          error: mensajeDeSuspension(hasta),
          code: 'account_suspended',
          suspendedUntil: hasta?.toISOString() ?? null,
        })
        return
      }
      // Cumplió su plazo y el barrido todavía no pasó. Se levanta acá mismo: es
      // el mismo UPDATE que haría él, y hacerle esperar hasta un minuto por un
      // temporizador nuestro no tiene sentido cuando está delante de la
      // pantalla intentando entrar.
      await queryOne(
        `UPDATE users
            SET account_status = 'ACTIVE', suspended_until = NULL,
                suspended_reason = NULL, suspended_at = NULL, suspended_by = NULL
          WHERE id = $1 AND account_status = 'SUSPENDED'
          RETURNING id`,
        [user.id],
      )
      user.account_status = 'ACTIVE'
    }

    // Ciclo 76: una cuenta que tiene que verificar su correo no recibe sesión.
    // Igual que la suspensión, va DESPUÉS de comprobar la contraseña: antes
    // sería una forma de saber qué cuentas están sin verificar. Se manda un
    // código si el reenvío lo permite, para que pueda terminar ahí mismo.
    if (user.email_verification_required && !user.email_verified_at) {
      const retryAfter = await emitirCodigo(user.id, user.email)
      await padResponseTime(startedAt)
      res.status(403).json({
        error: 'Confirma tu correo para entrar. Te enviamos un código.',
        code: 'email_not_verified',
        email: user.email,
        retryAfter,
      })
      return
    }

    // Hash antiguo: se rehace con el coste actual, ahora que la contraseña está
    // acá en claro y ya se comprobó que es la correcta. Las cuentas creadas con
    // coste 10 se ponen al día solas, sin pedirle nada al usuario.
    //
    // No solo endurece los hashes viejos: mientras convivan dos costes, el
    // tiempo de `bcrypt.compare` los distingue, y esa diferencia es la misma
    // señal que `DUMMY_HASH` viene a tapar.
    if (bcrypt.getRounds(user.password_hash!) < SALT_ROUNDS) {
      const nuevo = await bcrypt.hash(password, SALT_ROUNDS)
      await queryOne('UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING id', [
        user.id,
        nuevo,
      ]).catch((err) => console.error('[Auth] no se pudo actualizar el hash:', err))
    }

    responderSesion(req, res, await payloadDeSesion(user))
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] login error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const forgotPasswordSchema = z.object({
  email: correo,
})

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(8),
})

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
})

/**
 * El refresh: en el cuerpo (app móvil) o en la cookie HttpOnly (panel web).
 * Si no viene por ninguno de los dos, el mismo error de validación de siempre.
 */
function refreshDeLaPeticion(req: Request): string {
  const enCuerpo = (req.body as { refreshToken?: unknown } | undefined)?.refreshToken
  if (typeof enCuerpo === 'string' && enCuerpo.length > 0) return enCuerpo
  return refreshSchema.parse({ refreshToken: refreshDeCookie(req) ?? undefined }).refreshToken
}

router.post('/auth/forgot-password', forgotPasswordLimiter, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  try {
    const { email } = forgotPasswordSchema.parse(req.body)

    const user = await queryOne<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1', [email])

    if (user) {
      const { token } = await createResetToken(user.id)
      // El correo arma solo el enlace mandaditos://reset?token=… — el código en
      // texto va de respaldo para la web (ver services/mailer.ts).
      await sendPasswordResetEmail({ to: email, token })
    }

    // Piso de tiempo común a los dos caminos. Con RESEND_API_KEY el envío
    // tarda del orden de un segundo y suma encima de esto; en desarrollo sin
    // la clave el correo se imprime en consola al instante, y este piso es lo
    // único que impide que responder más rápido delate la existencia del correo.
    await padResponseTime(startedAt, 1500)

    // Misma respuesta siempre, exista el correo o no: si dijera "no existe",
    // este endpoint sería la lista de cuentas del sistema.
    res.json({ ok: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] forgot-password error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/auth/reset-password', resetPasswordLimiter, async (req: Request, res: Response) => {
  try {
    const { token, newPassword } = resetPasswordSchema.parse(req.body)

    const motivo = motivoContraseñaFacil(newPassword)
    if (motivo) {
      res.status(400).json({ error: motivo })
      return
    }

    // Invalida la contraseña vieja y, de paso, todos los JWT emitidos antes
    // (token_version sube en la misma transacción).
    await resetPassword(token, newPassword)

    res.json({ ok: true })
  } catch (err) {
    if (err instanceof InvalidResetTokenError) {
      res.status(400).json({
        error: 'El enlace de recuperación no es válido o ya expiró. Solicita uno nuevo.',
      })
      return
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] reset-password error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Del correo a la app (ciclo 85) ──
//
// El botón del correo de invitación (y el de recuperar contraseña) apunta acá y
// no a `mandaditos://`: Gmail quita los esquemas que no son http(s) y WhatsApp
// no los vuelve tocables. Esta página abre la app, y la contraseña se escribe
// en la app (`POST /auth/reset-password`), no en la web.

/** Un token es 64 caracteres hex. Lo demás ni se busca. */
const tokenEnlace = z.string().regex(/^[0-9a-f]{64}$/)

/**
 * Mirar el enlace NO lo gasta: WhatsApp y los clientes de correo piden la URL
 * para la vista previa, y si eso lo consumiera llegaría muerto. Lo gasta la
 * app al guardar la contraseña.
 */
router.get('/activar-cuenta', async (req: Request, res: Response) => {
  // El enlace lleva una credencial en la URL: que ningún intermediario guarde
  // la página. `Referrer-Policy: no-referrer` ya lo pone helmet.
  res.set('Cache-Control', 'no-store')
  const token = tokenEnlace.safeParse(req.query.token)
  try {
    const enlace = token.success ? await buscarEnlaceVigente(token.data) : null
    if (!enlace) {
      res.status(410).type('html').send(paginaActivacion({ estado: 'vencido' }))
      return
    }
    const base = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`
    res.type('html').send(
      paginaActivacion({
        estado: 'abrir',
        token: token.data!,
        firstName: enlace.firstName,
        invitacionPendiente: enlace.invitacionPendiente,
        android: /Android/i.test(req.get('user-agent') ?? ''),
        sinApp: req.query.sinapp === '1',
        urlPagina: `${base}/activar-cuenta?token=${token.data}`,
      }),
    )
  } catch (err) {
    console.error('[Auth] activar-cuenta error:', err)
    res.status(500).type('html').send(paginaActivacion({ estado: 'falla' }))
  }
})


// ── Continuar con Google (plan 90) ──

const googleSchema = z.object({
  idToken: z.string().min(20).max(8192),
  /** La versión de términos que vio, si vino del registro con la casilla marcada. */
  termsVersion: z.string().min(1).max(40).optional(),
  /** Se exigen solo al crear una cuenta; iniciar sesión con una existente no los pide. */
  profile: z.object({
    dni: z.string().trim().regex(DNI_RE, 'El DNI tiene 8 dígitos'),
    birthDate: z.string().trim().superRefine((value, ctx) => {
      const motivo = motivoFechaNacimiento(value)
      if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: MENSAJE_FECHA[motivo] })
    }),
    phone: celularZ(),
    /**
     * 2026-11-14: el nombre de Google no se validaba y se guardaba tal cual
     * —o la parte del correo antes de la @ si venía vacío—. La app los manda
     * precargados con lo que dio Google y editables; una build anterior no
     * los manda, y entonces se valida el de Google.
     */
    firstName: nombreZ('nombres').optional(),
    lastName: nombreZ('apellidos').optional(),
  }).optional(),
})

const ERROR_GOOGLE = { error: 'No se pudo entrar con Google. Inténtalo de nuevo.', code: 'invalid_google_token' }

const USA_CONTRASEÑA = {
  error: 'Ya tienes una cuenta con este correo. Entra con tu correo y contraseña.',
  code: 'usa_password',
}

/**
 * La cuenta existe pero no se enlaza sola. La app le pide la contraseña y la
 * vincula con `POST /auth/google/link`: una sola cuenta, no dos. `email` va de
 * vuelta porque quien llama ya demostró con el idToken que es su buzón.
 */
const vincularConContraseña = (email: string) => ({
  error: 'Ya tienes una cuenta con este correo. Escribe tu contraseña para vincularla con Google.',
  code: 'usa_password',
  email,
  vinculable: true,
})

/**
 * Suspensión, igual que el login (ciclos 39 y 43). Responde y devuelve `true`
 * si la cuenta sigue suspendida; si el plazo ya venció, la levanta.
 */
async function cortarSiSuspendida(user: DbUser, res: Response): Promise<boolean> {
  if (user.account_status !== 'SUSPENDED') return false
  const { hasta } = await getSuspensionInfo(user.id)
  if (!hasta || hasta.getTime() > Date.now()) {
    res.status(403).json({
      error: mensajeDeSuspension(hasta),
      code: 'account_suspended',
      suspendedUntil: hasta?.toISOString() ?? null,
    })
    return true
  }
  await queryOne(
    `UPDATE users
        SET account_status = 'ACTIVE', suspended_until = NULL,
            suspended_reason = NULL, suspended_at = NULL, suspended_by = NULL
      WHERE id = $1 AND account_status = 'SUSPENDED'
      RETURNING id`,
    [user.id],
  )
  user.account_status = 'ACTIVE'
  return false
}

/**
 * Entrar (o crear la cuenta) con el idToken del selector de Google.
 *
 * Orden: 1) por `google_sub`; 2) por correo, enlazando solo una cuenta de
 * cliente que ya verificó su buzón; 3) cuenta nueva de cliente. Las de
 * repartidor, comercio y admin no se enlazan: las crea el panel y Google no
 * debe abrirles otra puerta. Ver plan/90-login-google.md §6.3.
 */
router.post('/auth/google', googleLimiter, async (req: Request, res: Response) => {
  if (clientIdsGoogle().length === 0) {
    res.status(503).json({ error: 'El inicio con Google no está disponible.', code: 'google_no_configurado' })
    return
  }
  try {
    const data = googleSchema.parse(req.body)

    let g
    try {
      g = await verificarIdTokenGoogle(data.idToken)
    } catch (err) {
      if (err instanceof TokenGoogleInvalido) {
        console.warn(`[Auth] idToken de Google rechazado: ${err.message}`)
        res.status(401).json(ERROR_GOOGLE)
        return
      }
      throw err
    }

    const porSub = () =>
      queryOne<DbUser>(
        `SELECT ${COLUMNAS_SESION} FROM users WHERE google_sub = $1 AND deleted_at IS NULL`,
        [g.sub],
      )

    let user = await porSub()
    let isNewUser = false

    if (!user) {
      const conCorreo = await query<{
        id: string
        role: string
        is_driver: boolean
        es_comercio: boolean
        google_sub: string | null
        email_verified_at: string | null
      }>(
        `SELECT id, role, is_driver, google_sub, email_verified_at,
                EXISTS (SELECT 1 FROM merchant_users mu WHERE mu.user_id = u.id)
                  OR EXISTS (SELECT 1 FROM group_users gu WHERE gu.user_id = u.id) AS es_comercio
           FROM users u WHERE lower(email) = $1 AND deleted_at IS NULL`,
        [g.email],
      )

      if (conCorreo.length > 1) {
        // Solo posible antes del índice único de la migración 86. No se elige al azar.
        console.error(`[Auth] Google: ${conCorreo.length} cuentas vivas con el mismo correo`)
        res.status(409).json(USA_CONTRASEÑA)
        return
      }

      const existente = conCorreo[0]
      if (existente) {
        const enlazable =
          existente.role === 'CLIENT' &&
          !existente.is_driver &&
          !existente.es_comercio &&
          existente.email_verified_at !== null &&
          // Otra cuenta de Google con este mismo correo ya la reclamó (el
          // correo cambió de dueño en Google): el `sub` manda, no el correo.
          existente.google_sub === null
        if (!enlazable) {
          // Un admin no entra con Google, ni vinculando. A los demás se les
          // ofrece demostrar con su contraseña que la cuenta es suya.
          res.status(409).json(existente.role === 'PLATFORM_ADMIN' ? USA_CONTRASEÑA : vincularConContraseña(g.email))
          return
        }
        await queryOne(
          'UPDATE users SET google_sub = $2 WHERE id = $1 AND google_sub IS NULL RETURNING id',
          [existente.id, g.sub],
        )
        user = await porSub()
      } else {
        if (!data.profile) {
          res.status(409).json({
            error: 'Completa tu DNI, fecha de nacimiento y celular para crear tu cuenta.',
            code: 'google_profile_required',
            // Para precargar el formulario. Puede no servir ("C", vacío): el
            // usuario lo corrige ahí mismo.
            firstName: normalizarNombre(g.firstName ?? ''),
            lastName: normalizarNombre(g.lastName ?? ''),
          })
          return
        }

        const firstName = data.profile.firstName ?? normalizarNombre(g.firstName ?? '')
        const lastName = data.profile.lastName ?? normalizarNombre(g.lastName ?? '')
        const motivoNom = motivoNombre(firstName)
        const motivoApe = motivoNombre(lastName)
        if (motivoNom || motivoApe) {
          res.status(400).json({
            error: motivoNom ? mensajeNombre(motivoNom, 'nombres') : mensajeNombre(motivoApe!, 'apellidos'),
            code: 'invalid_google_profile',
          })
          return
        }

        if (!(await dniDisponible(data.profile.dni, null))) {
          res.status(409).json(DNI_EN_USO)
          return
        }

        try {
          await queryOne(
            `INSERT INTO users (email, password_hash, google_sub, first_name, last_name, phone, role, dni, birth_date,
                                account_status, email_verification_required, email_verified_at,
                                terms_accepted_at, terms_version)
             VALUES ($1, NULL, $2, $3, $4, $5, 'CLIENT', $6, $7::date, $8, false, now(),
                     CASE WHEN $9::text IS NULL THEN NULL ELSE now() END, $9)
             RETURNING id`,
            [g.email, g.sub, firstName, lastName, data.profile.phone,
             data.profile.dni, data.profile.birthDate, estadoInicial('CLIENT'), data.termsVersion ?? null],
          )
          isNewUser = true
        } catch (err) {
          if ((err as { code?: string; constraint?: string }).code === '23505' &&
              (err as { constraint?: string }).constraint === 'users_dni_unico') {
            res.status(409).json(DNI_EN_USO)
            return
          }
          // Dos toques seguidos: el otro ya la creó. Se usa esa.
          if ((err as { code?: string }).code !== '23505') throw err
        }
        user = await porSub()
      }

      if (!user) {
        res.status(409).json(USA_CONTRASEÑA)
        return
      }
    }

    if (await cortarSiSuspendida(user, res)) return

    responderSesion(req, res, { ...(await payloadDeSesion(user)), isNewUser })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message, code: 'invalid_google_profile' })
      return
    }
    console.error('[Auth] google error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const googleLinkSchema = z.object({
  idToken: z.string().min(20).max(8192),
  password: z.string().min(1).max(200),
})

/**
 * Vincular Google a una cuenta que ya tiene contraseña (plan 90).
 *
 * Es la salida del `409 usa_password`: la cuenta existe pero no se enlazó sola
 * (no verificó su correo, es anterior al ciclo 76, o es de repartidor o de
 * comercio). Dos pruebas juntas: el idToken demuestra el buzón y la contraseña
 * demuestra la cuenta. Con las dos, se enlaza y queda con el correo verificado.
 *
 * Usa `authLimiter`: aquí sí hay una contraseña que adivinar.
 */
router.post('/auth/google/link', authLimiter, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  if (clientIdsGoogle().length === 0) {
    res.status(503).json({ error: 'El inicio con Google no está disponible.', code: 'google_no_configurado' })
    return
  }
  try {
    const data = googleLinkSchema.parse(req.body)

    let g
    try {
      g = await verificarIdTokenGoogle(data.idToken)
    } catch (err) {
      if (err instanceof TokenGoogleInvalido) {
        res.status(401).json(ERROR_GOOGLE)
        return
      }
      throw err
    }

    const user = await queryOne<DbUser & { google_sub: string | null }>(
      `SELECT ${COLUMNAS_SESION}, google_sub FROM users WHERE lower(email) = $1 AND deleted_at IS NULL`,
      [g.email],
    )

    // Igual que el login: el compare corre siempre, haya cuenta o no.
    const hash = user?.password_hash ?? DUMMY_HASH
    const valid = (await bcrypt.compare(data.password, hash)) && Boolean(user?.password_hash)
    if (!user || !valid) {
      await padResponseTime(startedAt)
      res.status(401).json({ error: 'Contraseña incorrecta', code: 'invalid_credentials' })
      return
    }

    if (user.role === 'PLATFORM_ADMIN') {
      res.status(409).json(USA_CONTRASEÑA)
      return
    }
    if (user.google_sub && user.google_sub !== g.sub) {
      res.status(409).json({
        error: 'Esta cuenta ya está vinculada a otra cuenta de Google.',
        code: 'otra_cuenta_google',
      })
      return
    }

    if (await cortarSiSuspendida(user, res)) return

    // El idToken trae `email_verified`: el buzón quedó demostrado, y con eso
    // también la verificación del ciclo 76 que le faltaba.
    await queryOne(
      `UPDATE users
          SET google_sub = $2,
              email_verified_at = COALESCE(email_verified_at, now())
        WHERE id = $1
        RETURNING id`,
      [user.id, g.sub],
    )
    const actual = await queryOne<DbUser>(`SELECT ${COLUMNAS_SESION} FROM users WHERE id = $1`, [user.id])
    responderSesion(req, res, { ...(await payloadDeSesion(actual!)), isNewUser: false })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    if ((err as { code?: string }).code === '23505') {
      // Ese `sub` ya es de otra cuenta viva: la de Google ya se usó para entrar.
      res.status(409).json({ error: 'Esa cuenta de Google ya entra a otra cuenta de Mandaditos.', code: 'google_en_uso' })
      return
    }
    console.error('[Auth] google link error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})



/**
 * Piso de tiempo del registro (ciclo 76). Los tres caminos —cuenta nueva,
 * cuenta sin verificar que se reusa, cuenta que ya existe— mandan correos
 * distintos o ninguno, y sin el piso la demora delataría cuál fue.
 */
const MIN_REGISTRO_MS = 1500

router.post('/auth/register', registerLimiter, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  try {
    const data = registerSchema.parse(req.body)

    const motivo = motivoContraseñaFacil(data.password)
    if (motivo) {
      res.status(400).json({ error: motivo })
      return
    }

    // Se hashea en los tres caminos, se use o no: iguala el trabajo.
    const password_hash = await bcrypt.hash(data.password, SALT_ROUNDS)

    // Ciclo 39: en producción un repartidor nace en revisión y no puede
    // ponerse en línea hasta que sus papeles estén aprobados. Los clientes
    // nacen activos siempre — quien pide un mandado no conduce por la vía
    // pública. Ver `config/accounts.ts`.
    const accountStatus = estadoInicial(data.role)

    // Ciclo 76: el registro ya no abre sesión; manda un código al correo.
    const existente = await queryOne<{
      id: string
      email_verification_required: boolean
      email_verified_at: string | null
      es_comercio: boolean
    }>(
      `SELECT id, email_verification_required, email_verified_at,
              EXISTS (SELECT 1 FROM merchant_users mu WHERE mu.user_id = users.id)
                OR EXISTS (SELECT 1 FROM group_users gu WHERE gu.user_id = users.id) AS es_comercio
         FROM users WHERE lower(email) = $1 AND deleted_at IS NULL`,
      [data.email],
    )

    let retryAfter = REENVIO_SEGUNDOS

    // 2026-11-09: el DNI se mira solo cuando el registro va a escribir. Si el
    // correo ya es de una cuenta verificada se sigue respondiendo como siempre
    // —201 y un aviso al dueño—, para no delatar qué correos existen.
    const escribe = !existente || (existente.email_verification_required && !existente.email_verified_at)
    if (escribe && !(await dniDisponible(data.dni, existente?.id ?? null))) {
      await padResponseTime(startedAt, MIN_REGISTRO_MS)
      res.status(409).json(DNI_EN_USO)
      return
    }

    if (!existente) {
      const creado = await queryOne<{ id: string }>(
        `INSERT INTO users (email, password_hash, first_name, last_name, phone, role,
           account_status, terms_accepted_at, terms_version, email_verification_required,
           dni, birth_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8, true, $9, $10::date)
         RETURNING id`,
        [data.email, password_hash, data.firstName, data.lastName, data.phone, data.role,
         accountStatus,
         // La que mandó la app, no `TERMS_VERSION`: si alguien tiene una versión
         // vieja instalada, lo que aceptó es lo que esa versión le mostró.
         data.termsVersion, data.dni, data.birthDate],
      )
      if (!creado) throw new Error('INSERT sin fila')
      retryAfter = await emitirCodigo(creado.id, data.email)
    } else if (existente.email_verification_required && !existente.email_verified_at) {
      // Registrarse de nuevo con un correo sin verificar: se reusa la fila con
      // los datos nuevos. Es seguro porque una cuenta sin verificar nunca tuvo
      // sesión, así que no tiene nada que robar, y solo quien lee el buzón
      // termina el registro. Sin esto, un correo mal tipeado por otra persona
      // quedaría tomado hasta el barrido de 7 días.
      await queryOne(
        `UPDATE users
            SET password_hash = $2, first_name = $3, last_name = $4, phone = $5, role = $6,
                account_status = $7, terms_accepted_at = now(), terms_version = $8,
                dni = $9, birth_date = $10::date
          WHERE id = $1
          RETURNING id`,
        [existente.id, password_hash, data.firstName, data.lastName, data.phone, data.role,
         accountStatus, data.termsVersion, data.dni, data.birthDate],
      )
      retryAfter = await emitirCodigo(existente.id, data.email)
    } else {
      // Ya tiene cuenta. La respuesta es la misma que la de un registro nuevo
      // —así el registro deja de revelar qué correos existen—, y al dueño real
      // le llega un aviso, no un código.
      // Si es la cuenta de un comercio, el dueño casi siempre quería pedir como
      // cliente: se le dice que use esa misma cuenta y cambie de modo.
      await sendAccountExistsEmail(data.email, { esComercio: existente.es_comercio })
    }

    await padResponseTime(startedAt, MIN_REGISTRO_MS)
    res.status(201).json({ requiresVerification: true, email: data.email, retryAfter })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    // Carrera: dos registros simultáneos con el mismo DNI. El índice
    // `users_dni_unico` corta al segundo, y ese choque sí se cuenta.
    if ((err as { code?: string; constraint?: string }).code === '23505'
      && (err as { constraint?: string }).constraint === 'users_dni_unico') {
      await padResponseTime(startedAt, MIN_REGISTRO_MS)
      res.status(409).json(DNI_EN_USO)
      return
    }
    // Carrera: dos registros simultáneos con el mismo correo. El UNIQUE de
    // `users.email` corta al segundo; se responde como cualquier registro.
    if ((err as { code?: string }).code === '23505') {
      await padResponseTime(startedAt, MIN_REGISTRO_MS)
      res.status(201).json({ requiresVerification: true, email: req.body?.email, retryAfter: REENVIO_SEGUNDOS })
      return
    }
    console.error('[Auth] register error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const verifyEmailSchema = z.object({
  email: correo,
  code: z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos'),
})

/**
 * Ciclo 76. El código correcto abre la sesión, con el mismo payload que el
 * login. Cualquier fallo —correo inexistente, código equivocado, vencido o sin
 * intentos— es el mismo 400, para no revelar nada.
 */
router.post('/auth/verify-email', verifyEmailLimiter, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  try {
    const { email, code } = verifyEmailSchema.parse(req.body)
    const userId = await verificarCodigo(email, code)
    if (!userId) {
      await padResponseTime(startedAt)
      res.status(400).json({
        error: 'Código incorrecto o vencido. Si fallaste varias veces, pide uno nuevo.',
        code: 'invalid_code',
      })
      return
    }
    const user = await queryOne<DbUser>(`SELECT ${COLUMNAS_SESION} FROM users WHERE id = $1`, [userId])
    if (!user) throw new Error('Usuario verificado que no existe')
    responderSesion(req, res, await payloadDeSesion(user))
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] verify-email error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Ciclo 76. Siempre 200. Filtración residual aceptada (plan 76 §B5): una
 * cuenta sin verificar en período de espera devuelve el tiempo que le queda y
 * no 120; eso solo revela que existe una cuenta sin verificar, que sin el
 * buzón no sirve para nada.
 */
router.post('/auth/resend-verification', verifyEmailLimiter, async (req: Request, res: Response) => {
  const startedAt = Date.now()
  try {
    const { email } = forgotPasswordSchema.parse(req.body)
    const cuenta = await cuentaSinVerificar(email)
    const retryAfter = cuenta ? await emitirCodigo(cuenta.id, cuenta.email) : REENVIO_SEGUNDOS
    await padResponseTime(startedAt, MIN_REGISTRO_MS)
    res.json({ retryAfter })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] resend-verification error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/auth/refresh', refreshLimiter, async (req: Request, res: Response) => {
  try {
    const refreshToken = refreshDeLaPeticion(req)

    // Rotación: el token se revoca en el mismo UPDATE que lo lee, así que un
    // refresh reutilizado ya no existe. Vencido, usado o con la sesión
    // invalidada (reset de contraseña), el mismo 401: las pistas se las queda
    // quien tiene el token, que es quien no debe saberlas.
    const sesion = await consumeRefreshToken(refreshToken)
    if (!sesion) {
      borrarCookieRefresh(res)
      res.status(401).json({ error: 'Tu sesión venció. Vuelve a iniciar sesión.' })
      return
    }
    if (sesion.account_status === 'SUSPENDED') {
      // Una suspensión ya cumplida no corta la sesión. Acá no se limpia la fila
      // —de eso se encargan el barrido y el login—: este endpoint corre en cada
      // renovación y no es sitio para escribir.
      const { hasta } = await getSuspensionInfo(sesion.id)
      if (!hasta || hasta.getTime() > Date.now()) {
        res.status(403).json({
          error: mensajeDeSuspension(hasta),
          code: 'account_suspended',
          suspendedUntil: hasta?.toISOString() ?? null,
        })
        return
      }
    }

    const token = generateToken({
      userId: sesion.id,
      email: sesion.email,
      role: sesion.role as 'CLIENT' | 'DRIVER',
      tokenVersion: sesion.token_version,
    })
    const nuevoRefresh = await createRefreshToken(sesion.id)

    responderSesion(req, res, { token, refreshToken: nuevoRefresh })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] refresh error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Ciclo 80: cerrar sesión revoca el refresh en el servidor. Sin `requireAuth`:
// el acceso puede estar vencido justo al salir, y tener el refresh ya es la
// prueba. Responde 204 exista o no el token, para no confirmar nada.
router.post('/auth/logout', refreshLimiter, async (req: Request, res: Response) => {
  try {
    const refreshToken = refreshDeLaPeticion(req)
    const userId = await revokeRefreshToken(refreshToken)
    // 2026-11-12: el repartidor que cierra sesión deja de estar en línea en el
    // acto. Antes seguía "disponible" hasta que el barrido lo sacaba a los 5
    // min sin GPS: recibía avisos de mandados y contaba como libre para el
    // pedido rápido. Con una entrega en curso no se toca: el barrido de
    // inactividad ya decide qué hacer con ella.
    if (userId) {
      await query(
        `UPDATE driver_gps_track g SET is_online = false, updated_at = now()
          WHERE g.driver_id = $1 AND g.is_online
            AND NOT EXISTS (
              SELECT 1 FROM deliveries d JOIN orders o ON o.id = d.order_id
               WHERE d.driver_id = g.driver_id
                 AND ((d.released_at IS NULL AND o.status = ANY($2)) OR d.custody_state = 'PENDING_HANDOFF')
            )`,
        [userId, ACTIVE_ORDER_STATUSES],
      )
    }
    borrarCookieRefresh(res)
    res.status(204).end()
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] logout error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/auth/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = await queryOne<DbUser>(
      'SELECT id, email, first_name, last_name, phone, role, public_key, vehicle_plate, account_status, photo_file_name, terms_version, is_driver, driver_terms_version FROM users WHERE id = $1',
      [req.user!.userId]
    )

    if (!user) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      role: user.role,
      // Para que el mobile sepa si ya publicó su clave E2EE al restaurar sesión.
      publicKey: user.public_key,
      // Ciclo 34: matrícula del repartidor, para el perfil propio.
      vehiclePlate: user.vehicle_plate ?? null,
      // Ciclo 64: la app pinta la foto si hay nombre, y la inicial si no.
      photoFileName: user.photo_file_name ?? null,
      termsVersion: user.terms_version ?? null,
      isDriver: Boolean(user.is_driver),
      driverTermsVersion: user.driver_terms_version ?? null,
      isMerchant: await esDeComercio(user.id),
      // Ciclo 39: al restaurar sesión hace falta saber si sigue en revisión —
      // un documento pudo vencérsele mientras la app estaba cerrada.
      accountStatus: user.account_status,
      badges: await insigniasActivas(user.id),
      datosPorCorregir: porCorregir(user),
    })
  } catch (err) {
    console.error('[Auth] me error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Cambiar de modo (ciclo 89; comercio desde 2026-11-01).
 *
 * `{ to: 'CLIENT' | 'DRIVER' | 'MERCHANT' }`. Sin `to` alterna entre repartidor
 * y cliente, que es lo que manda la app anterior al modo comercio. Devuelve una
 * sesión nueva —el mismo payload que el login—: el rol va dentro del JWT. Ver
 * `services/cambioDeRol.ts` para cuándo se niega y cuándo mueren las demás
 * sesiones.
 */
const switchRoleSchema = z.object({ to: z.enum(['CLIENT', 'DRIVER', 'MERCHANT']).optional() })

router.post('/auth/switch-role', requireAuth, async (req: Request, res: Response) => {
  const userId = req.user!.userId
  const pedido = switchRoleSchema.safeParse(req.body ?? {})
  if (!pedido.success) {
    res.status(400).json({ error: 'Modo inválido' })
    return
  }
  let cambio: Awaited<ReturnType<typeof cambiarDeModo>>
  try {
    cambio = await cambiarDeModo(userId, pedido.data.to)
  } catch (err) {
    if (err instanceof CambioDeRolError) {
      res.status(err.status).json({ error: err.message, code: err.code })
      return
    }
    console.error('[Auth] switch-role error:', err)
    res.status(500).json({ error: 'No se pudo cambiar de modo' })
    return
  }

  try {
    // Los sockets abiertos se autenticaron con el modo anterior: el de
    // repartidor está en la room `drivers` y seguiría recibiendo mandados
    // nuevos. La app se reconecta sola con el token nuevo. Entre cliente y
    // comercio no se cortan: ninguna room depende de ese rol, y cortarlos
    // también desconectaría el tablero del panel web del mismo dueño.
    if (cambio.cerroSesiones) {
      try {
        getIo().in(`user:${userId}`).disconnectSockets(true)
      } catch {
        // Sin socket montado (pruebas): no hay nada que cortar.
      }
    }
    const user = await queryOne<DbUser>(`SELECT ${COLUMNAS_SESION} FROM users WHERE id = $1`, [userId])
    responderSesion(req, res, await payloadDeSesion(user!))
  } catch (err) {
    console.error('[Auth] switch-role sesión error:', err)
    res.status(500).json({ error: 'Cambiaste de modo, pero no se pudo abrir la sesión: vuelve a iniciar sesión.' })
  }
})

// ── Claves E2EE (Parte 3) ──
// El mobile guarda su par X25519 en expo-secure-store y sube la pública tras
// login/register. Si el usuario regenera la clave, el destinatario verá que el
// descifrado falla y re-encryptará con la nueva clave pública.
/**
 * Aceptar los términos desde dentro de la app (ciclo 72).
 *
 * El registro ya los exige, pero las cuentas de repartidor y de comercio las
 * crea el panel: nunca pasan por esa pantalla, y hasta acá operaban sin haber
 * aceptado nada. Lo mismo vale el día que cambie la versión — con esto no hace
 * falta que nadie vuelva a registrarse.
 *
 * Se guarda la versión que mandó la app, por la misma razón que en el registro:
 * lo que aceptó es lo que su versión le mostró.
 */
router.post('/auth/accept-terms', requireAuth, async (req: Request, res: Response) => {
  const schema = z.object({
    termsVersion: z
      .string({ required_error: 'Falta la versión de los términos' })
      .min(1, 'Falta la versión de los términos'),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }

  try {
    // Ciclo 89: desde el modo repartidor lo que se acepta trae la adenda, y
    // queda aparte. Un cliente convertido ya tenía `terms_version` pero nunca
    // vio la adenda: la compuerta, en modo repartidor, mira esta otra columna.
    const fila = await queryOne<{
      terms_version: string
      terms_accepted_at: Date
      driver_terms_version: string | null
    }>(
      `UPDATE users
          SET terms_accepted_at = now(), terms_version = $2,
              driver_terms_version = CASE WHEN $3 THEN $2 ELSE driver_terms_version END,
              driver_terms_accepted_at = CASE WHEN $3 THEN now() ELSE driver_terms_accepted_at END
        WHERE id = $1
        RETURNING terms_version, terms_accepted_at, driver_terms_version`,
      [req.user!.userId, parsed.data.termsVersion, req.user!.role === 'DRIVER'],
    )
    if (!fila) {
      res.status(404).json({ error: 'Usuario no encontrado' })
      return
    }
    res.json({
      termsVersion: fila.terms_version,
      termsAcceptedAt: fila.terms_accepted_at,
      driverTermsVersion: fila.driver_terms_version,
    })
  } catch (err) {
    console.error('[Auth] accept-terms error:', err)
    res.status(500).json({ error: 'No se pudo registrar la aceptación' })
  }
})

router.put('/auth/public-key', requireAuth, async (req: Request, res: Response) => {
  try {
    const { publicKey } = publicKeySchema.parse(req.body)

    const updated = await queryOne(
      'UPDATE users SET public_key = $2 WHERE id = $1 RETURNING id',
      [req.user!.userId, publicKey]
    )
    if (!updated) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({ ok: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] public-key error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// La clave pública no es PII: cualquier autenticado puede pedirla, pero solo
// desde routes/messages.ts, que exige pedido activo compartido (Parte 2).

// ── Perfil (ciclo 34) ──
// El repartidor edita su matrícula (y de paso el resto de su perfil). Todo es
// opcional: se actualiza solo lo que viene. `vehiclePlate` no sale por
// `login`/`register` (que devuelven lo mínimo para arrancar), pero sí por
// `me` y por el perfil público del repartidor.
const updateProfileSchema = z.object({
  // Las mismas reglas que el registro: si no, el perfil sería la puerta para
  // cambiarse el nombre a "G G".
  firstName: nombreZ('nombres').optional(),
  lastName: nombreZ('apellidos').optional(),
  phone: celularZ().optional(),
  vehiclePlate: z.string().max(20).optional(),
})

router.put('/auth/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const data = updateProfileSchema.parse(req.body)
    const sets: string[] = []
    const params: unknown[] = []
    const push = (col: string, val: unknown) => {
      params.push(val)
      sets.push(`${col} = $${params.length}`)
    }
    if (data.firstName !== undefined) push('first_name', data.firstName)
    if (data.lastName !== undefined) push('last_name', data.lastName)
    if (data.phone !== undefined) push('phone', data.phone)
    if (data.vehiclePlate !== undefined) push('vehicle_plate', data.vehiclePlate)
    if (sets.length === 0) {
      res.status(400).json({ error: 'Nada que actualizar' })
      return
    }

    params.push(req.user!.userId)
    const user = await queryOne<DbUser>(
      `UPDATE users SET ${sets.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, email, first_name, last_name, phone, role, vehicle_plate, photo_file_name, terms_version`,
      params
    )
    if (!user) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      role: user.role,
      vehiclePlate: user.vehicle_plate ?? null,
      // Ciclo 64: la app pinta la foto si hay nombre, y la inicial si no.
      photoFileName: user.photo_file_name ?? null,
      termsVersion: user.terms_version ?? null,
      datosPorCorregir: porCorregir(user),
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Auth] update profile error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
