import React, { useState } from 'react'
import { DIAS_DE_CHAT, DIAS_DE_RASTRO_GPS, TERMS_VERSION } from '../config/legal'
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Linking,
  SafeAreaView,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, clayShadow, radius, spacing } from '../theme/claymorphism'
import { API_BASE_URL } from '../config/api'

interface TermsModalProps {
  visible: boolean
  onClose: () => void
  initialTab?: 'terms' | 'privacy'
  onAccept?: () => void
}

export const TermsModal: React.FC<TermsModalProps> = ({
  visible,
  onClose,
  initialTab = 'terms',
  onAccept,
}) => {
  const [activeTab, setActiveTab] = useState<'terms' | 'privacy'>(initialTab)

  const handleAccept = () => {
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
      <SafeAreaView style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Marco Legal y Privacidad</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton} accessibilityLabel="Cerrar">
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Selector de Pestaña */}
          <View style={styles.tabBar}>
            <TouchableOpacity
              style={[styles.tab, activeTab === 'terms' && styles.activeTab]}
              onPress={() => setActiveTab('terms')}
            >
              <Text style={[styles.tabText, activeTab === 'terms' && styles.activeTabText]}>
                Términos y Condiciones
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, activeTab === 'privacy' && styles.activeTab]}
              onPress={() => setActiveTab('privacy')}
            >
              <Text style={[styles.tabText, activeTab === 'privacy' && styles.activeTabText]}>
                Política de Privacidad
              </Text>
            </TouchableOpacity>
          </View>

          {/* Contenido */}
          <ScrollView style={styles.content} showsVerticalScrollIndicator>
            {activeTab === 'terms' ? (
              <View style={styles.section}>
                <Text style={styles.docTitle}>Términos y Condiciones del Servicio</Text>
                <Text style={styles.updatedText}>Última actualización: {TERMS_VERSION}</Text>

                <Text style={styles.paragraphTitle}>1. Naturaleza del Servicio</Text>
                <Text style={styles.paragraph}>
                  Mandaditos SAC opera una plataforma tecnológica que conecta a usuarios clientes con repartidores independientes para el encargo, transporte y entrega de artículos o compras previamente pagadas o indicadas por el usuario.
                </Text>

                <Text style={styles.paragraphTitle}>2. Registro y Veracidad de Datos</Text>
                <Text style={styles.paragraph}>
                  Al registrarte, declaras que eres mayor de edad, que la información proporcionada (nombres, teléfono peruano y correo electrónico) es verídica y que mantendrás la confidencialidad de tus credenciales.
                </Text>

                <Text style={styles.paragraphTitle}>3. Tarifa de Reparto y Pagos</Text>
                <Text style={styles.paragraph}>
                  El cliente acepta la tarifa del servicio propuesta o calculada antes de confirmar el pedido. En los pedidos de comercio (Courier), los pagos de productos se procesan mediante la pasarela integrada (Culqi, Yape, Plin o tarjeta), mientras que la tarifa de entrega se paga en la puerta o según el método acordado.
                </Text>

                <Text style={styles.paragraphTitle}>4. Conducta del Usuario y Cancelaciones</Text>
                <Text style={styles.paragraph}>
                  El usuario se compromete a hacer un uso respetuoso de la plataforma. Cancelaciones reiteradas o infundadas pueden estar sujetas a períodos de enfriamiento o restricciones temporales en la creación de nuevos pedidos.
                </Text>

                <Text style={styles.paragraphTitle}>5. Cancelación con el encargo ya recogido</Text>
                <Text style={styles.paragraph}>
                  Puedes cancelar tu mandado sin costo mientras el repartidor no haya recogido el encargo.
                </Text>
                <Text style={styles.paragraph}>
                  Si cancelas <Text style={styles.enfasis}>después de que el repartidor ya lo recogió</Text>, aceptas que: (a) la tarifa de reparto se considera devengada en su totalidad, porque el servicio ya se prestó; y (b) renuncias voluntariamente al encargo, que queda a libre disposición del repartidor, sin derecho a reclamar su devolución ni compensación por él.
                </Text>
                <Text style={styles.paragraph}>
                  La aplicación te advierte de esto en pantalla antes de confirmar la cancelación. Por eso no debes enviar mediante el servicio documentos personales, objetos de valor irremplazable ni bienes cuya pérdida no puedas asumir.
                </Text>

                <Text style={styles.paragraphTitle}>6. Responsabilidad sobre los Envíos</Text>
                <Text style={styles.paragraph}>
                  El repartidor traslada encargos según las instrucciones indicadas por el cliente. Queda prohibido el transporte de sustancias ilícitas, armas o artículos restringidos por ley.
                </Text>

                <Text style={styles.paragraphTitle}>7. Eliminación de Cuenta</Text>
                <Text style={styles.paragraph}>
                  Puedes solicitar la eliminación de tu cuenta en cualquier momento desde tu perfil en la aplicación o mediante el formulario web público de Mandaditos SAC.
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

                <TouchableOpacity style={styles.webLinkButton} onPress={handleOpenWebPrivacy}>
                  <Ionicons name="globe-outline" size={18} color={Colors.primary} />
                  <Text style={styles.webLinkText}>Ver Política de Privacidad Completa en la Web</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.acceptButton} onPress={handleAccept}>
              <Text style={styles.acceptButtonText}>Entendido y Aceptar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '85%',
    paddingBottom: spacing.md,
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
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.xs + 2,
    alignItems: 'center',
    borderRadius: radius.sm,
  },
  activeTab: {
    backgroundColor: Colors.primary,
  },
  tabText: {
    ...typography.small,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  activeTabText: {
    color: '#FFFFFF',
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
  enfasis: {
    fontWeight: '700',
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
    color: Colors.primary,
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
    color: '#FFFFFF',
  },
})
