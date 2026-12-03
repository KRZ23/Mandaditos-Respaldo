import React, { useEffect, useRef, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Switch, type TextInputProps, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors, legible } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'
import { useErrandDraftStore, MIN_FEE } from '../store/errandDraftStore'
import { estadoDeOferta, porKm } from '../services'
import type { BandaDeTarifa, EstadoDeOferta } from '../services'
import type { PaymentMethod } from '../types'
import { formatCurrency } from '../utils'

interface PriceOfferSheetProps {
  onDone: () => void
  InputComponent?: React.ComponentType<TextInputProps>
  onInputFocus?: () => void
}

const PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'EFECTIVO', label: 'Efectivo', icon: 'cash-outline' },
  { value: 'YAPE', label: 'Yape', icon: 'qr-code-outline' },
  { value: 'PLIN', label: 'Plin', icon: 'phone-portrait-outline' },
]

/** Cómo se llama cada estado y de qué color se pinta. Nunca solo color. */
const ESTADO: Record<EstadoDeOferta, { texto: string; color: string }> = {
  bajo: { texto: 'Difícil que alguien lo tome', color: Colors.warning },
  justo: { texto: 'Precio normal para esta distancia', color: Colors.success },
  alto: { texto: 'Más de lo normal para esta distancia', color: Colors.info },
}

const RECARGO: Record<string, string> = {
  NOCTURNO: 'tarifa nocturna',
  MADRUGADA: 'tarifa de madrugada',
}

/**
 * Lo que se está pagando por kilómetro, y si eso es mucho o poco (ciclo 70).
 *
 * El recargo horario se nombra en vez de esconderse dentro del número: un
 * precio más alto que no se explica se siente inflado; explicado, es una regla.
 */
const BadgePorKm = ({ fee, banda }: { fee: number; banda: BandaDeTarifa | null }) => {
  const km = porKm(fee, banda)
  if (km == null) return null

  const estado = ESTADO[estadoDeOferta(fee, banda)]
  const recargo = banda && banda.factor > 1 ? RECARGO[banda.banda] : null

  return (
    <View style={styles.badgeRow}>
      <Text style={styles.badgeKm}>
        {banda ? <Text style={styles.badgeRecargo}>{banda.km.toFixed(1)} km · </Text> : null}
        {formatCurrency(km)} por km
        {recargo ? <Text style={styles.badgeRecargo}> · {recargo}</Text> : null}
      </Text>
      <Text style={[styles.badgeEstado, { color: legible(estado.color) }]}>{estado.texto}</Text>
    </View>
  )
}

export const PriceOfferSheet = ({
  onDone,
  InputComponent = TextInput,
  onInputFocus,
}: PriceOfferSheetProps) => {
  const fee = useErrandDraftStore((s) => s.fee)
  const setFee = useErrandDraftStore((s) => s.setFee)
  const paymentMethod = useErrandDraftStore((s) => s.paymentMethod)
  const setPaymentMethod = useErrandDraftStore((s) => s.setPaymentMethod)
  const recipientPays = useErrandDraftStore((s) => s.recipientPays)
  const setRecipientPays = useErrandDraftStore((s) => s.setRecipientPays)

  const tarifa = useErrandDraftStore((s) => s.tarifa)
  const [feeInput, setFeeInput] = useState(() => (fee > 0 ? fee.toFixed(2) : ''))

  // Ciclo 73: la sugerencia puede llegar con la hoja ya abierta. Sin esto el
  // campo se quedaba con el número del primer render —normalmente el mínimo—
  // aunque el borrador ya tuviera otro, y parecía que el precio no se movía.
  const ultimoFee = useRef(fee)
  useEffect(() => {
    if (fee === ultimoFee.current) return
    ultimoFee.current = fee
    setFeeInput(fee > 0 ? fee.toFixed(2) : '')
  }, [fee])
  const [showMethods, setShowMethods] = useState(false)

  /** Lo escrito, en soles con céntimos; `null` si todavía no es un número. */
  const leer = (texto: string): number | null => {
    const n = Number.parseFloat(texto.replace(',', '.'))
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
  }

  // 2026-11-17. El precio escrito se guarda MIENTRAS se escribe. Antes solo al
  // perder el foco o al tocar "Listo": el teclado decimal de iOS no tiene esa
  // tecla, y cerrar la hoja con la X la desmontaba sin pasar por el blur, así
  // que lo escrito se perdía y solo valían los botones de +S/.
  const escribir = (texto: string) => {
    setFeeInput(texto)
    const n = leer(texto)
    // Por debajo del mínimo puede ser un paso intermedio ("1" camino a "12"):
    // se guarda recién al salir del campo, ya acotado.
    if (n == null || n < MIN_FEE) return
    // Que el efecto de arriba no reescriba el campo con "12.00" a media escritura.
    ultimoFee.current = n
    setFee(n)
  }

  const commitFee = () => {
    const n = leer(feeInput)
    const next = n == null || n < MIN_FEE ? MIN_FEE : n
    ultimoFee.current = next
    setFeeInput(next.toFixed(2))
    setFee(next)
  }

  /** Cerrar la hoja también confirma lo escrito. */
  const cerrar = () => {
    commitFee()
    onDone()
  }

  const activeMethod = PAYMENT_METHODS.find((m) => m.value === paymentMethod) || PAYMENT_METHODS[0]

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Ofrece tu precio</Text>
        <TouchableOpacity hitSlop={8} accessibilityLabel="Cerrar" accessibilityRole="button" style={styles.closeButton} onPress={cerrar}>
          <Ionicons name="close" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View style={styles.inputContainer}>
        <Text style={styles.currency}>S/</Text>
        <InputComponent
          style={styles.priceInput}
          value={feeInput}
          onChangeText={escribir}
          onFocus={onInputFocus}
          onBlur={commitFee}
          onSubmitEditing={commitFee}
          placeholder="0.00"
          placeholderTextColor={Colors.textDisabled}
          keyboardType="decimal-pad"
          selectTextOnFocus
          returnKeyType="done"
        />
      </View>

      {/* Chips de ajuste rápido */}
      <View style={styles.quickStepsRow}>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.quickStepBtn, fee <= MIN_FEE && styles.quickStepBtnDisabled]}
          onPress={() => {
            const current = Math.max(MIN_FEE, Math.round((fee - 0.5) * 2) / 2)
            setFee(current)
            setFeeInput(current.toFixed(2))
          }}
          disabled={fee <= MIN_FEE}
        >
          <Ionicons name="remove" size={14} color={fee <= MIN_FEE ? Colors.textDisabled : Colors.textPrimary} />
          <Text style={[styles.quickStepText, fee <= MIN_FEE && styles.quickStepTextDisabled]}>-0.50</Text>
        </TouchableOpacity>

        {[1, 2, 5].map((delta) => (
          <TouchableOpacity
            accessibilityRole="button"
            key={delta}
            style={styles.quickStepBtn}
            onPress={() => {
              const next = Math.round((fee + delta) * 2) / 2
              setFee(next)
              setFeeInput(next.toFixed(2))
            }}
          >
            <Ionicons name="add" size={14} color={Colors.primary} />
            <Text style={styles.quickStepTextPlus}>{formatCurrency(delta, { compacto: true })}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.separator} />

      <TouchableOpacity accessibilityRole="button" style={styles.methodSelectorRow} onPress={() => setShowMethods(!showMethods)}>
        <Ionicons name={activeMethod.icon} size={20} color={Colors.mapStore} />
        <Text style={styles.methodSelectorText}>{activeMethod.label}</Text>
        <Ionicons name={showMethods ? "chevron-up" : "chevron-down"} size={20} color={Colors.textSecondary} />
      </TouchableOpacity>

      {showMethods && (
        <View style={styles.methodsDropdown}>
          {PAYMENT_METHODS.map((m) => (
            <TouchableOpacity accessibilityRole="button"
              key={m.value}
              style={[styles.methodOption, paymentMethod === m.value && styles.methodOptionActive]}
              onPress={() => {
                setPaymentMethod(m.value)
                setShowMethods(false)
              }}
            >
              <Ionicons
                name={m.icon}
                size={20}
                color={paymentMethod === m.value ? Colors.white : Colors.textPrimary}
              />
              <Text style={[styles.methodOptionText, paymentMethod === m.value && styles.methodOptionTextActive]}>
                {m.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Ciclo 70. Reemplaza a los dos chips de "Moto ~ S/ 3 / Auto ~ S/ 6",
          que salían de multiplicar `MIN_FEE` y decían lo mismo para tres
          cuadras que para medio pueblo. */}
      <BadgePorKm fee={fee} banda={tarifa} />

      <View style={styles.toggleRow}>
        <View style={styles.toggleTextContainer}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="cash-outline" size={20} color={Colors.textPrimary} />
            <Text style={styles.toggleTitle}>El destinatario paga el envío</Text>
          </View>
          <Text style={styles.toggleSubtitle}>Al repartidor, cuando el paquete llegue</Text>
        </View>
        <Switch
          value={recipientPays}
          onValueChange={setRecipientPays}
          trackColor={{ false: Colors.border, true: Colors.primary }}
          thumbColor={Colors.white}
        />
      </View>

      <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={cerrar}>
        <Text style={styles.buttonText}>Terminado</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currency: {
    fontSize: 48,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: 'bold',
    color: Colors.textPrimary,
    marginRight: 8,
  },
  priceInput: {
    flex: 1,
    fontSize: 48,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: 'bold',
    color: Colors.textPrimary,
    paddingVertical: 0,
  },
  quickStepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
    marginBottom: 6,
  },
  quickStepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  quickStepBtnDisabled: {
    opacity: 0.4,
  },
  quickStepText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  quickStepTextDisabled: {
    color: Colors.textDisabled,
  },
  quickStepTextPlus: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primary,
  },
  separator: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 4,
  },
  methodSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.md,
    gap: 12,
  },
  methodSelectorText: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    flex: 1,
  },
  methodsDropdown: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: -4,
    marginBottom: 4,
  },
  methodOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  methodOptionActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  methodOptionText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  methodOptionTextActive: {
    color: Colors.white,
  },
  badgeRow: {
    gap: 2,
    marginBottom: 4,
  },
  badgeKm: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  badgeRecargo: {
    ...typography.small,
    color: Colors.textSecondary,
    fontFamily: 'NunitoSans_400Regular',
    fontWeight: '400',
  },
  badgeEstado: {
    ...typography.small,
  },
  tagsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.textPrimary, // Dark green matching screenshot
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  tagText: {
    ...typography.small,
    color: Colors.white,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    padding: 16,
    borderRadius: radius.lg,
    marginTop: 12,
  },
  toggleTextContainer: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  toggleSubtitle: {
    ...typography.small,
    color: Colors.textSecondary,
    marginLeft: 28,
  },
  // Es la acción principal de la hoja: cierra el precio y vuelve al resumen.
  // Estaba en blanco sobre blanco con el texto gris —copiado de una captura—
  // y no se leía como algo pulsable.
  button: {
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: radius.lg,
    alignItems: 'center',
    marginTop: 16,
  },
  buttonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
