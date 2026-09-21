import React, { useCallback, useState } from 'react'
import { TermsModal } from './TermsModal'
import { TERMS_VERSION } from '../config/legal'
import { authService } from '../services'
import { useAuthStore } from '../store/authStore'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'

/**
 * Los términos, a quien todavía no los aceptó (ciclo 72).
 *
 * El registro ya los exige, pero las cuentas de repartidor y de comercio las
 * crea el panel: entraban a trabajar sin haber aceptado nada, y sus
 * obligaciones —custodia, traspaso, qué pasa si sueltan un encargo— no estaban
 * escritas en ninguna parte que ellos hubieran visto.
 *
 * Sirve también para cuando cambie la versión: el día que `TERMS_VERSION` suba,
 * todos vuelven a pasar por acá sin tener que registrarse de nuevo.
 *
 * El administrador queda fuera. Su cuenta es un rol operativo que crea la
 * empresa, no alguien que contrata el servicio desde la app.
 */
export const CompuertaTerminos = () => {
  const user = useAuthStore((s) => s.user)
  const updateUser = useAuthStore((s) => s.updateUser)
  const logout = useAuthStore((s) => s.logout)
  const [enviando, setEnviando] = useState(false)

  const aceptar = useCallback(async () => {
    if (enviando) return
    setEnviando(true)
    try {
      await authService.acceptTerms(TERMS_VERSION)
      updateUser({ termsVersion: TERMS_VERSION })
    } catch (err) {
      // Sin constancia en el servidor no se cierra: aceptar y que no quede
      // registrado es justo el agujero que este ciclo viene a tapar.
      notify.error('No se pudo registrar', notifyError(err, 'Revisá tu conexión e intentá de nuevo.'))
    } finally {
      setEnviando(false)
    }
  }, [enviando, updateUser])

  if (!user || user.role === 'PLATFORM_ADMIN') return null
  if (user.termsVersion === TERMS_VERSION) return null

  return (
    <TermsModal
      visible
      obligatorio
      rol={user.role}
      initialTab={user.role === 'DRIVER' || user.role === 'MERCHANT' ? 'rol' : 'terms'}
      onAccept={aceptar}
      // La única salida sin aceptar. `onClose` lo llama el botón de aceptar
      // después de `onAccept`, así que cerrar sesión acá sería cerrarla siempre;
      // por eso no hace nada y la salida vive en el propio modal.
      onClose={() => {}}
      onRechazar={logout}
    />
  )
}
