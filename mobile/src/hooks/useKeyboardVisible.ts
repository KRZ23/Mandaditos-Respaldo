import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/**
 * Si el teclado está abierto (ciclo 88).
 *
 * Lo necesita lo que va pegado al borde inferior y suma el inset de la barra
 * del sistema: con el teclado arriba esa barra queda tapada, y el inset deja un
 * hueco entre el campo y el teclado (34 px en iPhone, 48 en un Android de tres
 * botones).
 *
 * iOS avisa ANTES de animar (`Will`), así el hueco se cierra a la par del
 * teclado; Android solo emite los `Did`.
 */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const mostrar = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const ocultar = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const subs = [
      Keyboard.addListener(mostrar, () => setVisible(true)),
      Keyboard.addListener(ocultar, () => setVisible(false)),
    ]
    return () => subs.forEach((s) => s.remove())
  }, [])
  return visible
}
