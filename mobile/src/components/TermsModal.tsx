import React, { useEffect, useRef, useState } from 'react'
import {
  DIAS_DE_CHAT,
  DIAS_DE_RASTRO_GPS,
  DOMICILIO_FISCAL,
  LIBRO_URL,
  SOPORTE_EMAIL,
  TERMS_VERSION,
  identificacionLegal,
} from '../config/legal'
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Linking,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, clayShadow, radius, spacing } from '../theme/claymorphism'
import { API_BASE_URL } from '../config/api'

type Pestana = 'terms' | 'privacy' | 'rol'

interface TermsModalProps {
  visible: boolean
  onClose: () => void
  initialTab?: Pestana
  onAccept?: () => void | Promise<void>
  /** Solo con `obligatorio`: la única salida sin aceptar. */
  onRechazar?: () => void
  /**
   * Ciclo 72. Con `DRIVER` o `MERCHANT` aparece una tercera pestaña con las
   * obligaciones propias de ese rol. Sin rol —el registro, que solo crea
   * clientes— no se dibuja.
   */
  rol?: 'CLIENT' | 'DRIVER' | 'MERCHANT' | 'PLATFORM_ADMIN'
  /**
   * Bloquea el cierre: solo se sale aceptando. Se usa en la compuerta que ve
   * quien todavía no aceptó esta versión.
   */
  obligatorio?: boolean
  /**
   * Ciclo 77. Abre los términos directamente en la cláusula 5 (cancelación con
   * el encargo recogido). Lo usan el modal de cancelar y el resumen del mandado.
   */
  irACancelacion?: boolean
}


/**
 * Addenda del repartidor (ciclo 72).
 *
 * Escrita contra lo que el código hace, no contra lo que sería cómodo decir:
 * la custodia de `deliveries.custody_state`, el traspaso que solo cuenta con el
 * código de seis dígitos confirmado, los enfriamientos de
 * `DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES` y el tope de `MAX_ORDER_RELEASES`.
 * El documento que firmó el piloto es anterior a todo eso.
 */
const AddendaRepartidor = () => (
  <>
    <Text style={styles.docTitle}>Condiciones para Repartidores</Text>
    <Text style={styles.updatedText}>Complementa los Términos y Condiciones · {TERMS_VERSION}</Text>

    <Text style={styles.paragraphTitle}>1. Documentos y habilitación</Text>
    <Text style={styles.paragraph}>
      Para repartir debes mantener vigentes tu DNI, licencia de conducir y SOAT, y estar inscrito en
      el registro de repartidores que exige el D.S. 006-2025-MTC. Si alguno vence o falta, tu cuenta
      pasa a revisión y no podrás ponerte En Línea hasta regularizarlo.
    </Text>

    <Text style={styles.paragraphTitle}>2. Turnos</Text>
    <Text style={styles.paragraph}>
      Recibir encargos requiere un turno vigente. Sin turno activo no aparecerás disponible para
      los clientes.
    </Text>

    <Text style={styles.paragraphTitle}>3. Custodia del encargo</Text>
    <Text style={styles.paragraph}>
      Desde que recoges el encargo hasta que lo entregas o lo traspasas, el encargo está bajo tu
      responsabilidad. <Text style={styles.enfasis}>Un percance no te libera de ella</Text>: te
      obliga a reportarlo en la aplicación y a conservar el encargo hasta que se coordine su
      traspaso o devolución.
    </Text>

    <Text style={styles.paragraphTitle}>4. Traspaso a otro repartidor</Text>
    <Text style={styles.paragraph}>
      El traspaso solo se entiende realizado cuando el otro repartidor confirma en la aplicación el
      código de seis dígitos. Hasta ese momento el encargo sigue siendo tu responsabilidad, aunque
      ya lo hayas entregado en mano.
    </Text>

    <Text style={styles.paragraphTitle}>5. Soltar un encargo</Text>
    <Text style={styles.paragraph}>
      Puedes soltar un encargo indicando el motivo. Hacerlo de forma reiterada activa períodos de
      espera crecientes antes de poder tomar otro, y un mismo pedido no puede soltarse más de tres
      veces: a partir de ahí se cancela y queda registrado.
    </Text>

    <Text style={styles.paragraphTitle}>6. Tu cobro</Text>
    <Text style={styles.paragraph}>
      Hoy recibes el 100 % de la tarifa acordada con el cliente; la plataforma no retiene comisión
      sobre el reparto. Si eso cambiara, se te avisará antes de que entre en vigor.
    </Text>

    <Text style={styles.paragraphTitle}>7. Si el cliente cancela con el encargo recogido</Text>
    <Text style={styles.paragraph}>
      La tarifa se considera devengada a tu favor y el encargo queda a tu libre disposición. Es la
      contrapartida de la cláusula que el cliente acepta al registrarse.
    </Text>

    <Text style={styles.paragraphTitle}>8. Ubicación mientras estás En Línea</Text>
    <Text style={styles.paragraph}>
      Mientras estés En Línea compartes tu ubicación, incluso con la aplicación cerrada, para que
      el cliente pueda seguir su entrega. Se detiene al ponerte fuera de línea, y el historial se
      borra automáticamente a los {DIAS_DE_RASTRO_GPS} días.
    </Text>

    <Text style={styles.paragraphTitle}>9. Qué no se transporta</Text>
    <Text style={styles.paragraph}>
      Queda prohibido transportar sustancias ilícitas, armas o artículos restringidos por ley,
      aunque el cliente lo solicite. Rechazar un encargo por este motivo no te perjudica.
    </Text>
  </>
)

/**
 * Addenda del comercio (ciclo 72).
 *
 * Desde el ciclo 81 la comida se cobra con Mercado Pago Split 1:1: el pago se
 * crea con la cuenta del comercio y el dinero entra directo a ella. La
 * plataforma no lo recibe ni lo reparte, y el texto tiene que decir eso.
 */
const AddendaComercio = () => (
  <>
    <Text style={styles.docTitle}>Condiciones para Comercios</Text>
    <Text style={styles.updatedText}>Complementa los Términos y Condiciones · {TERMS_VERSION}</Text>

    <Text style={styles.paragraphTitle}>1. Tu carta y tus precios</Text>
    <Text style={styles.paragraph}>
      Eres responsable de que la carta, los precios, la disponibilidad y los horarios publicados
      estén al día. El cliente paga lo que tu carta muestra en el momento del pedido.
    </Text>

    <Text style={styles.paragraphTitle}>2. Pedidos pagados</Text>
    <Text style={styles.paragraph}>
      Un pedido que el cliente ya pagó <Text style={styles.enfasis}>no se rechaza</Text>. Si no
      puedes prepararlo, se resuelve como incidencia y con reembolso, no ignorándolo.
    </Text>

    <Text style={styles.paragraphTitle}>3. Marcar LISTO</Text>
    <Text style={styles.paragraph}>
      Debes marcar el pedido como listo cuando de verdad lo esté: ese es el momento en que se
      publica a los repartidores. Si tu rubro no requiere preparación, el pedido sale a la flota
      apenas se confirma.
    </Text>

    <Text style={styles.paragraphTitle}>4. Comisión y liquidación</Text>
    <Text style={styles.paragraph}>
      Para recibir pedidos eliges una de dos formas de cobro desde el panel. Con Mercado Pago,
      conectas tu propia cuenta y el pago se acredita directamente en ella; su comisión se
      descuenta según tu contrato con ellos. Con tu QR de Yape, el cliente te paga directo a tu
      Yape y sube la captura del pago, y tú confirmas en el panel que el dinero te llegó: esa
      verificación es tu responsabilidad, debes hacerla mirando tu app de Yape y no la captura, y
      si no confirmas en 20 minutos el pedido se cancela. En los dos casos la plataforma no recibe
      ni retiene el dinero de la venta, y si un pedido pagado se cancela, la devolución sale de tu
      cuenta (con Yape, la haces tú y subes el comprobante). La comisión de la plataforma, cuando
      corresponda, se factura aparte según lo acordado. Eres tú quien emite el comprobante de pago
      de la venta al cliente.
    </Text>

    <Text style={styles.paragraphTitle}>5. Productos de venta restringida</Text>
    <Text style={styles.paragraph}>
      En rubros regulados —bebidas alcohólicas, farmacia— eres responsable de cumplir las
      exigencias que la ley impone a la venta, incluida la verificación de edad cuando corresponda.
    </Text>

    <Text style={styles.paragraphTitle}>6. Documentos del comercio</Text>
    <Text style={styles.paragraph}>
      Debes mantener vigentes los documentos que se te soliciten para operar. Su falta o
      vencimiento puede suspender tu visibilidad en la aplicación.
    </Text>
  </>
)

const TITULO_ROL: Record<string, string> = {
  DRIVER: 'Repartidores',
  MERCHANT: 'Comercios',
}

export const TermsModal: React.FC<TermsModalProps> = ({
  visible,
  onClose,
  initialTab = 'terms',
  onAccept,
  rol,
  obligatorio = false,
  onRechazar,
  irACancelacion = false,
}) => {
  const conAddenda = rol === 'DRIVER' || rol === 'MERCHANT'
  // El `SafeAreaView` de react-native solo existe en iOS: en Android no hacía
  // nada y "Aceptar y continuar" —el botón de una compuerta obligatoria— quedaba
  // bajo la barra de tres botones. En iOS, además, dejaba una franja oscura
  // debajo de la hoja en vez de que la hoja llegara al borde.
  const insets = useSafeAreaInsets()
  const [activeTab, setActiveTab] = useState<Pestana>(initialTab)

  // Ciclo 77: la cláusula 5 se puede abrir directo desde donde se decide.
  const scrollRef = useRef<ScrollView>(null)
  const [yCancelacion, setYCancelacion] = useState<number | null>(null)
  useEffect(() => {
    if (!visible || !irACancelacion) return
    setActiveTab('terms')
    if (yCancelacion != null) scrollRef.current?.scrollTo({ y: Math.max(0, yCancelacion - 12), animated: true })
  }, [visible, irACancelacion, yCancelacion])

  const handleAccept = () => {
    // Obligatorio: NO se cierra acá. Quien lo abrió decide cuándo desaparece —
    // y lo hace cuando el servidor confirmó la aceptación. Cerrar antes
    // dejaría entrar a alguien cuya aceptación no llegó a registrarse.
    if (obligatorio) {
      void onAccept?.()
      return
    }
    if (onAccept) onAccept()
    onClose()
  }

  const handleOpenWebPrivacy = () => {
    Linking.openURL(`${API_BASE_URL}/privacidad`).catch(() => {
      // Fallback
    })
  }

  return (
    <Modal visible={visible} animationType="slide" transparent presentationStyle="overFullScreen">
      <View style={styles.overlay}>
        <View style={[styles.container, { paddingBottom: insets.bottom + spacing.md }]}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Marco Legal y Privacidad</Text>
            {/* Sin salida cuando es obligatorio: la única forma de seguir es
                aceptar, y la de no aceptar es cerrar sesión. */}
            {obligatorio ? null : (
              <TouchableOpacity accessibilityRole="button" onPress={onClose} style={styles.closeButton} accessibilityLabel="Cerrar">
                <Ionicons name="close" size={24} color={Colors.textPrimary} />
              </TouchableOpacity>
            )}
          </View>

          {/* Selector de Pestaña */}
          <View style={styles.tabBar}>
            <TouchableOpacity accessibilityRole="button"
              style={[styles.tab, activeTab === 'terms' && styles.activeTab]}
              onPress={() => setActiveTab('terms')}
            >
              <Text
                style={[
                  styles.tabText,
                  conAddenda && styles.tabTextCompact,
                  activeTab === 'terms' && styles.activeTabText,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {conAddenda ? 'Términos' : 'Términos y Condiciones'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={[styles.tab, activeTab === 'privacy' && styles.activeTab]}
              onPress={() => setActiveTab('privacy')}
            >
              <Text
                style={[
                  styles.tabText,
                  conAddenda && styles.tabTextCompact,
                  activeTab === 'privacy' && styles.activeTabText,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {conAddenda ? 'Privacidad' : 'Política de Privacidad'}
              </Text>
            </TouchableOpacity>
            {conAddenda && (
              <TouchableOpacity accessibilityRole="button"
                style={[styles.tab, activeTab === 'rol' && styles.activeTab]}
                onPress={() => setActiveTab('rol')}
              >
                <Text
                  style={[
                    styles.tabText,
                    styles.tabTextCompact,
                    activeTab === 'rol' && styles.activeTabText,
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {TITULO_ROL[rol as string]}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Contenido */}
          <ScrollView ref={scrollRef} style={styles.content} showsVerticalScrollIndicator>
            {activeTab === 'rol' ? (
              <View style={styles.section}>
                {rol === 'DRIVER' ? <AddendaRepartidor /> : <AddendaComercio />}
              </View>
            ) : activeTab === 'terms' ? (
              <View style={styles.section}>
                <Text style={styles.docTitle}>Términos y Condiciones del Servicio</Text>
                <Text style={styles.updatedText}>Última actualización: {TERMS_VERSION}</Text>
                {/*
                  Ciclo 77. Fuente única: Mandaditos-landingPage/src/pages/Terminos.tsx.
                  Si cambia una palabra acá, cambia allá y sube TERMS_VERSION en los tres lados.
                */}

                <Text style={styles.paragraphTitle}>1. Naturaleza del Servicio</Text>
                <Text style={styles.paragraph}>
                  {identificacionLegal()}{DOMICILIO_FISCAL ? `, con domicilio en ${DOMICILIO_FISCAL},` : ''} opera una plataforma tecnológica que conecta a usuarios clientes con repartidores independientes para el encargo, transporte y entrega de artículos o compras previamente pagadas o indicadas por el usuario.
                </Text>

                <Text style={styles.paragraphTitle}>2. Registro y Veracidad de Datos</Text>
                <Text style={styles.paragraph}>
                  Al registrarte, declaras que eres mayor de edad, que la información proporcionada (nombres, teléfono peruano y correo electrónico) es verídica y que mantendrás la confidencialidad de tus credenciales.
                </Text>

                <Text style={styles.paragraphTitle}>3. Tarifa de Reparto y Pagos</Text>
                <Text style={styles.paragraph}>
                  La tarifa del reparto se negocia. Tú ofreces un monto, nunca menor a S/ 3.00; los repartidores cercanos pueden contraofertar, y el pedido se confirma con la oferta que eliges. La app te sugiere un precio según la distancia y la hora, pero no estás obligado a usarlo.
                </Text>
                <Text style={styles.paragraph}>
                  La tarifa se paga al repartidor al entregar, en efectivo, Yape o Plin. En los pedidos de comercio (Courier), los productos se pagan en la app con tarjeta o Yape a través de Mercado Pago, o con Yape/Plin directo al QR del comercio subiendo la captura de tu pago; en los dos casos el dinero va directo al comercio, que es quien te vende. Con el QR, el comercio confirma tu pago antes de preparar el pedido y, si no lo confirma en 20 minutos, el pedido se cancela.
                </Text>

                <Text style={styles.paragraphTitle}>4. Conducta del Usuario y Cancelaciones</Text>
                <Text style={styles.paragraph}>
                  El usuario se compromete a hacer un uso respetuoso de la plataforma. Cancelaciones reiteradas o infundadas pueden estar sujetas a períodos de enfriamiento o restricciones temporales en la creación de nuevos pedidos.
                </Text>

                {/* Ciclo 77: resaltada, y con ancla para abrirla desde el modal de cancelar. */}
                <View style={styles.destacada} onLayout={(e) => setYCancelacion(e.nativeEvent.layout.y)}>
                  <Text style={styles.destacadaEtiqueta}>LÉELA ANTES DE PEDIR</Text>
                  <Text style={styles.paragraphTitle}>5. Cancelación con el encargo ya recogido</Text>
                  <Text style={styles.paragraph}>
                    Puedes cancelar tu mandado sin costo mientras el repartidor no haya recogido el encargo.
                  </Text>
                  <Text style={styles.paragraph}>
                    Si cancelas <Text style={styles.enfasis}>después de que el repartidor ya lo recogió</Text>, aceptas que: (a) la tarifa de reparto se considera devengada en su totalidad, porque el servicio ya se prestó; y (b) renuncias voluntariamente al encargo, que queda a libre disposición del repartidor, sin derecho a reclamar su devolución ni compensación por él.
                  </Text>
                  <Text style={styles.paragraph}>
                    La aplicación te advierte de esto en pantalla antes de confirmar la cancelación, y solo cancela si lo confirmas. Por eso no debes enviar mediante el servicio documentos personales, objetos de valor irremplazable ni bienes cuya pérdida no puedas asumir.
                  </Text>
                </View>

                <Text style={styles.paragraphTitle}>6. Responsabilidad sobre los Envíos</Text>
                <Text style={styles.paragraph}>
                  El repartidor traslada encargos según las instrucciones indicadas por el cliente. Desde que recoge el encargo hasta que lo entrega, el encargo queda bajo su custodia. Si se pierde o se daña en ese tramo, puedes presentar un reclamo y lo atendemos según la cláusula 9.
                </Text>
                <Text style={styles.paragraph}>
                  Queda prohibido el transporte de sustancias ilícitas, armas o artículos restringidos por ley.
                </Text>

                <Text style={styles.paragraphTitle}>7. Compras en Comercios y Reembolsos</Text>
                <Text style={styles.paragraph}>
                  Si el comercio no puede atender tu pedido por falta de stock o un cierre imprevisto, o si el pedido no llega, llega incompleto o en mal estado, te devolvemos lo que pagaste por los productos afectados. Si te arrepientes después de pagar, no hay reembolso de los productos.
                </Text>
                <Text style={styles.paragraph}>
                  Las bebidas alcohólicas solo se venden a mayores de edad. El comercio o el repartidor pueden pedirte tu documento de identidad al entregar.
                </Text>

                <Text style={styles.paragraphTitle}>8. Eliminación de Cuenta</Text>
                <Text style={styles.paragraph}>
                  Puedes solicitar la eliminación de tu cuenta en cualquier momento desde tu perfil en la aplicación o mediante el formulario web público del servicio.
                </Text>

                <Text style={styles.paragraphTitle}>9. Reclamos y Quejas</Text>
                <Text style={styles.paragraph}>
                  Puedes presentar un reclamo o una queja en nuestro{' '}
                  {LIBRO_URL ? (
                    <Text style={styles.enlace} onPress={() => Linking.openURL(LIBRO_URL).catch(() => {})}>
                      Libro de Reclamaciones virtual
                    </Text>
                  ) : (
                    'Libro de Reclamaciones virtual'
                  )}
                  , disponible las 24 horas y sin necesidad de cuenta. Al registrarlo recibes un código, y te respondemos al correo que indiques dentro del plazo legal. También puedes escribirnos a {SOPORTE_EMAIL}.
                </Text>

                <Text style={styles.paragraphTitle}>10. Datos Personales</Text>
                <Text style={styles.paragraph}>
                  Tratamos tus datos según nuestra Política de Privacidad, donde se detalla qué datos guardamos, para qué, por cuánto tiempo y cómo ejercer tus derechos de acceso, rectificación, cancelación y oposición.
                </Text>

                <Text style={styles.paragraphTitle}>11. Cambios en estos Términos</Text>
                <Text style={styles.paragraph}>
                  Si cambiamos estos términos, la aplicación te pide aceptarlos de nuevo antes de seguir usándola. La fecha de la versión vigente figura al inicio del documento.
                </Text>

                <Text style={styles.paragraphTitle}>12. Ley Aplicable</Text>
                <Text style={styles.paragraph}>
                  Estos términos se rigen por las leyes del Perú. Nada de lo que dicen limita los derechos que te reconoce el Código de Protección y Defensa del Consumidor, ni tu derecho a acudir al INDECOPI.
                </Text>
              </View>
            ) : (
              <View style={styles.section}>
                <Text style={styles.docTitle}>Política de Tratamiento de Datos Personales</Text>
                <Text style={styles.updatedText}>Conforme a la Ley 29733 (Perú)</Text>

                <Text style={styles.paragraphTitle}>1. Recopilación de Datos</Text>
                <Text style={styles.paragraph}>
                  Mandaditos recopila tus datos personales (nombre, teléfono, correo, foto de perfil si la agregas) y datos de ubicación en tiempo real durante el uso del servicio para coordinar las entregas y mostrar el seguimiento.
                </Text>

                <Text style={styles.paragraphTitle}>2. Uso de la Ubicación</Text>
                <Text style={styles.paragraph}>
                  La ubicación en primer y segundo plano se utiliza exclusivamente para emparejar repartidores cercanos y permitir al cliente seguir la ruta de su encargo en tiempo real.
                </Text>

                <Text style={styles.paragraphTitle}>3. Retención y Caducidad</Text>
                <Text style={styles.paragraph}>
                  El historial de ubicación de los repartidores caduca y se borra automáticamente a los {DIAS_DE_RASTRO_GPS} días. Los mensajes del chat están cifrados de extremo a extremo (E2EE) y se purgan {DIAS_DE_CHAT} días después de cerrado el pedido.
                </Text>

                <Text style={styles.paragraphTitle}>4. Derechos ARCO y Contacto</Text>
                <Text style={styles.paragraph}>
                  Puedes ejercer tus derechos de Acceso, Rectificación, Cancelación y Oposición solicitando el borrado de tu cuenta o contactando a nuestro canal de soporte legal.
                </Text>

                <TouchableOpacity accessibilityRole="button" style={styles.webLinkButton} onPress={handleOpenWebPrivacy}>
                  <Ionicons name="globe-outline" size={18} color={Colors.primary} />
                  <Text style={styles.webLinkText}>Ver Política de Privacidad Completa en la Web</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            <TouchableOpacity accessibilityRole="button" style={styles.acceptButton} onPress={handleAccept}>
              <Text style={styles.acceptButtonText}>
                {obligatorio ? 'Aceptar y continuar' : 'Entendido y Aceptar'}
              </Text>
            </TouchableOpacity>
            {obligatorio && onRechazar ? (
              <TouchableOpacity accessibilityRole="button" style={styles.rechazarButton} onPress={onRechazar}>
                <Text style={styles.rechazarText}>No acepto — cerrar sesión</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: Colors.overlay,
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '85%',
    ...clayShadow,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  headerTitle: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  closeButton: {
    padding: spacing.xs,
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    minHeight: 36,
  },
  activeTab: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    ...typography.small,
    color: Colors.textSecondary,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    textAlign: 'center',
  },
  tabTextCompact: {
    fontSize: 11,
    lineHeight: 14,
  },
  activeTabText: {
    color: Colors.white,
  },
  content: {
    paddingHorizontal: spacing.lg,
    maxHeight: 380,
  },
  section: {
    paddingBottom: spacing.md,
  },
  docTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    fontSize: 18,
    marginBottom: 2,
  },
  updatedText: {
    ...typography.small,
    color: Colors.textDisabled,
    marginBottom: spacing.md,
  },
  paragraphTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  /** Lo que el usuario está renunciando, que no puede pasar desapercibido. */
  rechazarButton: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  rechazarText: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  enfasis: {
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  enlace: {
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  /** Ciclo 77: la cláusula 5 no puede pasar desapercibida. */
  destacada: {
    borderWidth: 2,
    borderColor: Colors.primary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginVertical: spacing.sm,
    backgroundColor: Colors.surface,
  },
  destacadaEtiqueta: {
    ...typography.caption,
    color: Colors.primaryDark,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontWeight: '800',
    letterSpacing: 1,
  },
  paragraph: {
    ...typography.caption,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginBottom: spacing.sm,
  },
  webLinkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
  },
  webLinkText: {
    ...typography.small,
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  acceptButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  acceptButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
