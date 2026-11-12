import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useSonidoDePago } from '../../hooks/useSonidoDePago'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>

type Props = {
  route: {
    params: {
      orderId: string
      /** Ciclo 75: solo el pedido cobrado suena. */
      pagado?: boolean
    }
  }
}

export const OrderSuccessScreen = ({ route }: Props) => {
  const navigation = useNavigation<NavigationProp>()
  const { orderId, pagado = true } = route.params

  // Suena acá y no en el checkout: esa pantalla se desmonta en el mismo
  // instante con `navigation.replace`, y el reproductor se libera con ella —el
  // sonido se cortaba a la mitad—.
  useSonidoDePago(pagado)

  return (
    <View style={styles.container}>
      <View style={[styles.successCard, clayShadow]}>
        {/* Sin pagar no hay pedido en cocina (ciclo 81): decir "confirmado"
            era mentirle a quien tocó "Pagar después". */}
        <View style={styles.iconContainer}>
          <Ionicons
            name={pagado ? 'checkmark-circle' : 'time-outline'}
            size={80}
            color={pagado ? Colors.success : Colors.warning}
          />
        </View>
        <Text style={styles.title}>{pagado ? '¡Pedido Confirmado!' : 'Falta pagar tu pedido'}</Text>
        <Text style={styles.subtitle}>
          {pagado
            ? `Tu pedido #${orderId.slice(0, 8)} está siendo preparado`
            : `El local prepara el pedido #${orderId.slice(0, 8)} cuando lo pagas`}
        </Text>
        <Text style={styles.description}>
          {pagado
            ? 'Te avisamos cuando esté listo. Entonces confirmas tu dirección en el mapa y eliges repartidor entre las ofertas que lleguen. La tarifa del reparto se paga en la puerta, al recibir.'
            : 'Puedes pagarlo ahora o desde "Mis pedidos". Si no lo pagas en unos 35 minutos se cancela solo, sin ningún cobro.'}
        </Text>

        {!pagado && (
          <TouchableOpacity accessibilityRole="button"
            style={[styles.button, clayShadow]}
            onPress={() => navigation.replace('CourierPayment', { orderId })}
          >
            <Text style={styles.buttonText}>Pagar ahora</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity accessibilityRole="button"
          style={[styles.button, clayShadow]}
          onPress={() => navigation.popToTop()}
        >
          <Text style={styles.buttonText}>Volver al inicio</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.secondaryButton]}
          onPress={() => navigation.replace('CourierTracking', { orderId })}
        >
          <Text style={styles.secondaryButtonText}>Ver mi pedido</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  successCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    width: '100%',
  },
  iconContainer: {
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.headline,
    fontSize: 24,
    marginBottom: spacing.sm,
  },
  subtitle: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  description: {
    ...typography.caption,
    color: Colors.textDisabled,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  button: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    width: '100%',
    alignItems: 'center',
  },
  buttonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  secondaryButton: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    width: '100%',
    alignItems: 'center',
    marginTop: spacing.md,
  },
  secondaryButtonText: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
})
