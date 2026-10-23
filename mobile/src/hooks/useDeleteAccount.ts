import { useCallback, useState } from 'react'
import { authService } from '../services'
import { useAuthStore } from '../store/authStore'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { confirmar, avisar } from '../store/dialogoStore'

/**
 * Borrar mi cuenta (ciclo 66).
 *
 * Google Play lo exige desde que la app permite registrarse: tiene que haber
 * un camino dentro de la app, no solo un correo a soporte.
 *
 * Dos confirmaciones y no una. La primera explica qué se borra y qué se
 * conserva —nadie debería enterarse después de que sus pedidos siguen en la
 * contabilidad—; la segunda existe porque esto no se puede deshacer y el botón
 * está a un toque de "Cerrar sesión", que sí.
 */
export function useDeleteAccount() {
  const logout = useAuthStore((s) => s.logout)
  const [ocupado, setOcupado] = useState(false)

  const ejecutar = useCallback(async () => {
    setOcupado(true)
    try {
      await authService.deleteAccount()
      // Cerrar sesión ANTES de avisar: el token ya no vale y cualquier
      // pantalla que siga montada empezaría a recibir 401.
      logout()
      notify.success('Cuenta eliminada', 'Tus datos personales se borraron.')
    } catch (err) {
      notify.error('No se pudo borrar', notifyError(err, 'Intenta de nuevo en un momento.'))
    } finally {
      setOcupado(false)
    }
  }, [logout])

  const confirmarDefinitivo = useCallback(async () => {
    const ok = await confirmar({
      titulo: '¿Seguro?',
      mensaje: 'Esto no se puede deshacer. Vas a tener que crear una cuenta nueva si quieres volver.',
      aceptar: 'Borrar mi cuenta',
      destructivo: true,
    })
    if (ok) await ejecutar()
  }, [ejecutar])

  const pedirBorrado = useCallback(async () => {
    if (ocupado) return
    setOcupado(true)
    try {
      const estado = await authService.deletionEligibility()
      if (!estado.canDelete) {
        await avisar('Todavía no', estado.message ?? 'No podemos borrar tu cuenta en este momento.')
        return
      }
      setOcupado(false)
      const seguir = await confirmar({
        titulo: 'Eliminar mi cuenta',
        mensaje:
          'Se borran tu nombre, correo, teléfono, foto y documentos.\n\n' +
          'Tus pedidos y pagos ya hechos se conservan sin tu nombre, porque son la ' +
          'contabilidad del servicio, y los reclamos se guardan porque la ley obliga.',
        aceptar: 'Continuar',
        destructivo: true,
      })
      if (seguir) await confirmarDefinitivo()
    } catch (err) {
      notify.error('No se pudo comprobar', notifyError(err, 'Intenta de nuevo en un momento.'))
    } finally {
      setOcupado(false)
    }
  }, [ocupado, confirmarDefinitivo])

  return { ocupado, pedirBorrado }
}
