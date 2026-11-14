import React, { useCallback, useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRoute, type RouteProp } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { AppHeader } from '../../components/AppHeader'
import { ScreenState } from '../../components/ScreenState'
import { UserAvatar } from '../../components/UserAvatar'
import { InsigniasUsuario } from '../../components/InsigniasUsuario'
import { Skeleton, Bone, BoneCircle } from '../../components/skeleton'
import { driverService } from '../../services'
import type { DriverProfile } from '../../services/driverService'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { errorMessage } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { clayShadow, radius, spacing, typography } from '../../theme/claymorphism'
import type { RootStackParamList } from '../../types/navigation'

type ProfileRouteProp = RouteProp<RootStackParamList, 'DriverProfile'>

/**
 * Perfil público de un repartidor (ciclo 34; rediseño 2026-11-12).
 *
 * Lo ven el cliente (antes de elegir una oferta, en el seguimiento o en el
 * historial) y el propio repartidor. El servidor corta la PII: no llega email
 * ni teléfono, y los autores de las reseñas salen con la inicial del apellido.
 * Rediseño con las piezas de la app actual: `AppHeader`, foto con
 * `UserAvatar`, tarjetas con cifras, reparto de estrellas y skeleton al cargar.
 */
export const DriverProfileScreen = () => {
  const route = useRoute<ProfileRouteProp>()
  const bottomSpace = useBottomSpace()
  const driverId = route.params.driverId

  const [profile, setProfile] = useState<DriverProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(() => {
    let vivo = true
    setError(null)
    driverService
      .getProfile(driverId)
      .then((p) => { if (vivo) setProfile(p) })
      .catch((err) => { if (vivo) setError(errorMessage(err, 'No se pudo cargar el perfil')) })
    return () => { vivo = false }
  }, [driverId])
  useEffect(() => cargar(), [cargar])

  if (!profile || error) {
    return (
      <View style={styles.container}>
        <AppHeader title="Repartidor" leading="back" />
        <ScreenState loading={!profile && !error} error={error} onRetry={cargar} skeleton={<PerfilSkeleton />} />
      </View>
    )
  }

  const nombre = `${profile.firstName} ${profile.lastName}`.trim()
  const desde = profile.memberSince
    ? new Date(profile.memberSince).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })
    : null
  const reparto = profile.ratingBreakdown ?? [0, 0, 0, 0, 0]
  const maxReparto = Math.max(1, ...reparto)

  return (
    <View style={styles.container}>
      <AppHeader title="Repartidor" leading="back" />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomSpace.scroll }]} showsVerticalScrollIndicator={false}>
        {/* Quién es: lo primero que el cliente quiere reconocer en la puerta. */}
        <View style={[styles.card, styles.hero, clayShadow]}>
          <UserAvatar
            userId={profile.id}
            photoFileName={profile.photoFileName}
            firstName={profile.firstName}
            lastName={profile.lastName}
            size={88}
          />
          <Text style={styles.nombre} numberOfLines={2}>{nombre}</Text>
          <InsigniasUsuario badges={profile.badges} />
          {desde ? <Text style={styles.sub}>Reparte con Mandaditos desde {desde}</Text> : null}
          {profile.vehiclePlate ? (
            <View style={styles.placa} accessibilityLabel={`Placa ${profile.vehiclePlate}`}>
              <Ionicons name="bicycle" size={16} color={Colors.primaryText} />
              <Text style={styles.placaTexto}>{profile.vehiclePlate}</Text>
            </View>
          ) : null}

          <View style={styles.cifras}>
            <Cifra valor={String(profile.deliveriesCount)} etiqueta="Entregas" />
            <Cifra
              valor={profile.ratingAvg != null ? profile.ratingAvg.toFixed(1) : '—'}
              etiqueta="Calificación"
              icono={profile.ratingAvg != null ? 'star' : undefined}
            />
            <Cifra valor={String(profile.reviewCount)} etiqueta={profile.reviewCount === 1 ? 'Reseña' : 'Reseñas'} />
          </View>
        </View>

        {/* Cómo lo calificaron: el promedio solo no dice si hubo malas. */}
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Calificaciones</Text>
          {profile.reviewCount === 0 ? (
            <Text style={styles.vacio}>Todavía nadie lo calificó.</Text>
          ) : (
            <View style={styles.calificaciones}>
              <View style={styles.promedio}>
                <Text style={styles.promedioValor}>{profile.ratingAvg?.toFixed(1) ?? '—'}</Text>
                <Estrellas rating={profile.ratingAvg ?? 0} size={14} />
                <Text style={styles.promedioCuenta}>
                  {profile.reviewCount} {profile.reviewCount === 1 ? 'reseña' : 'reseñas'}
                </Text>
              </View>
              <View style={styles.barras}>
                {reparto.map((n, i) => (
                  <View key={i} style={styles.barraFila} accessibilityLabel={`${5 - i} estrellas: ${n}`}>
                    <Text style={styles.barraEtiqueta}>{5 - i}</Text>
                    <Ionicons name="star" size={11} color={Colors.warning} />
                    <View style={styles.barraRiel}>
                      <View style={[styles.barraRelleno, { width: `${(n / maxReparto) * 100}%` }]} />
                    </View>
                    <Text style={styles.barraCuenta}>{n}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>

        <View style={[styles.card, clayShadow]}>
          <Text style={styles.seccion}>Lo que dicen los clientes</Text>
          {profile.reviews.length === 0 ? (
            <Text style={styles.vacio}>Todavía no hay comentarios.</Text>
          ) : (
            profile.reviews.map((r, i) => (
              <View key={i}>
                {i > 0 ? <View style={styles.divisor} /> : null}
                <View style={styles.resena}>
                  <View style={styles.inicial}>
                    <Text style={styles.inicialTexto}>{r.author.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={styles.flex}>
                    <View style={styles.resenaCabecera}>
                      <Text style={styles.autor} numberOfLines={1}>{r.author}</Text>
                      <Text style={styles.fecha}>
                        {new Date(r.createdAt).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </Text>
                    </View>
                    <Estrellas rating={r.rating} size={13} />
                    {r.comment ? <Text style={styles.comentario}>“{r.comment}”</Text> : null}
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  )
}

type Icono = keyof typeof Ionicons.glyphMap

const Cifra = ({ valor, etiqueta, icono }: { valor: string; etiqueta: string; icono?: Icono }) => (
  <View style={styles.cifra}>
    <View style={styles.cifraFila}>
      {icono ? <Ionicons name={icono} size={15} color={Colors.warning} /> : null}
      <Text style={styles.cifraValor}>{valor}</Text>
    </View>
    <Text style={styles.cifraEtiqueta}>{etiqueta}</Text>
  </View>
)

/** Cinco estrellas como un solo dato para el lector de pantalla. */
const Estrellas = ({ rating, size }: { rating: number; size: number }) => (
  <View style={styles.estrellas} accessible accessibilityRole="image" accessibilityLabel={`${rating.toFixed(1)} de 5 estrellas`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Ionicons key={n} name={n <= Math.round(rating) ? 'star' : 'star-outline'} size={size} color={Colors.warning} />
    ))}
  </View>
)

/** Copia la forma de la tarjeta principal y la de reseñas: si cambian, cambiar acá también. */
const PerfilSkeleton = () => (
  <Skeleton label="Cargando perfil" style={styles.scroll}>
    <View style={[styles.card, styles.hero]}>
      <BoneCircle size={88} />
      <Bone width={170} height={20} style={{ marginTop: 12 }} />
      <Bone width={210} height={12} style={{ marginTop: 8 }} />
      <View style={styles.cifras}>
        {[0, 1, 2].map((i) => <Bone key={i} height={58} radius={radius.md} style={styles.flex} />)}
      </View>
    </View>
    <View style={styles.card}>
      <Bone width={120} height={14} />
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.resena, { marginTop: 16 }]}>
          <BoneCircle size={36} />
          <View style={[styles.flex, { gap: 6 }]}>
            <Bone width="50%" height={12} />
            <Bone width="35%" height={10} />
          </View>
        </View>
      ))}
    </View>
  </Skeleton>
)

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  scroll: { padding: spacing.md, gap: 12 },
  card: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md },
  hero: { alignItems: 'center', paddingTop: spacing.lg },
  nombre: {
    ...typography.headline,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: 12,
  },
  sub: { ...typography.caption, color: Colors.textSecondary, textAlign: 'center', marginTop: 2 },
  placa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
  },
  placaTexto: { ...typography.caption, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.primaryText, letterSpacing: 1 },
  cifras: { flexDirection: 'row', gap: 8, marginTop: 16, alignSelf: 'stretch' },
  cifra: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, backgroundColor: Colors.background },
  cifraFila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cifraValor: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 18, color: Colors.textPrimary },
  cifraEtiqueta: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  seccion: { ...typography.bodyBold, color: Colors.textPrimary, marginBottom: 12 },
  vacio: { ...typography.caption, color: Colors.textSecondary },
  calificaciones: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  promedio: { alignItems: 'center', minWidth: 84, gap: 4 },
  promedioValor: { ...typography.metric, fontSize: 36, lineHeight: 40, color: Colors.textPrimary },
  promedioCuenta: { ...typography.small, color: Colors.textSecondary },
  barras: { flex: 1, gap: 5 },
  barraFila: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barraEtiqueta: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.textSecondary, width: 10, textAlign: 'right' },
  barraRiel: { flex: 1, height: 8, borderRadius: 4, backgroundColor: Colors.background, overflow: 'hidden', marginLeft: 4 },
  barraRelleno: { height: '100%', borderRadius: 4, backgroundColor: Colors.warning },
  barraCuenta: { ...typography.small, color: Colors.textSecondary, width: 22, textAlign: 'right', fontVariant: ['tabular-nums'] },
  divisor: { height: 1, backgroundColor: Colors.border, marginVertical: 12 },
  resena: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  inicial: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inicialTexto: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.primaryText },
  resenaCabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 3 },
  autor: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary, flex: 1 },
  fecha: { ...typography.small, color: Colors.textDisabled },
  estrellas: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  comentario: { ...typography.caption, color: Colors.textPrimary, fontStyle: 'italic', marginTop: 6 },
})
