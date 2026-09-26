import { useEffect, useRef } from 'react'
import type { ScrollView } from 'react-native'
import { Platform } from 'react-native'

type ScrollableNode = HTMLElement & { dataset: DOMStringMap }

function getScrollableNode(ref: React.RefObject<ScrollView | null>): ScrollableNode | null {
  const r = ref.current as unknown as {
    getScrollableNode?: () => HTMLElement | null
  } | null
  return (r?.getScrollableNode?.() as ScrollableNode | null) ?? null
}

/**
 * Drag-to-scroll con mouse para ScrollView horizontales en web.
 * Listeners DOM nativos: no interfiere con los gestos del ScrollView,
 * el touch queda nativo. Cursor grab/grabbing incluido.
 */
export function useDragToScroll() {
  const scrollRef = useRef<ScrollView | null>(null)

  useEffect(() => {
    // Solo en web
    if (Platform.OS !== 'web') return

    let node: ScrollableNode | null = null
    let attempts = 0

    const onMouseMove = (e: MouseEvent) => {
      if (!isDownRef.node || !isDownRef.down) return
      const delta = e.pageX - isDownRef.startX
      if (!isDownRef.moved && Math.abs(delta) > 3) isDownRef.moved = true
      isDownRef.node.scrollLeft = isDownRef.startLeft - delta
    }

    const endDrag = () => {
      if (!isDownRef.down) return
      isDownRef.down = false
      if (isDownRef.node) {
        isDownRef.node.style.cursor = 'grab'
        // Evitar click accidental tras un drag real
        if (isDownRef.moved) {
          const swallow = (ev: Event) => {
            ev.stopPropagation()
            ev.preventDefault()
          }
          window.addEventListener('click', swallow, { capture: true, once: true })
        }
      }
      isDownRef.node = null
    }

    const onMouseDown = function (this: HTMLElement, e: MouseEvent) {
      if (e.button !== 0) return
      isDownRef.down = true
      isDownRef.moved = false
      isDownRef.startX = e.pageX
      isDownRef.startLeft = this.scrollLeft
      isDownRef.node = this
      this.style.cursor = 'grabbing'
    }

    const isDownRef = {
      down: false,
      moved: false,
      startX: 0,
      startLeft: 0,
      node: null as HTMLElement | null,
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', endDrag)

    const attach = () => {
      node = getScrollableNode(scrollRef)
      if (node && !node.dataset.dragAttached) {
        node.dataset.dragAttached = '1'
        node.style.cursor = 'grab'
        node.style.userSelect = 'none'
        node.addEventListener('mousedown', onMouseDown)
        return true
      }
      return false
    }

    const retry = () => {
      if (attach()) return
      attempts += 1
      if (attempts < 10) requestAnimationFrame(retry)
    }
    requestAnimationFrame(retry)

    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', endDrag)
      if (node) {
        node.removeEventListener('mousedown', onMouseDown)
        delete node.dataset.dragAttached
      }
    }
  }, [])

  return { scrollRef }
}
