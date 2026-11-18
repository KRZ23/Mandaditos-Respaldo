import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Colors } from '../../theme/colors'
import { clayShadow, radius, spacing } from '../../theme/claymorphism'
import { Bone, BoneCircle, BonePill, Skeleton } from './Skeleton'

// Formas listas, copiadas de las tarjetas reales (mismas medidas y radios)
// para que al llegar los datos nada salte de lugar.
//
// ⚠ Si cambias una de esas tarjetas, cambia acá su preset en el mismo commit.
// Qué preset copia a qué pieza: tabla en AGENTS.md ("Reglas de la pasada visual").

const repeat = (n: number) => Array.from({ length: n }, (_, i) => i)

// ---------- Piezas ----------

/** La tarjeta de un mandado (`OrderCard`): badges, descripción, etiquetas y pie. */
export const OrderCardBones = () => (
  <View style={[styles.card, styles.orderCard]}>
    <View style={styles.franja} />
    <View style={styles.rowBetween}>
      <BonePill width={88} />
      <BonePill width={64} />
    </View>
    <Bone width="78%" height={16} style={styles.mt10} />
    <View style={[styles.row, styles.mt12, { gap: 6 }]}>
      <BonePill width={70} height={20} />
      <BonePill width={90} height={20} />
      <BonePill width={56} height={20} />
    </View>
    <View style={[styles.rowBetween, styles.mt12]}>
      <Bone width="45%" height={12} />
      <Bone width={56} height={18} />
    </View>
  </View>
)

/**
 * La tarjeta de "Mis pedidos" de Courier (`CourierOrdersScreen`, 2026-11-12):
 * logo + nombre y fecha, la franja de estado, los pasos con nombre, los productos
 * y el botón.
 */
export const CourierOrderCardBones = () => (
  <View style={[styles.card, styles.courierOrderCard]}>
    <View style={[styles.row, { gap: 12 }]}>
      <Bone width={52} height={52} radius={radius.md} />
      <View style={styles.flex}>
        <Bone width="60%" height={16} />
        <Bone width="45%" height={11} style={styles.mt8} />
      </View>
    </View>
    <Bone height={40} radius={radius.md} style={{ marginTop: 14 }} />
    {/* Los pasos: círculos de 24 con su nombre debajo. */}
    <View style={[styles.rowBetween, styles.mt12, { paddingHorizontal: 14 }]}>
      {repeat(5).map((i) => (
        <BoneCircle key={i} size={24} />
      ))}
    </View>
    <Bone width="90%" height={10} style={[styles.mt6, { alignSelf: 'center' }]} />
    <Bone width="70%" height={13} style={styles.mt12} />
    <Bone height={48} radius={radius.lg} style={{ marginTop: 14 }} />
  </View>
)

/**
 * La tarjeta compacta del inicio del repartidor (`OrderCard`, 2026-11-09):
 * tipo + distancia + precio, descripción, A y B, y el pie de una línea.
 */
export const OrderCardCompactBones = () => (
  <View style={[styles.card, styles.compactCard]}>
    <View style={styles.franja} />
    <View style={styles.row}>
      <BonePill width={70} height={20} />
      <BonePill width={58} height={20} />
      <Bone width={58} height={20} style={styles.mlAuto} />
    </View>
    <Bone width="72%" height={14} style={styles.mt8} />
    <Bone width="88%" height={10} style={styles.mt8} />
    <Bone width="64%" height={10} style={styles.mt6} />
    <View style={[styles.rowBetween, styles.mt10]}>
      <Bone width={110} height={10} />
      <Bone width={60} height={12} />
    </View>
  </View>
)

/** Fila de comercio: foto cuadrada a la izquierda y tres líneas. */
export const MerchantRowBones = ({ image = 60 }: { image?: number }) => (
  <View style={[styles.card, styles.merchantRow]}>
    <Bone width={image} height={image} radius={radius.lg} style={styles.mr16} />
    <View style={styles.flex}>
      <Bone width="62%" height={14} />
      <Bone width="82%" height={11} style={styles.mt8} />
      <Bone width="40%" height={11} style={styles.mt8} />
    </View>
  </View>
)

/** Fila genérica de lista (paneles): avatar opcional y dos o tres líneas. */
export const ListRowBones = ({ avatar = false, lines = 3 }: { avatar?: boolean; lines?: number }) => (
  <View style={[styles.card, styles.listRow]}>
    {avatar && <BoneCircle size={44} style={styles.mr12} />}
    <View style={styles.flex}>
      <View style={styles.rowBetween}>
        <Bone width="55%" height={14} />
        <BonePill width={70} height={20} />
      </View>
      {repeat(Math.max(0, lines - 1)).map((i) => (
        <Bone key={i} width={i % 2 === 0 ? '85%' : '60%'} height={11} style={styles.mt10} />
      ))}
    </View>
  </View>
)

// ---------- Pantallas y listas ----------

interface ListProps {
  count?: number
  label?: string
  style?: StyleProp<ViewStyle>
}

/** Lista de mandados (Mis mandados, bolsa del repartidor, pedidos de Courier). */
export const OrderListSkeleton = ({ count = 3, label = 'Cargando mandados', style }: ListProps) => (
  <Skeleton label={label} style={style}>
    {repeat(count).map((i) => (
      <OrderCardBones key={i} />
    ))}
  </Skeleton>
)

/** "Mis pedidos" de Courier. */
export const CourierOrderListSkeleton = ({ count = 2, label = 'Cargando pedidos', style }: ListProps) => (
  <Skeleton label={label} style={style}>
    {repeat(count).map((i) => (
      <CourierOrderCardBones key={i} />
    ))}
  </Skeleton>
)

/** Lista del inicio del repartidor, con la tarjeta compacta. */
export const DriverOrderListSkeleton = ({ count = 5, label = 'Buscando mandados', style }: ListProps) => (
  <Skeleton label={label} style={style}>
    {repeat(count).map((i) => (
      <OrderCardCompactBones key={i} />
    ))}
  </Skeleton>
)

/** Lista de comercios en filas. */
export const MerchantListSkeleton = ({
  count = 4,
  image,
  label = 'Cargando comercios',
  style,
}: ListProps & { image?: number }) => (
  <Skeleton label={label} style={style}>
    <View style={{ gap: spacing.sm + 4 }}>
      {repeat(count).map((i) => (
        <MerchantRowBones key={i} image={image} />
      ))}
    </View>
  </Skeleton>
)

/** Lista de los paneles (admin): filas genéricas. */
export const RowListSkeleton = ({
  count = 5,
  avatar,
  lines,
  label = 'Cargando',
  style,
}: ListProps & { avatar?: boolean; lines?: number }) => (
  <Skeleton label={label} style={style}>
    {repeat(count).map((i) => (
      <ListRowBones key={i} avatar={avatar} lines={lines} />
    ))}
  </Skeleton>
)

/**
 * Portada de Courier debajo de los filtros: promo grande, carrusel de
 * destacados y la lista "Cerca de ti". Mismas secciones que la pantalla real.
 */
export const CourierHomeSkeleton = () => (
  <Skeleton label="Cargando comercios">
    <View style={styles.section}>
      <SectionHeaderBones />
      <Bone height={160} radius={radius.xl} />
    </View>
    <View style={styles.section}>
      <SectionHeaderBones />
      <View style={[styles.row, { gap: spacing.sm + 2 }]}>
        {repeat(3).map((i) => (
          <View key={i} style={styles.featured}>
            <Bone height={90} radius={0} />
            <View style={{ padding: spacing.sm, gap: 6 }}>
              <Bone width="80%" height={12} />
              <Bone width="55%" height={10} />
              <Bone width="40%" height={10} />
            </View>
          </View>
        ))}
      </View>
    </View>
    <View style={styles.section}>
      <SectionHeaderBones />
      <View style={{ gap: spacing.sm + 4 }}>
        {repeat(3).map((i) => (
          <MerchantRowBones key={i} image={76} />
        ))}
      </View>
    </View>
  </Skeleton>
)

const SectionHeaderBones = () => (
  <View style={[styles.rowBetween, { marginBottom: spacing.sm + 2 }]}>
    <Bone width={140} height={16} />
    <Bone width={60} height={12} />
  </View>
)

/** Grilla de comercios en tres columnas (pantalla "Comercios"). */
export const MerchantGridSkeleton = ({ count = 9 }: { count?: number }) => (
  <Skeleton label="Cargando comercios">
    <View style={styles.grid}>
      {repeat(count).map((i) => (
        <View key={i} style={[styles.card, styles.gridCell]}>
          <Bone width={56} height={56} radius={radius.md} />
          <Bone width="80%" height={11} style={styles.mt8} />
          <Bone width="50%" height={9} style={styles.mt6} />
        </View>
      ))}
    </View>
  </Skeleton>
)

/** Ficha de un comercio: cabecera con foto y la carta en filas. */
export const MerchantDetailSkeleton = () => (
  <Skeleton label="Cargando la carta" style={styles.screen}>
    {/* Portada (240) y tarjeta del local montada encima (-64), como MerchantScreen. */}
    <Bone height={240} radius={0} />
    <View style={{ paddingHorizontal: spacing.margin, marginTop: -64 }}>
      <View style={[styles.card, { padding: spacing.md, borderRadius: radius.xl }]}>
        <View style={styles.row}>
          <Bone width={64} height={64} radius={radius.md} style={{ marginRight: 12 }} />
          <View style={styles.flex}>
            <Bone width="70%" height={20} />
            <Bone width="55%" height={12} style={styles.mt10} />
          </View>
        </View>
        <View style={[styles.row, styles.mt12, { gap: 8 }]}>
          <BonePill width={78} height={28} />
          <BonePill width={70} height={28} />
          <BonePill width={64} height={28} />
        </View>
      </View>
    </View>
    <View style={[styles.row, { gap: 8, paddingHorizontal: spacing.margin, paddingVertical: 10 }]}>
      <BonePill width={90} height={36} />
      <BonePill width={80} height={36} />
      <BonePill width={70} height={36} />
    </View>
    <View style={{ paddingHorizontal: spacing.margin, paddingTop: spacing.md }}>
      <Bone width={120} height={18} style={{ marginBottom: 12 }} />
      {repeat(4).map((i) => (
        <View key={i} style={[styles.card, styles.productRow, { padding: 12 }]}>
          <View style={styles.flex}>
            <Bone width="65%" height={14} />
            <Bone width="90%" height={10} style={styles.mt8} />
            <Bone width="70%" height={10} style={styles.mt8} />
            <Bone width={56} height={16} style={styles.mt10} />
          </View>
          <Bone width={104} height={104} radius={radius.md} style={{ marginLeft: 12 }} />
        </View>
      ))}
    </View>
  </Skeleton>
)

/** Filas de una categoría de Courier (`CategoryScreen`, debajo de la portada): foto de 84. */
export const MerchantCoverListSkeleton = ({ count = 4, style }: { count?: number; style?: StyleProp<ViewStyle> }) => (
  <Skeleton label="Cargando comercios" style={style}>
    <Bone width={130} height={11} style={{ marginTop: spacing.md, marginBottom: 8 }} />
    {repeat(count).map((i) => (
      <View key={i} style={[styles.card, styles.row, { padding: 10, marginBottom: 10 }]}>
        <Bone width={84} height={84} radius={radius.md} style={{ marginRight: 12 }} />
        <View style={styles.flex}>
          <Bone width="60%" height={15} />
          <Bone width="80%" height={10} style={styles.mt8} />
          <Bone width="55%" height={10} style={styles.mt10} />
        </View>
      </View>
    ))}
  </Skeleton>
)

/** Ficha de un producto: foto grande, nombre, precio y opciones. */
export const ProductDetailSkeleton = () => (
  <Skeleton label="Cargando el producto" style={[styles.screen, { padding: spacing.margin }]}>
    <Bone height={200} radius={radius.xl} />
    <Bone width="70%" height={22} style={styles.mt16} />
    <Bone width="95%" height={12} style={styles.mt10} />
    <Bone width="80%" height={12} style={styles.mt8} />
    <Bone width={80} height={20} style={styles.mt16} />
    {repeat(3).map((i) => (
      <View key={i} style={[styles.card, styles.optionRow]}>
        <Bone width="50%" height={13} />
        <BoneCircle size={22} />
      </View>
    ))}
  </Skeleton>
)

/** Tarjetas de promoción a lo ancho. */
export const PromoListSkeleton = ({ count = 3, style }: { count?: number; style?: StyleProp<ViewStyle> }) => (
  <Skeleton label="Cargando promociones" style={style}>
    <View style={{ gap: spacing.md }}>
      {repeat(count).map((i) => (
        <Bone key={i} height={140} radius={radius.xl} />
      ))}
    </View>
  </Skeleton>
)

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  mt6: { marginTop: 6 },
  mt8: { marginTop: 8 },
  mt10: { marginTop: 10 },
  mt12: { marginTop: 12 },
  mt16: { marginTop: 16 },
  mr12: { marginRight: 12 },
  mlAuto: { marginLeft: 'auto' },
  mr16: { marginRight: spacing.md },
  screen: { flex: 1, backgroundColor: Colors.background },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  orderCard: {
    padding: spacing.md,
    paddingLeft: spacing.md + 6,
    marginBottom: 12,
    overflow: 'hidden',
  },
  courierOrderCard: {
    padding: spacing.md,
    marginBottom: 12,
  },
  compactCard: {
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingRight: spacing.md - 2,
    paddingLeft: spacing.md + 4,
    marginBottom: 10,
    overflow: 'hidden',
  },
  franja: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 5,
    backgroundColor: Colors.skeleton,
  },
  merchantRow: {
    borderRadius: radius.xl,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  listRow: {
    padding: spacing.md,
    marginBottom: spacing.sm + 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  section: {
    paddingHorizontal: spacing.margin,
    marginTop: spacing.lg,
  },
  featured: {
    width: 140,
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: spacing.margin - 4,
    gap: spacing.sm,
  },
  gridCell: {
    width: '31%',
    padding: spacing.sm + 2,
    alignItems: 'center',
  },
  merchantHeader: {
    margin: spacing.margin,
    borderRadius: radius.xl,
    padding: spacing.lg,
    flexDirection: 'row',
  },
  productRow: {
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  optionRow: {
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm + 4,
  },
})
