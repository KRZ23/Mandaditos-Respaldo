import React, { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Colors } from '../theme/colors'
import { typography, radius, spacing } from '../theme/claymorphism'
import { useBottomSpace } from '../hooks/useBottomSpace'
import { HojaModal } from './HojaModal'

// ============================================================
// Aviso al entrar a Courier (2026-11-09)
// ============================================================
// No todos los negocios de Paita trabajan con Mandaditos. Sin este aviso, quien
// busca su pollería de siempre y no la encuentra cree que la app no sirve, o que
// Courier está roto. La salida existe y es la otra mitad de la app: pedir por su
// cuenta y mandar a recoger con un mandado.
//
// Sale cada vez que se abre Courier, hasta que la persona marca "No volver a
// mostrar". Se guarda solo en este teléfono.

const CLAVE = 'courier-aviso-oculto'

interface Props {
  /** Lleva a Mandados, al mapa para pedir. */
  onPedirMandado: () => void
}

export const CourierAvisoSheet = ({ onPedirMandado }: Props) => {
  const bottomSpace = useBottomSpace()
  const [visible, setVisible] = useState(false)
  const [noMostrar, setNoMostrar] = useState(false)

  useEffect(() => {
    let vivo = true
    AsyncStorage.getItem(CLAVE)
      .then((v) => {
        if (vivo && v !== '1') setVisible(true)
      })
      .catch(() => {
        // Sin almacenamiento, mejor avisar de más que de menos.
        if (vivo) setVisible(true)
      })
    return () => {
      vivo = false
    }
  }, [])

  const cerrar = () => {
    setVisible(false)
    if (noMostrar) AsyncStorage.setItem(CLAVE, '1').catch(() => {})
  }

  return (
    <HojaModal visible={visible} onRequestClose={cerrar} statusBarTranslucent>
      <Pressable accessible={false} style={styles.fondo} onPress={cerrar}>
        <Pressable
          accessible={false}
          style={[styles.hoja, { paddingBottom: bottomSpace.footer + spacing.md }]}
          onPress={() => {}}
        >
          <View style={styles.asa} />

          <View style={styles.cabecera}>
            <View style={styles.sello}>
              <Ionicons name="storefront" size={26} color={Colors.primary} />
            </View>
            <Text style={styles.titulo} accessibilityRole="header">
              Así funciona Courier
            </Text>
          </View>

          <View style={styles.punto}>
            <View style={styles.puntoIcono}>
              <Ionicons name="checkmark-circle" size={20} color={Colors.successText} />
            </View>
            <View style={styles.puntoTexto}>
              <Text style={styles.puntoTitulo}>Solo comercios aliados</Text>
              <Text style={styles.puntoCuerpo}>
                Aquí ves los restaurantes y tiendas de Paita que trabajan con Mandaditos. Pides y pagas la comida
                en la app, y el local la prepara.
              </Text>
            </View>
          </View>

          <View style={[styles.punto, styles.puntoDestacado]}>
            <View style={styles.puntoIcono}>
              <Ionicons name="cube" size={20} color={Colors.primary} />
            </View>
            <View style={styles.puntoTexto}>
              <Text style={styles.puntoTitulo}>¿Tu negocio no está en la lista?</Text>
              <Text style={styles.puntoCuerpo}>
                Haz tu pedido directo con el local —por teléfono o en persona— y luego pide un mandadito: un
                repartidor lo recoge y te lo lleva.
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.primario}
            onPress={cerrar}
            accessibilityRole="button"
            accessibilityLabel="Entendido, ver comercios"
          >
            <Text style={styles.primarioTexto}>Ver comercios</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secundario}
            onPress={() => {
              cerrar()
              onPedirMandado()
            }}
            accessibilityRole="button"
            accessibilityLabel="Pedir un mandadito"
          >
            <Ionicons name="bicycle" size={18} color={Colors.primaryText} />
            <Text style={styles.secundarioTexto}>Pedir un mandadito</Text>
          </TouchableOpacity>

          <Pressable
            style={styles.casilla}
            onPress={() => setNoMostrar((v) => !v)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: noMostrar }}
            accessibilityLabel="No volver a mostrar este aviso"
            hitSlop={8}
          >
            <View style={[styles.cuadro, noMostrar && styles.cuadroOn]}>
              {noMostrar && <Ionicons name="checkmark" size={14} color={Colors.white} />}
            </View>
            <Text style={styles.casillaTexto}>No volver a mostrar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  fondo: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md - 2,
  },
  asa: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.border,
    marginBottom: spacing.xs,
  },
  cabecera: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  sello: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titulo: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    textAlign: 'center',
  },
  punto: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
  },
  puntoDestacado: {
    backgroundColor: Colors.chipBg,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  puntoIcono: { paddingTop: 1 },
  puntoTexto: { flex: 1, gap: 2 },
  puntoTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  puntoCuerpo: {
    ...typography.caption,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  primario: {
    minHeight: 52,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  primarioTexto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontSize: 17,
    color: Colors.white,
  },
  secundario: {
    minHeight: 48,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: Colors.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secundarioTexto: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  casilla: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 40,
  },
  cuadro: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.borderWarm,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cuadroOn: {
    backgroundColor: Colors.primaryText,
    borderColor: Colors.primaryText,
  },
  casillaTexto: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
})
