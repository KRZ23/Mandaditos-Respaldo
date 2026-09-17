import React, { useEffect, useMemo, useState } from 'react'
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
import { adminService } from '../../services'
import { Colors, tint } from '../../theme/colors'
import { typography, radius, spacing, clayShadow } from '../../theme/claymorphism'
import type { AdminUser } from '../../types/admin'

interface DriverPickerProps {
  /** Id elegido, o el texto crudo si se pegó un id que no está en la lista. */
  value: string
  onChange: (driverId: string) => void
}

/** Cuántas sugerencias se pintan. Más que esto ya no se leen, se barren. */
const MAX_SUGERENCIAS = 6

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

/**
 * Elige un repartidor por nombre, con sugerencias mientras se escribe.
 *
 * El campo aceptaba solo el id, que además no se podía escribir: era un
 * `View` con un `Text` adentro, no un `TextInput`. Nadie recuerda un id de 36
 * caracteres, así que la búsqueda va por nombre; pegar el id sigue
 * funcionando, para quien lo tenga a mano desde otra pantalla.
 */
export const DriverPicker = ({ value, onChange }: DriverPickerProps) => {
  const [drivers, setDrivers] = useState<AdminUser[]>([])
  const [cargando, setCargando] = useState(true)
  const [fallo, setFallo] = useState(false)
  const [texto, setTexto] = useState('')
  const [elegido, setElegido] = useState<AdminUser | null>(null)

  const cargar = React.useCallback(async () => {
    setCargando(true)
    setFallo(false)
    try {
      setDrivers(await adminService.users({ role: 'DRIVER' }))
    } catch {
      setFallo(true)
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    cargar()
  }, [cargar])

  // Se filtra en memoria: la lista viene acotada del servidor y así la
  // sugerencia aparece con la tecla, sin una petición por pulsación.
  const sugerencias = useMemo(() => {
    const q = normalizar(texto.trim())
    if (q.length < 2 || elegido) return []
    return drivers
      .filter((d) => {
        const nombre = normalizar(nombreCompleto(d))
        return nombre.includes(q) || normalizar(d.email).includes(q) || d.id.startsWith(q)
      })
      .slice(0, MAX_SUGERENCIAS)
  }, [drivers, texto, elegido])

  const elegir = (d: AdminUser) => {
    setElegido(d)
    setTexto(nombreCompleto(d))
    onChange(d.id)
  }

  const limpiar = () => {
    setElegido(null)
    setTexto('')
    onChange('')
  }

  const escribir = (t: string) => {
    setTexto(t)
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
          placeholder="Nombre del repartidor o id"
          placeholderTextColor={Colors.textDisabled}
          autoCapitalize="words"
          autoCorrect={false}
          editable={!cargando}
          accessibilityLabel="Buscar repartidor por nombre o id"
        />
        {cargando && <ActivityIndicator size="small" color={Colors.primary} />}
        {!cargando && texto.length > 0 && (
          <TouchableOpacity
            onPress={limpiar}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Borrar búsqueda"
          >
            <Ionicons name="close-circle" size={18} color={Colors.textDisabled} />
          </TouchableOpacity>
        )}
      </View>

      {fallo && (
        <TouchableOpacity style={styles.aviso} onPress={cargar}>
          <Ionicons name="refresh-outline" size={16} color={Colors.error} />
          <Text style={[styles.avisoTexto, { color: Colors.error }]}>
            No pudimos cargar los repartidores. Tocá para reintentar.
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

      {sugerencias.length > 0 && (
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
      {!cargando && !fallo && !elegido && !idPegado && texto.trim().length >= 2 && sugerencias.length === 0 && (
        <Text style={styles.vacio}>Ningún repartidor coincide con "{texto.trim()}".</Text>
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
    fontWeight: '700',
    color: Colors.warning,
  },
  vacio: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: spacing.sm,
  },
})
