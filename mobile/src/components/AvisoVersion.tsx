import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Image, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BottomWaves, useAlturaOlas } from '../screens/auth/login/BottomWaves'
import { Ionicons } from '@expo/vector-icons'
import * as Application from 'expo-application'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { API_BASE_URL } from '../config/api'
import { HojaModal } from './HojaModal'
import { Colors } from '../theme/colors'
import { clayShadow, radius, spacing, typography } from '../theme/claymorphism'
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

const LOGO = require('../../assets/splash/logo_mandaditos.png')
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
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const altoOlas = useAlturaOlas(width)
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

  const instalada = Application.nativeBuildVersion ?? '—'

  if (estado?.tipo === 'forzado') {
    return (
      // Sin `onRequestClose` que cierre: el botón atrás de Android no la quita.
      <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
        <View style={styles.forzado}>
          <BottomWaves width={width} />
          <ScrollView
            contentContainerStyle={[styles.forzadoContenido, { paddingTop: insets.top + spacing.xl, paddingBottom: altoOlas + spacing.lg }]}
            showsVerticalScrollIndicator={false}
          >
            <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityIgnoresInvertColors />
            <View style={styles.pastilla}>
              <Ionicons name="arrow-up-circle" size={14} color={Colors.primaryText} />
              <Text style={styles.pastillaTexto}>Nueva versión disponible</Text>
            </View>
            <Text style={styles.tituloGrande}>Actualiza para seguir</Text>
            <Text style={styles.texto}>
              Esta versión de Mandaditos ya no funciona con nuestro servidor. Toma un minuto y no pierdes nada: tu
              cuenta y tus pedidos siguen ahí.
            </Text>

            <View style={[styles.tarjeta, clayShadow]}>
              <Novedad icono="flash" titulo="Más rápida y estable" detalle="Arreglos que se notan al pedir y al repartir." />
              <Novedad icono="shield-checkmark" titulo="Tus datos, intactos" detalle="Tu sesión, mandados y pedidos se conservan." />
              <Novedad icono="phone-portrait" titulo="Necesaria para usar la app" detalle="Sin actualizar no se pueden pedir ni tomar mandados." ultimo />
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.boton}
              onPress={() => void abrirTienda(estado.info.storeUrl)}
            >
              <Ionicons name="logo-google-playstore" size={20} color={Colors.white} />
              <Text style={styles.botonTexto} numberOfLines={1}>Actualizar ahora</Text>
            </TouchableOpacity>
            <Text style={styles.build}>Se actualiza desde Google Play · versión instalada {instalada}</Text>
          </ScrollView>
        </View>
      </Modal>
    )
  }

  return (
    <HojaModal visible={estado?.tipo === 'opcional'} onRequestClose={() => void ahoraNo()}>
      <View style={styles.fondo}>
        <TouchableOpacity style={StyleSheet.absoluteFill} accessible={false} onPress={() => void ahoraNo()} />
        <View style={[styles.hoja, { paddingBottom: bottom.footer + spacing.md }]}>
          <View style={styles.asa} />
          <View style={styles.cabecera}>
            <View style={styles.iconoChico}>
              <Ionicons name="sparkles" size={24} color={Colors.primary} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.titulo}>Hay una versión nueva</Text>
              <Text style={styles.sub}>Mejoras y arreglos para tu Mandaditos</Text>
            </View>
          </View>
          <Text style={styles.textoHoja}>
            Actualizar toma un minuto y no cambia nada de tu cuenta. Puedes hacerlo ahora o más tarde.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.boton}
            onPress={() => {
              if (estado) void abrirTienda(estado.info.storeUrl)
              setEstado(null)
            }}
          >
            <Ionicons name="logo-google-playstore" size={20} color={Colors.white} />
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

const Novedad = ({
  icono,
  titulo,
  detalle,
  ultimo,
}: {
  icono: keyof typeof Ionicons.glyphMap
  titulo: string
  detalle: string
  ultimo?: boolean
}) => (
  <View style={[styles.novedad, !ultimo && styles.conDivisor]}>
    <View style={styles.tile}>
      <Ionicons name={icono} size={18} color={Colors.primary} />
    </View>
    <View style={styles.flex}>
      <Text style={styles.novedadTitulo}>{titulo}</Text>
      <Text style={styles.sub}>{detalle}</Text>
    </View>
  </View>
)

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fondo: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  asa: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: spacing.md },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconoChico: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titulo: { ...typography.title, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  sub: { ...typography.small, color: Colors.textSecondary, marginTop: 1 },
  textoHoja: { ...typography.caption, color: Colors.textSecondary, marginTop: spacing.md },
  forzado: { flex: 1, backgroundColor: Colors.background },
  forzadoContenido: { paddingHorizontal: spacing.lg, alignItems: 'center' },
  logo: { width: 150, height: 190, marginBottom: spacing.sm },
  pastilla: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
    marginBottom: spacing.sm,
  },
  pastillaTexto: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.primaryText },
  tituloGrande: { ...typography.headline, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary, textAlign: 'center' },
  texto: { ...typography.caption, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 },
  tarjeta: {
    alignSelf: 'stretch',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    marginTop: spacing.lg,
  },
  novedad: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  conDivisor: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  tile: { width: 38, height: 38, borderRadius: 12, backgroundColor: Colors.chipBg, alignItems: 'center', justifyContent: 'center' },
  novedadTitulo: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  boton: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: 8,
    minHeight: 52,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  botonTexto: { ...typography.bodyBold, color: Colors.white },
  secundario: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs },
  secundarioTexto: { ...typography.bodyBold, color: Colors.textSecondary },
  build: { ...typography.small, color: Colors.textDisabled, marginTop: spacing.md },
})
