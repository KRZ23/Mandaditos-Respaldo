import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { clay, typography, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { isValidEmail, isValidPeruPhone } from '../../utils'
import { useAuthStore } from '../../store/authStore'
import type { AuthStackParamList } from '../../types/navigation'
import type { UserRole } from '../../types'
type RegisterRole = 'CLIENT' | 'DRIVER'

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
  const completeRegistration = useAuthStore((s) => s.completeRegistration)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<RegisterRole>('CLIENT')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleRegister = async () => {
    setError('')
    setSuccess(false)
    if (!firstName.trim() || !lastName.trim()) {
      setError('Ingresa tus nombres y apellidos')
      return
    }
    if (!isValidEmail(email.trim())) {
      setError('Ingresa un email válido')
      return
    }
    if (!isValidPeruPhone(phone.trim())) {
      setError('Ingresa un teléfono peruano válido (9XXXXXXXX)')
      return
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres')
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
        role,
      })
      setSuccess(true)
      setTimeout(() => {
        completeRegistration(res.user, res.token, res.refreshToken)
      }, 1500)
    } catch (err: any) {
      setError(mapRegisterError(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Crear Cuenta</Text>
        <Text style={styles.subtitle}>Regístrate para empezar</Text>

        <TextInput
          style={styles.input}
          placeholder="Nombres"
          placeholderTextColor={Colors.textDisabled}
          value={firstName}
          onChangeText={setFirstName}
        />
        <TextInput
          style={styles.input}
          placeholder="Apellidos"
          placeholderTextColor={Colors.textDisabled}
          value={lastName}
          onChangeText={setLastName}
        />
        <TextInput
          style={styles.input}
          placeholder="Email"
          placeholderTextColor={Colors.textDisabled}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TextInput
          style={styles.input}
          placeholder="Teléfono (+51 999 999 999)"
          placeholderTextColor={Colors.textDisabled}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <TextInput
          style={styles.input}
          placeholder="Contraseña (mín. 6 caracteres)"
          placeholderTextColor={Colors.textDisabled}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        <Text style={styles.roleLabel}>Eres:</Text>
        <View style={styles.roleContainer}>
          <TouchableOpacity
            style={[styles.roleButton, role === 'CLIENT' && styles.roleButtonActive]}
            onPress={() => setRole('CLIENT')}
          >
            <Text style={[styles.roleText, role === 'CLIENT' && styles.roleTextActive]}>
              Cliente
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.roleButton, role === 'DRIVER' && styles.roleButtonActive]}
            onPress={() => setRole('DRIVER')}
          >
            <Text style={[styles.roleText, role === 'DRIVER' && styles.roleTextActive]}>
              Repartidor
            </Text>
          </TouchableOpacity>
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        {success ? <Text style={styles.successText}>✅ Cuenta creada correctamente. Redirigiendo...</Text> : null}

        <TouchableOpacity
          style={[styles.button, (isSubmitting || success) && styles.buttonDisabled]}
          onPress={handleRegister}
          disabled={isSubmitting || success}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <Text style={styles.buttonText}>Crear Cuenta</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    flexGrow: 1,
  },
  title: {
    ...typography.headline,
    marginBottom: 8,
  },
  subtitle: {
    ...typography.caption,
    marginBottom: 32,
  },
  input: {
    ...clay.input,
    width: '100%',
    marginBottom: 12,
  },
  roleLabel: {
    ...typography.caption,
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  roleContainer: {
    flexDirection: 'row',
    width: '100%',
    marginBottom: 16,
    gap: 12,
  },
  roleButton: {
    flex: 1,
    ...clay.cardCompact,
    alignItems: 'center',
    padding: 14,
    borderWidth: 0,
  },
  roleButtonActive: {
    backgroundColor: Colors.primary,
    ...clayPrimaryShadow,
  },
  roleText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  roleTextActive: {
    color: '#FFFFFF',
  },
  button: {
    ...clay.buttonPrimary,
    width: '100%',
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  errorText: {
    fontSize: 14,
    color: Colors.error,
    marginBottom: 8,
    alignSelf: 'flex-start',
  },
  successText: {
    fontSize: 14,
    color: Colors.success,
    marginBottom: 8,
    alignSelf: 'flex-start',
    fontWeight: '600',
  },
})
