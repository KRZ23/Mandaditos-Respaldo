import { RutaPuntos } from './RutaPuntos'
import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Switch } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'
import { formatCurrency } from '../utils'
import { MIN_FEE } from '../store/errandDraftStore'

/**
 * Negociar la tarifa mientras se espera (2026-11-09, estilo inDrive): el precio
 * al centro con − y + de a medio sol, y atajos para subir. Los toques arman un
 * borrador; recién "Subir a …" / "Bajar a …" lo manda. Antes cada toque iba
 * directo al servidor y a todos los repartidores cercanos como un aviso.
 */
const FEE_FINE_STEP = 0.5
const FEE_QUICK_STEPS = [1, 2, 3, 5] as const

/** Suma y redondea a medio sol, sin bajar nunca del mínimo. */
function ajustar(fee: number, delta: number): number {
  return Math.max(MIN_FEE, Math.round((fee + delta) * 2) / 2)
}
import type { FeeSuggestion } from '../services/orderService'
import type { Bid } from '../services'

interface SearchingSheetProps {
  fee: number
  pickupAddress: string
  deliveryAddress: string
  /** Segundos desde que se creó el mandado. */
  elapsedSeconds: number
  /** Repartidores dentro del radio. Conteo real, no estimado. */
  nearbyCount: number
  /** Recomendación del servidor; `null` mientras no haya respuesta todavía. */
  suggestion: FeeSuggestion | null
  /** Sube la tarifa sin salir de la espera; el cambio va en vivo a los repartidores. */
  onRaiseFee: (fee: number) => void
  onCancel: () => void
  busy?: boolean
  /** Ofertas recibidas (ciclo 27), precio ascendente. Vacío = espera de siempre. */
  bids?: Bid[]
  onChooseBid?: (bidId: string) => void
  /** Rechazo del servidor al elegir. Franja dentro de la hoja, no `Alert`. */
  chooseError?: string | null
  onDismissChooseError?: () => void
  /**
   * 2026-11-09. Asignar solo al primer repartidor que acepte el precio
   * publicado, sin esperar a que el cliente toque "Elegir".
   */
  autoAceptar?: boolean
  onToggleAutoAceptar?: (valor: boolean) => void
  /**
   * 2026-11-12: un cliente puede tener varios mandados vivos (hasta
   * `MAX_MANDADOS_VIVOS`). Este sigue buscando repartidor por detrás y el mapa
   * vuelve al primer paso para armar otro. Sin la prop, no se ofrece.
   */
  onPedirOtro?: () => void
}

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

/**
 * Espera en el mapa mientras un repartidor toma el mandado.
 *
 * Antes de esto, crear el pedido saltaba a Mis Mandados: el usuario perdía de
 * vista el mapa justo en el momento en que más quiere mirarlo. Acá se queda
 * viendo su punto de recojo con las ondas, con la tarifa a mano por si nadie
 * pica.
 */
interface Advice {
  text: string
  /** Tarifa a la que invita a subir, si corresponde. */
  raiseTo: number | null
}

/**
 * Traduce la recomendación del servidor a lo que ve el usuario.
 *
 * Dos reglas que no hay que romper:
 *
 *   · Sin repartidores cerca NO se ofrece subir. Subir el precio no hace
 *     aparecer gente, y empujar una subida que no va a cambiar el resultado es
 *     venderle humo a alguien que está esperando.
 *   · Solo se dice que alguien "lo está viendo" cuando de verdad hay gente
 *     cerca a la que se le notificó. Si eso cambia, este texto cambia con ello.
 */
function describeSuggestion(
  suggestion: FeeSuggestion | null,
  nearbyCount: number,
  fee: number,
): Advice {
  if (!suggestion) {
    return { text: 'Avisamos a los repartidores cerca del punto de recojo', raiseTo: null }
  }

  switch (suggestion.reason) {
    case 'no_drivers':
      return { text: 'No hay repartidores cerca en este momento', raiseTo: null }
    case 'below_average':
      return {
        text: suggestion.acceptedAverage
          ? `Los mandados de esta zona se toman en promedio por ${formatCurrency(suggestion.acceptedAverage)}`
          : 'Una tarifa más alta se toma antes',
        raiseTo: suggestion.suggested,
      }
    case 'waiting_too_long':
      return { text: 'Está tardando. Subir la tarifa suele acelerarlo', raiseTo: suggestion.suggested }
    case 'ok':
    default:
      return {
        text:
          nearbyCount > 0
            ? `${nearbyCount} ${nearbyCount === 1 ? 'repartidor' : 'repartidores'} cerca ya lo ${nearbyCount === 1 ? 'está viendo' : 'están viendo'}`
            : 'Avisamos a los repartidores cerca del punto de recojo',
        raiseTo: null,
      }
  }
}

/**
 * El bloque para subir o bajar la tarifa. `fee` es la publicada; el borrador
 * vuelve a ella cada vez que el servidor la cambia (también si la cambió otro
 * camino, como el botón de la sugerencia).
 */
export const FeeNegotiator = ({
  fee,
  suggested,
  busy,
  onConfirm,
  onDraftChange,
}: {
  fee: number
  suggested: number | null
  busy: boolean
  onConfirm: (fee: number) => void
  onDraftChange?: (fee:number) => void
}) => {
  const [draft, setDraft] = useState(fee)
  useEffect(() => setDraft(fee), [fee])

  const changeDraft = (value:number) => {setDraft(value);onDraftChange?.(value)}
  const changed = draft !== fee
  const atMin = draft <= MIN_FEE
  const delta = Math.round((draft - fee) * 100) / 100

  return (
    <View style={styles.negotiator}>
      <View style={styles.priceRow}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Bajar ${formatCurrency(FEE_FINE_STEP)}`}
          style={[styles.roundStep, (busy || atMin) && styles.disabled]}
          onPress={() => changeDraft(ajustar(draft, -FEE_FINE_STEP))}
          disabled={busy || atMin}
          hitSlop={6}
        >
          <Ionicons name="remove" size={22} color={atMin ? Colors.textDisabled : Colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.priceCenter} accessible accessibilityLabel={`Tu oferta: ${formatCurrency(draft)}`}>
          <Text style={styles.priceValue}>{formatCurrency(draft)}</Text>
          <Text style={styles.priceLabel}>
            {changed ? `Antes ${formatCurrency(fee)}` : atMin ? 'Tarifa mínima' : 'Tu oferta'}
          </Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Subir ${formatCurrency(FEE_FINE_STEP)}`}
          style={[styles.roundStep, busy && styles.disabled]}
          onPress={() => changeDraft(ajustar(draft, FEE_FINE_STEP))}
          disabled={busy}
          hitSlop={6}
        >
          <Ionicons name="add" size={22} color={Colors.primaryText} />
        </TouchableOpacity>
      </View>

      {suggested != null && suggested > fee ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Usar la tarifa sugerida, ${formatCurrency(suggested)}`}
            style={[styles.chip, styles.chipSuggested, draft === suggested && styles.chipOn]}
            onPress={() => changeDraft(suggested)}
            disabled={busy}
          >
            <Ionicons name="trending-up" size={14} color={draft === suggested ? Colors.white : Colors.primaryText} />
            {/* `paddingRight`: en iOS la negrita mide 1-2 px menos de lo que pinta y se comía el último cero. */}
            <Text style={[styles.chipText, styles.chipTextRoom, draft === suggested && styles.chipTextOn]}>
              Sugerido {formatCurrency(suggested)}
            </Text>
          </TouchableOpacity>
        ) : null}

      <View style={styles.chips}>
        {FEE_QUICK_STEPS.map((step) => {
          const on = delta === step
          return (
            <TouchableOpacity
              key={step}
              accessibilityRole="button"
              accessibilityLabel={`Subir ${formatCurrency(step)} sobre tu oferta`}
              accessibilityState={{ selected: on, disabled: busy }}
              style={[styles.chip, styles.chipQuick, on && styles.chipOn, busy && styles.disabled]}
              onPress={() => changeDraft(ajustar(fee, step))}
              disabled={busy}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
              +{formatCurrency(step, { compacto: true })}
            </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      {changed ? (
        <View style={styles.confirmRow}>
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.undo}
            onPress={() => changeDraft(fee)}
            disabled={busy}
          >
            <Text style={styles.undoText}>Deshacer</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.confirm, busy && styles.disabled]}
            onPress={() => onConfirm(draft)}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator size="small" color={Colors.white} />
            ) : (
              <Text style={styles.confirmText}>
                {draft > fee ? 'Subir' : 'Bajar'} a {formatCurrency(draft)}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={styles.negotiatorHint}>
          Sube para que te tomen antes, o baja si ya subiste de más.
        </Text>
      )}
    </View>
  )
}

export const SearchingSheet = ({
  fee,
  pickupAddress,
  deliveryAddress,
  elapsedSeconds,
  nearbyCount,
  suggestion,
  onRaiseFee,
  onCancel,
  busy = false,
  bids = [],
  onChooseBid,
  chooseError,
  onDismissChooseError,
  autoAceptar = false,
  onPedirOtro,
  onToggleAutoAceptar,
}: SearchingSheetProps) => {
  // El mensaje sale de datos reales —cuánta gente hay cerca y a qué precio se
  // toman los mandados en la zona—, no de un cronómetro. Mientras el servidor
  // no responda se dice lo único que se sabe con certeza.
  const advice = describeSuggestion(suggestion, nearbyCount, fee)
  const hasBids = bids.length > 0 && !!onChooseBid

  return (
    <View style={styles.content}>
      <View style={styles.headerRow}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.title}>
          {hasBids
            ? `${bids.length} ${bids.length === 1 ? 'oferta' : 'ofertas'}`
            : 'Buscando repartidor'}
        </Text>
        <Text style={styles.timer}>{formatElapsed(elapsedSeconds)}</Text>
      </View>

      {/* Con ofertas en pantalla, la sugerencia de tarifa sobra: compite con la
          información de verdad, que son los precios concretos de abajo. */}
      {hasBids ? (
        <>
          <View style={styles.arriba}>
            <Ionicons name="arrow-up-circle" size={18} color={Colors.primary} />
            <Text style={styles.arribaTexto}>
              Tus ofertas están arriba. Acepta la que prefieras o rechaza las que no.
            </Text>
          </View>

          {chooseError ? (
            <TouchableOpacity accessibilityRole="button" style={styles.errorCard} onPress={onDismissChooseError}>
              <Ionicons name="alert-circle" size={18} color={Colors.error} />
              <Text style={styles.errorText}>{chooseError}</Text>
            </TouchableOpacity>
          ) : null}

        </>
      ) : (
        <>
          <Text style={styles.hint}>{advice.text}</Text>
        </>
      )}

      {onToggleAutoAceptar ? (
        <View style={[styles.autoFila, autoAceptar && styles.autoFilaOn]}>
          <View style={styles.autoIcono}>
            <Ionicons name="flash" size={16} color={autoAceptar ? Colors.primary : Colors.textSecondary} />
          </View>
          <View style={styles.autoTexto}>
            <Text style={styles.autoTitulo}>Aceptar automáticamente</Text>
            <Text style={styles.autoSub}>
              El primer repartidor que acepte {formatCurrency(fee)} queda asignado, sin que tengas que elegir.
            </Text>
          </View>
          <Switch
            value={autoAceptar}
            onValueChange={onToggleAutoAceptar}
            trackColor={{ false: Colors.border, true: Colors.primary }}
            thumbColor={Colors.white}
            ios_backgroundColor={Colors.border}
            accessibilityLabel={`Aceptar automáticamente al primer repartidor que acepte ${formatCurrency(fee)}`}
          />
        </View>
      ) : null}

      <RutaPuntos
        recojo={{ etiqueta: 'RECOJO', direccion: pickupAddress }}
        entrega={{ etiqueta: 'ENTREGA', direccion: deliveryAddress }}
      />

      {/* Cambiar la tarifa solo sirve MIENTRAS nadie ha ofertado. En cuanto
          hay ofertas en pantalla, el precio ya no es el publicado sino el de
          cada repartidor: tocar el propio no cambia ninguna de las que están
          abajo ni acelera nada, y encima confunde sobre cuál es el precio que
          se va a pagar. Con ofertas se muestra el monto, sin los botones. */}
      {hasBids ? (
        <View style={styles.publicado}>
          <Ionicons name="pricetag-outline" size={15} color={Colors.textSecondary} />
          <Text style={styles.publicadoTexto}>
            Tu precio publicado: <Text style={styles.publicadoMonto}>{formatCurrency(fee)}</Text>
          </Text>
        </View>
      ) : (
        <FeeNegotiator fee={fee} suggested={advice.raiseTo} busy={busy} onConfirm={onRaiseFee} />
      )}

      {onPedirOtro && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityHint="Este mandado sigue buscando repartidor mientras armas otro"
          style={styles.otroButton}
          onPress={onPedirOtro}
          disabled={busy}
        >
          <Ionicons name="add-circle-outline" size={18} color={Colors.primaryText} />
          <Text style={styles.otroText}>Pedir otro mandado</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity accessibilityRole="button" style={styles.cancelButton} onPress={onCancel} disabled={busy}>
        {busy ? (
          <ActivityIndicator size="small" color={Colors.error} />
        ) : (
          <Ionicons name="close-circle-outline" size={18} color={Colors.error} />
        )}
        <Text style={styles.cancelText}>Cancelar mandado</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...typography.title,
    flex: 1,
  },
  timer: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
    color: Colors.textSecondary,
  },
  hint: {
    ...typography.caption,
  },
  arriba: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
  },
  arribaTexto: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
  tripCard: {
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tripAddress: {
    ...typography.body,
    flex: 1,
  },
  // ── Aceptar automáticamente ──
  autoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  autoFilaOn: {
    backgroundColor: Colors.chipBg,
    borderColor: Colors.primaryBorder,
  },
  autoIcono: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoTexto: { flex: 1, gap: 1 },
  autoTitulo: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  autoSub: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  publicado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.background,
  },
  publicadoTexto: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  publicadoMonto: {
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  // ── Negociar la tarifa ──
  negotiator: {
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 14,
    gap: 12,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roundStep: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  priceCenter: {
    flex: 1,
    alignItems: 'center',
  },
  priceValue: {
    ...typography.metric,
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  priceLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  chips: {
    flexDirection: 'row',
    gap: 8,
  },
  // Los cuatro atajos en una fila, del mismo ancho.
  chipQuick: {
    flex: 1,
    paddingHorizontal: 4,
    justifyContent: 'center',
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipSuggested: {
    alignSelf: 'center',
    paddingHorizontal: 18,
    borderColor: Colors.primaryBorder,
    backgroundColor: Colors.chipBg,
  },
  // Elegido: naranja oscuro con letra blanca (5.4:1). El naranja de marca con
  // letra blanca chica no llega al contraste mínimo (ciclo 88).
  chipOn: {
    backgroundColor: Colors.primaryText,
    borderColor: Colors.primaryText,
  },
  chipText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  chipTextRoom: {
    paddingRight: 2,
  },
  chipTextOn: {
    color: Colors.white,
  },
  disabled: {
    opacity: 0.4,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  undo: {
    minHeight: 48,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  undoText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  confirm: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  negotiatorHint: {
    ...typography.small,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  otroButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: Colors.primary + '14',
  },
  otroText: {
    ...typography.bodyBold,
    color: Colors.primaryText,
  },
  cancelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  cancelText: {
    ...typography.bodyBold,
    color: Colors.errorText,
  },
  // ── Ofertas (ciclo 27) ──
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.error + '18',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    ...typography.small,
    color: Colors.textPrimary,
    flex: 1,
  },
})
