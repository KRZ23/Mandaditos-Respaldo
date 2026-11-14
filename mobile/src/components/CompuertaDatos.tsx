import React, { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { HojaModal } from './HojaModal'
import { AuthButton, AuthField, AuthLink, FormMessage } from '../screens/auth/authUi'
import { authService } from '../services'
import { useAuthStore } from '../store/authStore'
import { notify } from '../store/feedbackStore'
import { useBottomSpace } from '../hooks/useBottomSpace'
import {
  errorDeCelular,
  errorDeNombre,
  normalizarCelular,
  normalizarNombre,
} from '../utils/identidad'
import { TERMS_VERSION } from '../config/legal'
import { Colors } from '../theme/colors'
import { typography, radius, spacing } from '../theme/claymorphism'
import type { DatoPorCorregir } from '../types'

type ErrorApi = { status?: number; message?: string }

/**
 * Nombre o celular que no pasan las reglas de hoy (2026-11-14).
 *
 * El registro aceptaba cualquier texto hasta el 2026-11-09 y quedaron cuentas
 * como "C C" con el celular 999999999, o un número guardado con un espacio en
 * medio. El servidor marca qué tiene mal cada una (`datosPorCorregir`) y acá
 * se pide solo eso: a quien tiene mal el nombre no se le pregunta el celular.
 *
 * No se cierra sin guardar. La única salida es cerrar sesión, como en la
 * compuerta de términos. El administrador no la ve (el servidor no lo marca).
 */
export const CompuertaDatos = () => {
  const user = useAuthStore((s) => s.user)
  const updateUser = useAuthStore((s) => s.updateUser)
  const logout = useAuthStore((s) => s.logout)
  const { footer } = useBottomSpace()

  const faltan: DatoPorCorregir[] = user?.datosPorCorregir ?? []
  const pideNombre = faltan.includes('firstName')
  const pideApellido = faltan.includes('lastName')
  const pideCelular = faltan.includes('phone')

  const [nombres, setNombres] = useState('')
  const [apellidos, setApellidos] = useState('')
  const [celular, setCelular] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  // Se precarga lo que tiene: "Andrade Gamio" no tiene que volver a escribirse
  // si solo le falta corregir el nombre.
  useEffect(() => {
    if (!user) return
    setNombres(user.firstName ?? '')
    setApellidos(user.lastName ?? '')
    setCelular((user.phone ?? '').replace(/\D/g, '').slice(-9))
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  if (!user || faltan.length === 0) return null
  // La compuerta de términos va primero: esta espera a que la cierren.
  const aceptada = user.role === 'DRIVER' ? user.driverTermsVersion : user.termsVersion
  if (user.role !== 'PLATFORM_ADMIN' && aceptada !== TERMS_VERSION) return null

  const guardar = async () => {
    if (guardando) return
    setError('')
    const cambios: { firstName?: string; lastName?: string; phone?: string } = {}
    if (pideNombre) {
      const e = errorDeNombre(nombres, 'nombres')
      if (e) return setError(e)
      cambios.firstName = normalizarNombre(nombres)
    }
    if (pideApellido) {
      const e = errorDeNombre(apellidos, 'apellidos')
      if (e) return setError(e)
      cambios.lastName = normalizarNombre(apellidos)
    }
    if (pideCelular) {
      const e = errorDeCelular(celular)
      if (e) return setError(e)
      cambios.phone = normalizarCelular(celular)
    }
    setGuardando(true)
    try {
      const actualizado = await authService.updateProfile(cambios)
      updateUser({
        firstName: actualizado.firstName,
        lastName: actualizado.lastName,
        phone: actualizado.phone,
        datosPorCorregir: actualizado.datosPorCorregir ?? [],
      })
      notify.success('Datos actualizados')
    } catch (err) {
      const e = (err ?? {}) as ErrorApi
      // 4xx: el servidor dice qué regla no pasó. Los 5xx no se muestran (ciclo 29).
      setError(
        e.status && e.status >= 400 && e.status < 500 && e.message
          ? e.message
          : 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.',
      )
    } finally {
      setGuardando(false)
    }
  }

  const titulo =
    pideCelular && !pideNombre && !pideApellido
      ? 'Actualiza tu número de celular'
      : pideCelular
        ? 'Actualiza tu nombre y tu celular'
        : 'Actualiza tu nombre'
  const explicacion =
    pideCelular && !pideNombre && !pideApellido
      ? 'El número que tenemos no es válido. El repartidor lo usa para llamarte cuando llega.'
      : 'Lo que tenemos no parece tu nombre real. Así te verá el repartidor al entregar tu mandado.'

  return (
    <HojaModal visible onRequestClose={() => {}}>
      <View style={styles.contenedor}>
        <View style={[styles.hoja, { paddingBottom: footer }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.contenido}>
            <Text style={styles.titulo} accessibilityRole="header">
              {titulo}
            </Text>
            <Text style={styles.texto}>{explicacion}</Text>
            {pideNombre && (
              <AuthField
                label="Nombres"
                value={nombres}
                onChangeText={(v) => { setNombres(v); setError('') }}
                placeholder="María Fernanda"
                autoCapitalize="words"
                autoComplete="given-name"
                textContentType="givenName"
                maxLength={60}
              />
            )}
            {pideApellido && (
              <AuthField
                label="Apellidos"
                value={apellidos}
                onChangeText={(v) => { setApellidos(v); setError('') }}
                placeholder="Rojas Díaz"
                autoCapitalize="words"
                autoComplete="family-name"
                textContentType="familyName"
                maxLength={60}
              />
            )}
            {pideCelular && (
              <AuthField
                label="Celular"
                value={celular}
                onChangeText={(v) => { setCelular(v.replace(/\D/g, '').slice(0, 9)); setError('') }}
                placeholder="9 dígitos"
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                maxLength={9}
              />
            )}
            {error ? <FormMessage kind="error">{error}</FormMessage> : null}
            <AuthButton label="Guardar" onPress={guardar} loading={guardando} />
            <AuthLink label="Cerrar sesión" onPress={logout} />
          </ScrollView>
        </View>
      </View>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  contenedor: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  hoja: {
    maxHeight: '90%',
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  contenido: {
    gap: spacing.sm + 4,
    padding: spacing.lg,
  },
  titulo: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  texto: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
})
