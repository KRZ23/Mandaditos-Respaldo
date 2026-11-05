import React, { useEffect, useState } from 'react'
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRoute, useNavigation, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Ionicons } from '@expo/vector-icons'
import { driverService } from '../../services'
import { notifyError } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { clay, typography, radius, clayShadow, spacing } from '../../theme/claymorphism'
import type { DriverProfile } from '../../services/driverService'
import type { RootStackParamList } from '../../types/navigation'

type ProfileRouteProp = RouteProp<RootStackParamList, 'DriverProfile'>
type ProfileNavProp = NativeStackNavigationProp<RootStackParamList, 'DriverProfile'>

function Stars({ rating, size = 16 }: { rating: number | null; size?: number }) {
  if (rating == null) {
    return (
      <View style={styles.starsRow}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Ionicons key={i} name="star-outline" size={size} color={Colors.border} />
        ))}
        <Text style={styles.noRating}>Sin calificaciones</Text>
      </View>
    )
  }
  return (
    // Cinco iconos sueltos no le dicen nada a un lector de pantalla: el grupo
    // se anuncia como un solo dato.
    <View
      style={styles.starsRow}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${rating.toFixed(1)} de 5 estrellas`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Ionicons
          key={i}
          name={i <= Math.round(rating) ? 'star' : 'star-outline'}
          size={size}
          color={Colors.warning}
        />
      ))}
      <Text style={styles.ratingValue}>{rating.toFixed(1)}</Text>
    </View>
  )
}

/**
 * Perfil público de un repartidor (ciclo 34).
 *
 * Lo ven el cliente (antes de decidir sobre una oferta o desde el historial) y
 * el propio repartidor (su vista pública). Datos: nombre, matrícula,
 * calificación promedio, entregas y comentarios de otros clientes. El servidor
 * corta la PII: no llega email ni teléfono, y los autores salen con el apellido
 * truncado a la inicial.
 */
export const DriverProfileScreen = () => {
  const insets = useSafeAreaInsets()
  const route = useRoute<ProfileRouteProp>()
  const navigation = useNavigation<ProfileNavProp>()
  const driverId = route.params.driverId

  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    driverService
      .getProfile(driverId)
      .then((p) => {
        if (!cancelled) setProfile(p)
      })
      .catch((err) => {
        if (!cancelled) {
          setError('No se pudo cargar el perfil')
          notifyError(err, 'No se pudo cargar el perfil')
        }
      })
    return () => {
      cancelled = true
    }
  }, [driverId])

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity hitSlop={8} accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.backButton} accessibilityLabel="Volver">
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Perfil del repartidor</Text>
      </View>

      {error ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : !profile ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}>
          <View style={styles.profileCard}>
            <View style={styles.avatar}>
              <Ionicons name="bicycle" size={36} color={Colors.primary} />
            </View>
            <Text style={styles.name}>{profile.firstName} {profile.lastName}</Text>
            <Stars rating={profile.ratingAvg} />
            <Text style={styles.reviewCount}>
              {profile.reviewCount === 0
                ? 'Aún no tiene calificaciones'
                : `${profile.reviewCount} calificación${profile.reviewCount === 1 ? '' : 'es'}`}
            </Text>

            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statValue}>{profile.deliveriesCount}</Text>
                <Text style={styles.statLabel}>Entregas</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statValue}>{profile.vehiclePlate ?? '—'}</Text>
                <Text style={styles.statLabel}>Matrícula</Text>
              </View>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Comentarios</Text>
            {profile.reviews.length === 0 ? (
              <Text style={styles.emptyText}>Todavía no hay comentarios</Text>
            ) : (
              profile.reviews.map((r, i) => (
                <View key={i} style={styles.reviewCard}>
                  <View style={styles.reviewHeader}>
                    <View style={styles.reviewAuthorRow}>
                      <Ionicons name="person-circle-outline" size={20} color={Colors.textSecondary} />
                      <Text style={styles.reviewAuthor}>{r.author}</Text>
                    </View>
                    <Stars rating={r.rating} size={12} />
                  </View>
                  {r.comment ? <Text style={styles.reviewComment}>{r.comment}</Text> : null}
                  <Text style={styles.reviewDate}>
                    {new Date(r.createdAt).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Text>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...clayShadow,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.title,
    fontSize: 18,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  errorText: {
    ...typography.body,
    color: Colors.errorText,
    textAlign: 'center',
  },
  content: {
    padding: 16,
    gap: 16,
  },
  profileCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    alignItems: 'center',
    ...clayShadow,
    gap: 6,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
    marginBottom: 4,
  },
  name: {
    ...typography.headline,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  ratingValue: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textPrimary,
    marginLeft: 4,
  },
  noRating: {
    ...typography.small,
    color: Colors.textDisabled,
    marginLeft: 6,
  },
  reviewCount: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    width: '100%',
  },
  statBox: {
    flex: 1,
    backgroundColor: Colors.chipBg,
    borderRadius: radius.md,
    padding: 12,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    ...typography.title,
    fontSize: 18,
    color: Colors.primaryText,
  },
  statLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    ...typography.bodyBold,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: 16,
  },
  reviewCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 14,
    ...clayShadow,
    gap: 6,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reviewAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reviewAuthor: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  reviewComment: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  reviewDate: {
    ...typography.small,
    color: Colors.textDisabled,
  },
})
