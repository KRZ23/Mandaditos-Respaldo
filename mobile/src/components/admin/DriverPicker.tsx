import React, { useMemo, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors, tint } from '../../theme/colors'
import { typography, radius, spacing, clayShadow } from '../../theme/claymorphism'
import type { AdminUser } from '../../types/admin'

interface DriverPickerProps {
  /** Id elegido, o el texto crudo si se pegó un id que no está en la lista. */
  value: string
  onChange: (driverId: string) => void
  /** Los repartidores los carga la pantalla, que los precarga al enfocarse. */
  drivers: AdminUser[]
  cargando: boolean
  fallo: boolean
  recargar: () => void
}

/** Tope de filas en el desplegable; la lista se desplaza dentro de su alto. */
const MAX_SUGERENCIAS = 50

/** Un id de Postgres tiene 36 caracteres con guiones. */
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Quita tildes y pasa a minúsculas: "Martín" encuentra a "martin". */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

function nombreCompleto(u: AdminUser): string {
  return `${u.first_name} ${u.last_name}`.trim()
}

/** Activos primero (los únicos a los que se puede dar turno sin más), luego por nombre. */
function ordenar(a: AdminUser, b: AdminUser): number {
  const activo = (u: AdminUser) => (u.account_status === 'ACTIVE' ? 0 : 1)
  return activo(a) - activo(b) || nombreCompleto(a).localeCompare(nombreCompleto(b), 'es')
}

/** Solo los dígitos: "999 111 222" encuentra a "999111222". */
const digitos = (t: string) => t.replace(/\D/g, '')

/**
 * Elige un repartidor por nombre, con sugerencias mientras se escribe.
 *
 * El campo aceptaba solo el id, que además no se podía escribir: era un
 * `View` con un `Text` adentro, no un `TextInput`. Nadie recuerda un id de 36
 * caracteres, así que la búsqueda va por nombre; pegar el id sigue
 * funcionando, para quien lo tenga a mano desde otra pantalla.
 *
 * 2026-12-01: es un desplegable. Al tocar la barra aparecen todos los
 * repartidores (activos primero) y escribir los filtra desde la primera letra,
 * también por celular y placa. Antes no salía nada hasta escribir dos letras y
 * parecía que el repartidor no existía.
 */
export const DriverPicker = ({
  value,
  onChange,
  drivers,
  cargando,
  fallo,
  recargar,
}: DriverPickerProps) => {
  const [texto, setTexto] = useState('')
  const [elegido, setElegido] = useState<AdminUser | null>(null)
  const [abierto, setAbierto] = useState(false)

  // Se filtra en memoria: la lista viene acotada del servidor y así la
  // sugerencia aparece con la tecla, sin una petición por pulsación.
  const sugerencias = useMemo(() => {
    if (elegido) return []
    const q = normalizar(texto.trim())
    const qDigitos = digitos(q)
    const lista = q
      ? drivers.filter((d) => {
          const nombre = normalizar(nombreCompleto(d))
          return (
            nombre.includes(q) ||
            normalizar(d.email).includes(q) ||
            d.id.startsWith(q) ||
            (d.vehicle_plate ? normalizar(d.vehicle_plate).replace(/[\s-]/g, '').includes(q.replace(/[\s-]/g, '')) : false) ||
            (qDigitos.length >= 3 && d.phone ? digitos(d.phone).includes(qDigitos) : false)
          )
        })
      : drivers
    return [...lista].sort(ordenar).slice(0, MAX_SUGERENCIAS)
  }, [drivers, texto, elegido])

  const elegir = (d: AdminUser) => {
    setElegido(d)
    setTexto(nombreCompleto(d))
    setAbierto(false)
    onChange(d.id)
  }

  const limpiar = () => {
    setElegido(null)
    setTexto('')
    setAbierto(true)
    onChange('')
  }

  const escribir = (t: string) => {
    setTexto(t)
    setAbierto(true)
    if (elegido) setElegido(null)
    // Pegar un id completo vale como selección aunque no esté en la lista:
    // puede ser un repartidor fuera de los primeros 200.
    onChange(RE_UUID.test(t.trim()) ? t.trim() : '')
  }

  const idPegado = !elegido && RE_UUID.test(texto.trim())

  return (
    <View>
      <View style={styles.inputRow}>
        <Ionicons name="search-outline" size={18} color={Colors.textSecondary} />
        <TextInput
          style={styles.input}
          value={texto}
          onChangeText={escribir}
          onFocus={() => setAbierto(true)}
          placeholder="Nombre, celular o placa"
          placeholderTextColor={Colors.textDisabled}
          autoCapitalize="words"
          autoCorrect={false}
          accessibilityLabel="Buscar repartidor por nombre, celular, placa o id"
        />
        {cargando && <ActivityIndicator size="small" color={Colors.primary} />}
        {texto.length > 0 && (
          <TouchableOpacity
            onPress={limpiar}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Borrar búsqueda"
          >
            <Ionicons name="close-circle" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
        )}
        {!elegido && (
          <TouchableOpacity
            onPress={() => setAbierto((a) => !a)}
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={abierto ? 'Ocultar repartidores' : 'Ver todos los repartidores'}
          >
            <Ionicons name={abierto ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {fallo && (
        <TouchableOpacity accessibilityRole="button" style={styles.aviso} onPress={recargar}>
          <Ionicons name="refresh-outline" size={16} color={Colors.error} />
          <Text style={[styles.avisoTexto, { color: Colors.errorText }]}>
            No pudimos cargar los repartidores. Toca para reintentar.
          </Text>
        </TouchableOpacity>
      )}

      {/* Quién quedó elegido, dicho con todas las letras. */}
      {elegido && (
        <View style={styles.elegido}>
          <Ionicons name="person-circle-outline" size={20} color={Colors.primary} />
          <View style={styles.elegidoTexto}>
            <Text style={styles.elegidoNombre}>{nombreCompleto(elegido)}</Text>
            <Text style={styles.elegidoDato}>{elegido.email}</Text>
          </View>
          {elegido.account_status !== 'ACTIVE' && (
            <View style={styles.chipAviso}>
              <Text style={styles.chipAvisoTexto}>
                {elegido.account_status === 'SUSPENDED' ? 'Suspendido' : 'En revisión'}
              </Text>
            </View>
          )}
        </View>
      )}

      {idPegado && (
        <View style={styles.elegido}>
          <Ionicons name="key-outline" size={20} color={Colors.textSecondary} />
          <Text style={styles.elegidoDato}>Se usará el id pegado.</Text>
        </View>
      )}

      {abierto && cargando && sugerencias.length === 0 && (
        <Text style={styles.vacio}>Cargando repartidores…</Text>
      )}

      {abierto && sugerencias.length > 0 && (
        <ScrollView style={styles.lista} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {sugerencias.map((d) => (
            <TouchableOpacity
              key={d.id}
              style={styles.sugerencia}
              onPress={() => elegir(d)}
              accessibilityRole="button"
              accessibilityLabel={`Elegir a ${nombreCompleto(d)}`}
            >
              <View style={styles.sugerenciaTexto}>
                <Text style={styles.sugerenciaNombre}>{nombreCompleto(d)}</Text>
                <Text style={styles.sugerenciaDato} numberOfLines={1}>
                  {d.email}
                  {d.vehicle_plate ? ` · ${d.vehicle_plate}` : ''}
                </Text>
              </View>
              {d.account_status !== 'ACTIVE' && (
                <View style={styles.chipAviso}>
                  <Text style={styles.chipAvisoTexto}>
                    {d.account_status === 'SUSPENDED' ? 'Suspendido' : 'Revisión'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Decir que no hay nada es mejor que no decir nada. */}
      {abierto && !cargando && !fallo && !elegido && !idPegado && sugerencias.length === 0 && (
        <Text style={styles.vacio}>
          {texto.trim() ? `Ningún repartidor coincide con "${texto.trim()}".` : 'Todavía no hay repartidores.'}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: spacing.md,
  },
  input: {
    ...typography.body,
    flex: 1,
    paddingVertical: 12,
    color: Colors.textPrimary,
  },
  aviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  avisoTexto: {
    ...typography.small,
    flex: 1,
  },
  elegido: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: tint(Colors.primary, 0.08, Colors.background),
  },
  elegidoTexto: {
    flex: 1,
  },
  elegidoNombre: {
    ...typography.bodyBold,
    fontSize: 14,
  },
  elegidoDato: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  lista: {
    maxHeight: 220,
    marginTop: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  sugerencia: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  sugerenciaTexto: {
    flex: 1,
  },
  sugerenciaNombre: {
    ...typography.bodyBold,
    fontSize: 14,
  },
  sugerenciaDato: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  chipAviso: {
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: Colors.warningBg,
  },
  chipAvisoTexto: {
    ...typography.small,
    fontSize: 10,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.warningText,
  },
  vacio: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: spacing.sm,
  },
})
