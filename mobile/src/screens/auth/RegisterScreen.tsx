import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import {
  AuthScreen,
  AuthField,
  AuthButton,
  AuthLink,
  FormMessage,
  MIN_PASSWORD,
} from './authUi'
import { isValidEmail, isValidPeruPhone } from '../../utils'
import { useAuthStore } from '../../store/authStore'
import { TermsModal } from '../../components/TermsModal'
import { ContinuarConGoogle } from './ContinuarConGoogle'
import { TERMS_VERSION } from '../../config/legal'
import { Colors } from '../../theme/colors'
import { typography, spacing } from '../../theme/claymorphism'
import type { AuthStackParamList } from '../../types/navigation'

function mapRegisterError(err: any): string {
  const status = err?.status
  const msg = err?.message || ''
  if (status === 409 || msg.includes('409') || msg.toLowerCase().includes('already registered')) {
    return 'Este email ya está registrado. Intenta con otro.'
  }
  if (status === 400 || msg.includes('400')) {
    return 'Datos inválidos. Verifica la información ingresada.'
  }
  if (status === 0 || msg.includes('Network error') || msg.includes('queued')) {
    return 'Sin conexión a internet. Verifica tu red e intenta de nuevo.'
  }
  if (msg.includes('timeout') || msg.includes('Timeout')) {
    return 'La conexión tardó demasiado. Intenta de nuevo.'
  }
  if (status === 500 || msg.includes('500')) {
    return 'Error del servidor. Intenta más tarde.'
  }
  return msg || 'Error al crear la cuenta. Intenta de nuevo.'
}

export const RegisterScreen = () => {
  const { navigate } = useNavigation<NativeStackNavigationProp<AuthStackParamList>>()
  const register = useAuthStore((s) => s.register)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [showTermsModal, setShowTermsModal] = useState(false)
  const [modalInitialTab, setModalInitialTab] = useState<'terms' | 'privacy'>('terms')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const openTerms = (tab: 'terms' | 'privacy') => {
    setModalInitialTab(tab)
    setShowTermsModal(true)
  }

  const handleRegister = async () => {
    setError('')
    if (!firstName.trim() || !lastName.trim()) {
      setError('Ingresa tus nombres y apellidos.')
      return
    }
    if (!isValidEmail(email.trim())) {
      setError('Ingresa un email válido.')
      return
    }
    if (!isValidPeruPhone(phone.trim())) {
      setError('Ingresa un teléfono peruano válido (9XXXXXXXX).')
      return
    }
    if (password.length < MIN_PASSWORD) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`)
      return
    }
    if (!acceptedTerms) {
      setError('Debes aceptar los Términos y Condiciones para crear tu cuenta.')
      return
    }
    setIsSubmitting(true)
    try {
      const res = await register({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        // El alta de repartidores se hace de forma interna: desde acá solo
        // se crean cuentas de cliente.
        role: 'CLIENT',
        // Ciclo 71: la casilla deja de vivir solo en la pantalla. Se manda lo
        // que esta versión de la app le mostró, y el servidor lo guarda con la
        // fecha — sin eso, "aceptó" no se puede probar ante un reclamo.
        termsVersion: TERMS_VERSION,
      })
      // Ciclo 76: el registro ya no abre sesión. Llega un código al correo, y
      // la sesión se abre al confirmarlo.
      navigate('VerifyEmail', { email: res.email, retryAfter: res.retryAfter })
    } catch (err: any) {
      setError(mapRegisterError(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthScreen
      title="Crear cuenta"
      subtitle="Regístrate para empezar a pedir tus mandados"
      footer={<AuthLink back label="Volver al inicio de sesión" onPress={() => navigate('Login')} />}
    >
      <AuthField
        label="Nombres"
        value={firstName}
        onChangeText={setFirstName}
        placeholder="María"
        autoCapitalize="words"
        autoComplete="given-name"
      />
      <AuthField
        label="Apellidos"
        value={lastName}
        onChangeText={setLastName}
        placeholder="Rojas Díaz"
        autoCapitalize="words"
        autoComplete="family-name"
      />
      <AuthField
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="tucorreo@ejemplo.com"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
      />
      <AuthField
        label="Teléfono"
        value={phone}
        onChangeText={setPhone}
        placeholder="987654321"
        hint="Nueve dígitos, empezando con 9."
        keyboardType="phone-pad"
        autoComplete="tel"
      />
      <AuthField
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        placeholder="Crea una contraseña"
        hint={`Mínimo ${MIN_PASSWORD} caracteres.`}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
      />

      {/* Casilla de Aceptación de Términos y Condiciones */}
      <View style={styles.termsRow}>
        <TouchableOpacity
          style={styles.checkboxContainer}
          onPress={() => setAcceptedTerms((prev) => !prev)}
          activeOpacity={0.7}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: acceptedTerms }}
          accessibilityLabel="Aceptar términos y condiciones"
        >
          <Ionicons
            name={acceptedTerms ? 'checkbox' : 'square-outline'}
            size={22}
            color={acceptedTerms ? Colors.primary : Colors.textDisabled}
          />
        </TouchableOpacity>

        <Text style={styles.termsText}>
          He leído y acepto los{' '}
          <Text style={styles.termsLink} onPress={() => openTerms('terms')}>
            Términos y Condiciones
          </Text>{' '}
          y la{' '}
          <Text style={styles.termsLink} onPress={() => openTerms('privacy')}>
            Política de Privacidad
          </Text>
          .
        </Text>
      </View>

      {error ? <FormMessage kind="error">{error}</FormMessage> : null}

      <AuthButton
        label="Crear cuenta"
        onPress={handleRegister}
        loading={isSubmitting}
      />

      {/* Plan 90. La casilla vale también para Google: sin marcarla no se abre el
          selector, y con ella la versión aceptada queda en la cuenta nueva. */}
      <ContinuarConGoogle
        termsVersion={acceptedTerms ? TERMS_VERSION : undefined}
        bloqueo={acceptedTerms ? null : 'Marca la casilla de Términos y Condiciones para continuar con Google.'}
        onOlvide={() => navigate('ForgotPassword')}
      />

      <TermsModal
        visible={showTermsModal}
        initialTab={modalInitialTab}
        onClose={() => setShowTermsModal(false)}
        onAccept={() => {
          setAcceptedTerms(true)
          setShowTermsModal(false)
        }}
      />
    </AuthScreen>
  )
}

const styles = StyleSheet.create({
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  checkboxContainer: {
    paddingRight: spacing.xs + 2,
    paddingTop: 1,
  },
  termsText: {
    ...typography.caption,
    color: Colors.textSecondary,
    flex: 1,
    lineHeight: 20,
  },
  termsLink: {
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
})
