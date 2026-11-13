import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Linking, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as Application from 'expo-application'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { API_BASE_URL } from '../config/api'
import { HojaModal } from './HojaModal'
import { Colors } from '../theme/colors'
import { clayPrimaryShadow, radius, spacing, typography } from '../theme/claymorphism'
import { useBottomSpace } from '../hooks/useBottomSpace'

// ============================================================
// Aviso de versión nueva (2026-11-13)
// ============================================================
// Pregunta a `GET /app/version` al abrir y al volver a primer plano (como
// mucho cada 6 h). Compara el número de build instalado —el versionCode que
// EAS sube en cada build— con dos números del backend:
//
// - por debajo de `minBuild`: pantalla que no se cierra hasta actualizar
//   (para cuando un cambio del backend rompe a las builds viejas);
// - por debajo de `latestBuild`: hoja que se puede cerrar; vuelve a salir
//   recién cuando se publique otra build.
//
// Sin Firebase: los dos números ya los da el backend y así no entra un SDK
// nativo nuevo. Los cambios solo de JavaScript llegan por expo-updates y no
// necesitan este aviso.

const CADA_MS = 6 * 60 * 60 * 1000
const CLAVE_DESCARTADA = 'aviso_version_descartada'
const PAQUETE_ANDROID = 'pe.mandaditos.app'

interface InfoPlataforma {
  latestBuild: number
  minBuild: number
  storeUrl: string
}

async function abrirTienda(storeUrl: string) {
  if (Platform.OS === 'android') {
    // La app de Play directo; si no abre, la web.
    try {
      await Linking.openURL(`market://details?id=${PAQUETE_ANDROID}`)
      return
    } catch {
      // sigue abajo
    }
  }
  if (storeUrl) await Linking.openURL(storeUrl).catch(() => {})
}

export const AvisoVersion = () => {
  const bottom = useBottomSpace()
  const [estado, setEstado] = useState<{ tipo: 'forzado' | 'opcional'; info: InfoPlataforma } | null>(null)
  const ultimaConsulta = useRef(0)

  const consultar = useCallback(async () => {
    if (Date.now() - ultimaConsulta.current < CADA_MS) return
    ultimaConsulta.current = Date.now()
    const instalada = Number(Application.nativeBuildVersion)
    if (!Number.isFinite(instalada) || instalada <= 0) return
    try {
      const control = new AbortController()
      const t = setTimeout(() => control.abort(), 8000)
      const r = await fetch(`${API_BASE_URL}/app/version`, {
        signal: control.signal,
        // Nunca de la caché: subir LATEST/MIN tiene que verse al próximo control.
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      })
      clearTimeout(t)
      if (!r.ok) return
      const datos = (await r.json()) as Record<'android' | 'ios', InfoPlataforma>
      const info = Platform.OS === 'ios' ? datos.ios : datos.android
      if (!info) return
      if (info.minBuild > 0 && instalada < info.minBuild) {
        setEstado({ tipo: 'forzado', info })
        return
      }
      if (info.latestBuild > 0 && instalada < info.latestBuild) {
        // Ya la cerró para esta misma build: no insistir.
        const descartada = await AsyncStorage.getItem(CLAVE_DESCARTADA).catch(() => null)
        if (descartada === String(info.latestBuild)) return
        setEstado({ tipo: 'opcional', info })
      }
    } catch {
      // Sin red o backend viejo: no se avisa. Vuelve a intentar al volver a la app.
      ultimaConsulta.current = 0
    }
  }, [])

  useEffect(() => {
    void consultar()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void consultar()
    })
    return () => sub.remove()
  }, [consultar])

  const ahoraNo = async () => {
    if (estado?.tipo === 'opcional') {
      await AsyncStorage.setItem(CLAVE_DESCARTADA, String(estado.info.latestBuild)).catch(() => {})
    }
    setEstado(null)
  }

  if (estado?.tipo === 'forzado') {
    return (
      // Sin `onRequestClose` que cierre: el botón atrás de Android no la quita.
      <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
        <View style={[styles.forzado, { paddingBottom: bottom.footer + spacing.lg }]}>
          <View style={styles.icono}>
            <Ionicons name="rocket" size={40} color={Colors.primary} />
          </View>
          <Text style={styles.titulo}>Actualiza Mandaditos</Text>
          <Text style={styles.texto}>
            Esta versión ya no es compatible. Descarga la nueva desde la tienda para seguir pidiendo y repartiendo.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.boton, clayPrimaryShadow]}
            onPress={() => void abrirTienda(estado.info.storeUrl)}
          >
            <Text style={styles.botonTexto}>Actualizar</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    )
  }

  return (
    <HojaModal visible={estado?.tipo === 'opcional'} onRequestClose={() => void ahoraNo()}>
      <View style={styles.fondo}>
        <TouchableOpacity style={StyleSheet.absoluteFill} accessible={false} onPress={() => void ahoraNo()} />
        <View style={[styles.hoja, { paddingBottom: bottom.footer + spacing.md }]}>
          <View style={styles.icono}>
            <Ionicons name="sparkles" size={32} color={Colors.primary} />
          </View>
          <Text style={styles.titulo}>Hay una versión nueva</Text>
          <Text style={styles.texto}>Trae mejoras y arreglos. Actualizar toma un minuto.</Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.boton, clayPrimaryShadow]}
            onPress={() => {
              if (estado) void abrirTienda(estado.info.storeUrl)
              setEstado(null)
            }}
          >
            <Text style={styles.botonTexto}>Actualizar</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={styles.secundario} onPress={() => void ahoraNo()}>
            <Text style={styles.secundarioTexto}>Ahora no</Text>
          </TouchableOpacity>
        </View>
      </View>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  fondo: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    alignItems: 'center',
  },
  forzado: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  icono: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  titulo: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  texto: { ...typography.body, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 },
  boton: {
    alignSelf: 'stretch',
    minHeight: 52,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  botonTexto: { ...typography.bodyBold, color: Colors.white },
  secundario: { minHeight: 44, justifyContent: 'center', marginTop: spacing.sm },
  secundarioTexto: { ...typography.bodyBold, color: Colors.textSecondary },
})
