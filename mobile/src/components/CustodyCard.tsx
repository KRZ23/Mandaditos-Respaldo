import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import { orderService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { Colors } from '../theme/colors'
import type { Custody } from '../types'
import { typography, radius, clayShadow } from '../theme/claymorphism'

/**
 * El encargo que sigue en tu moto (ciclo 38).
 *
 * Cuando un repartidor suelta un mandado que ya había recogido, el mandado deja
 * de ser suyo pero el paquete no. Esta tarjeta es lo único que se lo recuerda —
 * su pantalla de entrega activa está vacía, porque ya no tiene entrega— y desde
 * acá hace las dos cosas que le quedan: corregir dónde está y dictar el código
 * a quien venga a recogerlo.
 */

interface CustodyCardProps {
  custody: Custody
  /** Posición actual, para poder corregir el punto sin escribir nada. */
  currentLocation?: { latitude: number; longitude: number } | null
  onRefresh?: () => void
}

export const CustodyCard = ({ custody, currentLocation, onRefresh }: CustodyCardProps) => {
  // El chat vive en el stack raíz, no en las pestañas del repartidor, así que
  // se resuelve acá dentro en vez de pedirle a la pantalla que lo pase.
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const [code, setCode] = React.useState<string | null>(null)
  const [generating, setGenerating] = React.useState(false)
  const [moving, setMoving] = React.useState(false)

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      const res = await orderService.generateHandoffCode(custody.orderId)
      setCode(res.code)
      notify.success(
        'Código listo',
        `Díctaselo al repartidor en persona. Vence en ${res.expiresInMinutes} minutos.`,
      )
    } catch (err) {
      notifyError(err, 'No se pudo generar el código')
    } finally {
      setGenerating(false)
    }
  }

  const handleMoveHere = async () => {
    if (!currentLocation) {
      notify.warning('Sin ubicación', 'Activa el GPS para poder actualizar dónde estás.')
      return
    }
    setMoving(true)
    try {
      await orderService.updateHandoffPoint(custody.orderId, currentLocation)
      notify.success('Listo', 'Actualizamos dónde está el encargo.')
      onRefresh?.()
    } catch (err) {
      notifyError(err, 'No se pudo actualizar el punto')
    } finally {
      setMoving(false)
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.iconBox}>
          <Ionicons name="cube" size={20} color={Colors.warning} />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Tienes un encargo contigo</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {custody.itemDescription ?? 'Encargo sin descripción'}
          </Text>
        </View>
      </View>

      <Text style={styles.explicacion}>
        {custody.hasRelief
          ? `${custody.reliefName ?? 'Otro repartidor'} va en camino a recogerlo. Cuando llegue, genera el código y díctaselo.`
          : 'Estamos buscando quién lo recoja. No puedes tomar otros mandados hasta entregarlo.'}
      </Text>

      {custody.handoffAddress ? (
        <View style={styles.puntoRow}>
          <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.puntoText} numberOfLines={2}>{custody.handoffAddress}</Text>
        </View>
      ) : null}

      {/* El código se muestra grande porque hay que leerlo en voz alta con el
          otro repartidor delante, muchas veces con casco y sol de frente. */}
      {code && (
        <View style={styles.codeBox}>
          <Text style={styles.codeLabel}>Díctale este código</Text>
          <Text style={styles.code}>{code}</Text>
        </View>
      )}

      <View style={styles.acciones}>
        <TouchableOpacity accessibilityRole="button" style={styles.accion} onPress={handleMoveHere} disabled={moving}>
          {moving ? (
            <ActivityIndicator size="small" color={Colors.textPrimary} />
          ) : (
            <>
              <Ionicons name="navigate-outline" size={18} color={Colors.textPrimary} />
              <Text style={styles.accionText}>Estoy en otro lado</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button"
          style={styles.accion}
          onPress={() => navigation.navigate('Chat', { orderId: custody.orderId })}
        >
          <Ionicons name="chatbubble-outline" size={18} color={Colors.textPrimary} />
          <Text style={styles.accionText}>Chat</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity accessibilityRole="button"
        style={[styles.codeButton, !custody.hasRelief && styles.codeButtonSecundario]}
        onPress={handleGenerate}
        disabled={generating}
      >
        {generating ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.codeButtonText}>
            {code ? 'Generar otro código' : 'Generar código de entrega'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 149, 0, 0.35)',
    padding: 16,
    gap: 12,
    ...clayShadow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 149, 0, 0.12)',
  },
  headerText: {
    flex: 1,
  },
  title: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  explicacion: {
    ...typography.small,
    color: Colors.textPrimary,
  },
  puntoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  puntoText: {
    ...typography.small,
    color: Colors.textSecondary,
    flex: 1,
  },
  codeBox: {
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    paddingVertical: 14,
  },
  codeLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  code: {
    fontSize: 34,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontWeight: '800',
    letterSpacing: 8,
    color: Colors.textPrimary,
    marginTop: 4,
  },
  acciones: {
    flexDirection: 'row',
    gap: 10,
  },
  accion: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    paddingVertical: 12,
  },
  accionText: {
    ...typography.small,
    color: Colors.textPrimary,
  },
  codeButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  // Sin nadie en camino, generar el código es prematuro: se deja disponible
  // pero sin el peso visual de la acción principal.
  codeButtonSecundario: {
    opacity: 0.6,
  },
  codeButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
