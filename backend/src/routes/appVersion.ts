import { Router, Request, Response } from 'express'
import { ultimaVersionAndroid } from '../services/playVersion'

// ============================================================
// Versión de la app (2026-11-13)
// ============================================================
// La app pregunta al abrir si hay una build más nueva en la tienda y si la
// suya todavía se acepta. Se compara el número de build (versionCode en
// Android, buildNumber en iOS): EAS lo sube solo en cada build de producción
// (`autoIncrement`); `version` es la versión de runtime de expo-updates.
//
// - LATEST: la build publicada, consultada a Play con respaldo manual. Por debajo,
//   aviso que se puede cerrar.
// - MIN: la más vieja que todavía funciona con el backend. Por debajo, la app
//   bloquea hasta actualizar. Subirla es la herramienta para cuando un cambio
//   del backend rompe a las builds viejas (pasó con el código de entrega).
//
// Sin variables (0) no se avisa nada: el endpoint existe antes que la build.

const router = Router()

const numero = (v: string | undefined) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

router.get('/app/version', (_req: Request, res: Response) => {
  // Sin caché: al subir LATEST o MIN tiene que verse en el acto. La app ya
  // pregunta como mucho cada 6 h, así que la carga es mínima.
  res.set('Cache-Control', 'no-store')
  res.json({
    android: {
      latestBuild: ultimaVersionAndroid(numero(process.env.APP_ANDROID_LATEST_BUILD)),
      minBuild: numero(process.env.APP_ANDROID_MIN_BUILD),
      storeUrl:
        process.env.APP_ANDROID_STORE_URL ?? 'https://play.google.com/store/apps/details?id=pe.mandaditos.app',
    },
    ios: {
      latestBuild: numero(process.env.APP_IOS_LATEST_BUILD),
      minBuild: numero(process.env.APP_IOS_MIN_BUILD),
      storeUrl: process.env.APP_IOS_STORE_URL ?? '',
    },
  })
})

export default router
