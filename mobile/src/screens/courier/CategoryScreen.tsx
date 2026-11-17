import React, { useState, useEffect, useCallback, useLayoutEffect } from 'react'
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SvgXml } from 'react-native-svg'
import { MAP_PHONE_XML } from '../auth/login/mapXml'

/**
 * El mapa del login, desenfocado: como fondo se lee como "la ciudad" sin que
 * las manzanas compitan con el título. El filtro va dentro del SVG para no
 * sumar una dependencia nativa (react-native-svg 15 ya dibuja feGaussianBlur).
 */
const MAPA_DESENFOCADO = MAP_PHONE_XML.replace(
  /^(<svg[^>]*>)([\s\S]*)(<\/svg>)$/,
  '$1<defs><filter id="desenfoque" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="3"/></filter></defs><g filter="url(#desenfoque)">$2</g>$3',
)
import { BottomWaves, useAlturaOlas } from '../auth/login/BottomWaves'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { MerchantCoverListSkeleton } from '../../components/skeleton'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import type { MerchantListItem } from '../../services'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { etiquetaPreparacion } from '../../utils'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Category'>
type CategoryRouteProp = RouteProp<CourierStackParamList, 'Category'>

const categoryNames: Record<string, string> = {
  restaurantes: 'Restaurantes',
  tiendas: 'Tiendas',
  farmacias: 'Farmacias',
  licorerias: 'Licorerías',
}

type Icono = React.ComponentProps<typeof Ionicons>['name']
/** Mismos íconos y tonos que las categorías del inicio de Courier. */
const ESTILO: Record<string, { icono: Icono; color: string; fondo: string }> = {
  restaurantes: { icono: 'restaurant-outline', color: Colors.primary, fondo: Colors.chipBg },
  licorerias: { icono: 'wine-outline', color: Colors.error, fondo: Colors.errorBg },
  farmacias: { icono: 'medkit-outline', color: Colors.success, fondo: Colors.successBg },
  tiendas: { icono: 'storefront-outline', color: Colors.info, fondo: Colors.infoBg },
}

function distancia(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

const kindByCategory: Record<string, string> = {
  restaurantes: 'RESTAURANTE',
  tiendas: 'BODEGA',
  farmacias: 'FARMACIA',
  licorerias: 'LICORERIA',
}

export const CategoryScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const route = useRoute<CategoryRouteProp>()
  const { type } = route.params
  const { location } = useDeviceLocation()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const olasH = useAlturaOlas(width)

  // 2026-11-17. La portada es el mapa del login (identidad de Mandaditos): la
  // cabecera nativa sobra, el botón de volver va encima del mapa.
  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false })
  }, [navigation])

  const [merchants, setMerchants] = useState<MerchantListItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fetchMerchantsStore = useCourierStore((s) => s.fetchMerchants)
  const refreshMerchantsStore = useCourierStore((s) => s.refreshMerchants)
  const [refreshing, setRefreshing] = useState(false)

  /**
   * @param forzar ignora la caché del store. El catálogo cambia desde afuera,
   *   así que al entrar y al arrastrar se relee de verdad.
   */
  const fetchMerchants = useCallback(async (forzar = false) => {
    if (!location) return
    if (!forzar) setIsLoading(true)
    setError(null)
    try {
      const kind = kindByCategory[type]
      const leer = forzar ? refreshMerchantsStore : fetchMerchantsStore
      const data = await leer(location.latitude, location.longitude, kind)
      setMerchants(data)
    } catch (err) {
      setError('No pudimos cargar los comercios. Intenta de nuevo.')
    } finally {
      setIsLoading(false)
      setRefreshing(false)
    }
  }, [location, type, fetchMerchantsStore, refreshMerchantsStore])

  const refrescar = useCallback(async () => {
    setRefreshing(true)
    await fetchMerchants(true)
  }, [fetchMerchants])

  useFocusEffect(
    useCallback(() => {
      fetchMerchants(true)
    }, [fetchMerchants]),
  )

  useEffect(() => {
    fetchMerchants()
  }, [fetchMerchants])

  const estilo = ESTILO[type] ?? ESTILO.restaurantes

  const renderMerchant = ({ item }: { item: MerchantListItem }) => {
    const sinEspera = item.prepMinutes <= 0
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, a ${distancia(item.distanceKm)}, ${etiquetaPreparacion(item.prepMinutes)}`}
        style={[styles.card, clayShadow]}
        onPress={() => navigation.navigate('Merchant', { id: item.id, listId: item.listId })}
        activeOpacity={0.85}
      >
        <MerchantPhoto uri={item.logoFileName} style={styles.photo} iconName={estilo.icono} iconSize={28} />
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
          <Text style={styles.address} numberOfLines={1}>{item.address || 'Paita'}</Text>
          <View style={styles.meta}>
            <View style={styles.metaItem}>
              <Ionicons
                name={sinEspera ? 'flash' : 'time-outline'}
                size={12}
                color={sinEspera ? Colors.successText : Colors.textSecondary}
              />
              <Text style={[styles.metaText, sinEspera && { color: Colors.successText }]}>
                {etiquetaPreparacion(item.prepMinutes)}
              </Text>
            </View>
            <Text style={styles.metaDot}>·</Text>
            <View style={styles.metaItem}>
              <Ionicons name="navigate-outline" size={12} color={Colors.textSecondary} />
              <Text style={styles.metaText}>{distancia(item.distanceKm)}</Text>
            </View>
            {item.promoCount > 0 && (
              <View style={styles.promo}>
                <Ionicons name="pricetag" size={10} color={Colors.primaryText} />
                <Text style={styles.promoText}>
                  {item.promoCount === 1 ? 'Promo' : `${item.promoCount} promos`}
                </Text>
              </View>
            )}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
      </TouchableOpacity>
    )
  }

  // Alto de la portada: el mapa se recorta, no se deforma.
  const mapaAlto = (330 * width) / 402
  const portadaAlto = insets.top + 104

  // 2026-11-17: la cabecera queda fija; la lista se desplaza por debajo y el
  // indicador de recarga sale justo bajo la tarjeta, a la vista.
  const portada = (
    <View style={styles.cabeceraFija}>
      <View
        style={{ height: portadaAlto, overflow: 'hidden' }}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <SvgXml xml={MAPA_DESENFOCADO} width={width} height={mapaAlto} style={{ marginTop: -60 }} />
        {/* Los pines del login: los locales de la zona sobre el mapa. */}
        <Ionicons name="location" size={26} color={Colors.primary} style={[styles.pin, { top: insets.top + 22, left: width * 0.3 }]} />
        <Ionicons name="location" size={20} color={Colors.primary} style={[styles.pin, { top: insets.top + 34, left: width * 0.62 }]} />
        <Ionicons name="location" size={18} color={Colors.mapDelivery} style={[styles.pin, { top: insets.top + 8, left: width * 0.84 }]} />
      </View>

      <View style={[styles.hero, clayShadow]}>
        <View style={[styles.heroIcon, { backgroundColor: estilo.fondo }]}>
          <Ionicons name={estilo.icono} size={22} color={estilo.color} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.heroTitle} accessibilityRole="header">{categoryNames[type] ?? 'Comercios'}</Text>
          <View style={styles.heroSubRow}>
            <Ionicons name="location-sharp" size={13} color={Colors.primary} />
            <Text style={styles.heroSub}>
              {isLoading
                ? 'Buscando locales en Paita…'
                : merchants.length === 1
                  ? '1 local cerca de ti'
                  : `${merchants.length} locales cerca de ti`}
            </Text>
          </View>
        </View>
      </View>
    </View>
  )

  const etiqueta = merchants.length > 0 ? <Text style={styles.sectionLabel}>Elige dónde pedir</Text> : null

  const volver = (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="Volver"
      style={[styles.back, clayShadow, { top: insets.top + 8 }]}
      onPress={() => navigation.goBack()}
      hitSlop={8}
    >
      <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
    </TouchableOpacity>
  )

  if (isLoading || error) {
    return (
      <View style={styles.container}>
        {portada}
        <View style={styles.flex}>
          <ScreenState
            variant="inline"
            loading={isLoading}
            error={error}
            onRetry={fetchMerchants}
            skeleton={<MerchantCoverListSkeleton style={styles.listPad} />}
          />
        </View>
        <BottomWaves width={width} />
        {volver}
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {portada}
      <FlatList
        style={styles.flex}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} colors={[Colors.primary]} />
        }
        data={merchants}
        renderItem={renderMerchant}
        keyExtractor={(item) => item.listId ?? item.id}
        contentContainerStyle={{ paddingBottom: olasH + bottomSpace.scroll }}
        ListHeaderComponent={etiqueta}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View style={[styles.emptyIcon, { backgroundColor: estilo.fondo }]}>
              <Ionicons name={estilo.icono} size={40} color={estilo.color} />
            </View>
            <Text style={styles.emptyTitle}>No hay comercios disponibles</Text>
            <Text style={styles.emptySubtitle}>Vuelve a intentar más tarde</Text>
          </View>
        }
      />
      <BottomWaves width={width} />
      {volver}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  listPad: { paddingHorizontal: spacing.margin },
  back: {
    position: 'absolute',
    zIndex: 3,
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  pin: { position: 'absolute' },
  cabeceraFija: { zIndex: 2, backgroundColor: Colors.background, paddingBottom: 4 },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: spacing.margin,
    marginTop: -34,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.xl,
    backgroundColor: Colors.surface,
  },
  heroIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { ...typography.title, color: Colors.textPrimary },
  heroSubRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 },
  heroSub: { ...typography.small, color: Colors.textSecondary },
  sectionLabel: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: Colors.textSecondary,
    marginHorizontal: spacing.margin,
    marginTop: spacing.md,
    marginBottom: 8,
  },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    marginBottom: 10,
    marginHorizontal: spacing.margin,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  photo: {
    width: 84,
    height: 84,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, gap: 3 },
  name: { ...typography.bodyBold, color: Colors.textPrimary },
  address: { ...typography.small, color: Colors.textSecondary },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  metaText: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.textSecondary },
  metaDot: { ...typography.small, color: Colors.textDisabled },
  promo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
  },
  promoText: { ...typography.small, fontSize: 11, fontFamily: 'NunitoSans_700Bold', color: Colors.primaryText },

  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingTop: spacing.xxl },
  emptyIcon: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { ...typography.title, marginTop: spacing.md, marginBottom: spacing.sm, color: Colors.textPrimary },
  emptySubtitle: { ...typography.body, color: Colors.textSecondary },
})
