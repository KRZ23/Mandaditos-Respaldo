import React, { useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, Image, Pressable, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { HojaModal } from '../HojaModal'
import { merchantChatService } from '../../services'
import type { EstadoReembolso } from '../../services/merchantChatService'
import { Colors } from '../../theme/colors'
import { typography, radius, spacing } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'

// ============================================================
// Estado del reembolso (plan 100)
// ============================================================
// Antes el cliente solo recibía un push al crearse la devolución y no tenía
// dónde ver si se la hicieron. Un "¿y mi plata?" sin respuesta termina en
// reclamo; aquí ve el monto, por dónde vuelve, en qué va y el comprobante.

const ESTADO: Record<EstadoReembolso['status'], { texto: string; icono: keyof typeof Ionicons.glyphMap; color: string; fondo: string }> = {
  PENDING: { texto: 'En proceso', icono: 'time-outline', color: Colors.warningText, fondo: Colors.warningBorder },
  SENT: { texto: 'En proceso', icono: 'time-outline', color: Colors.warningText, fondo: Colors.warningBorder },
  DONE: { texto: 'Devuelto', icono: 'checkmark-circle', color: Colors.successText, fondo: Colors.successBorder },
  FAILED: { texto: 'Con problemas', icono: 'alert-circle', color: Colors.errorText, fondo: Colors.errorBorder },
}

function explicacion(r: EstadoReembolso): string {
  const medio = r.method === 'TARJETA' ? 'a tu tarjeta' : `por ${r.method === 'PLIN' ? 'Plin' : 'Yape'}`
  if (r.status === 'DONE') {
    return r.method === 'TARJETA'
      ? 'Mercado Pago ya lo devolvió a tu tarjeta. Tu banco puede tardar unos días en mostrarlo.'
      : `El local te lo devolvió ${medio}. Revisa tu app de ${r.method === 'PLIN' ? 'Plin' : 'Yape'}.`
  }
  if (r.status === 'FAILED') return 'La devolución falló. Nuestro equipo ya está avisado y la vuelve a intentar.'
  return r.method === 'TARJETA'
    ? 'Mercado Pago lo está devolviendo a tu tarjeta.'
    : `El local tiene que devolvértelo ${medio} y subir el comprobante.`
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function ReembolsoCard({ orderId, reembolsos }: { orderId: string; reembolsos: EstadoReembolso[] }) {
  const [foto, setFoto] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  if (reembolsos.length === 0) return null
  const cerrar = () => setFoto(null)

  const verComprobante = async (r: EstadoReembolso) => {
    setCargando(true)
    try {
      setFoto(await merchantChatService.comprobante(orderId, r.id))
    } finally {
      setCargando(false)
    }
  }

  return (
    <View style={styles.card} accessibilityRole="summary">
      <Text style={styles.titulo}>Tu reembolso</Text>
      {reembolsos.map((r) => {
        const e = ESTADO[r.status]
        return (
          <View key={r.id} style={styles.fila}>
            <View style={styles.cabecera}>
              <Text style={styles.monto}>{formatCurrency(r.amount)}</Text>
              <View style={[styles.chip, { backgroundColor: e.fondo }]}>
                <Ionicons name={e.icono} size={14} color={e.color} />
                <Text style={[styles.chipTexto, { color: e.color }]}>{e.texto}</Text>
              </View>
            </View>
            <Text style={styles.detalle}>{explicacion(r)}</Text>
            <Text style={styles.fecha}>
              Solicitado el {fecha(r.createdAt)}
              {r.completedAt ? ` · Devuelto el ${fecha(r.completedAt)}` : ''}
            </Text>
            {r.hasProof ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => verComprobante(r)}
                disabled={cargando}
                style={styles.enlace}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="receipt-outline" size={16} color={Colors.primaryText} />
                <Text style={styles.enlaceTexto}>{cargando ? 'Abriendo…' : 'Ver comprobante'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )
      })}
      <HojaModal visible={!!foto} onRequestClose={cerrar} statusBarTranslucent>
        {/* Tocar fuera cierra; la hoja va pegada abajo y la imagen cabe en pantalla. */}
        <Pressable accessible={false} style={styles.fondo} onPress={cerrar}>
          <Pressable accessible={false} style={[styles.hoja, { paddingBottom: insets.bottom + spacing.md }]} onPress={() => {}}>
            <View style={styles.asa} />
            <View style={styles.hojaCabecera}>
              <Text style={styles.titulo}>Comprobante de la devolución</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cerrar comprobante"
                onPress={cerrar}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={styles.cerrar}
              >
                <Ionicons name="close" size={22} color={Colors.textPrimary} />
              </TouchableOpacity>
            </View>
            {foto ? (
              <Image
                source={{ uri: foto }}
                style={[styles.foto, { height: Math.min(520, height * 0.6) }]}
                resizeMode="contain"
                accessibilityLabel="Captura de la devolución"
              />
            ) : null}
            <TouchableOpacity accessibilityRole="button" onPress={cerrar} style={styles.botonCerrar}>
              <Text style={styles.botonCerrarTexto}>Cerrar</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </HojaModal>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  titulo: { ...typography.bodyBold, color: Colors.textPrimary },
  fila: { gap: 4 },
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monto: { ...typography.title, color: Colors.textPrimary },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  chipTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold' },
  detalle: { ...typography.caption, color: Colors.textSecondary },
  fecha: { ...typography.small, color: Colors.textSecondary },
  enlace: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  enlaceTexto: { ...typography.bodyBold, color: Colors.primaryText },
  fondo: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: 10,
    gap: spacing.md,
  },
  asa: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: Colors.border },
  hojaCabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cerrar: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  foto: { width: '100%', borderRadius: radius.md, backgroundColor: Colors.background },
  botonCerrar: { minHeight: 48, borderRadius: radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  botonCerrarTexto: { ...typography.bodyBold, color: Colors.white },
})
