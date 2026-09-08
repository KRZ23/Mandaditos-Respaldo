/**
 * Ciclo 60: Store para suscripciones de turnos.
 */

import { create } from 'zustand'
import { apiService } from '../services'

export type ShiftType = 'MORNING' | 'NIGHT' | 'BOTH'

interface ShiftConfig {
  type: ShiftType
  label: string
  hours: string
  price: number
  description: string
  isCurrent: boolean
}

interface ActiveSubscription {
  id: string
  shiftType: ShiftType
  paidAmount: number
  startsAt: string
  endsAt: string
  coversCurrentShift: boolean
}

interface ShiftState {
  currentShift: ShiftType | null
  config: ShiftConfig[]
  activeSubscription: ActiveSubscription | null
  pendingSubscription: ActiveSubscription | null
  hasActiveSubscription: boolean
  canGoOnline: boolean
  isLoading: boolean

  fetchConfig: () => Promise<void>
  fetchActive: () => Promise<void>
}

export const useShiftStore = create<ShiftState>((set) => ({
  currentShift: null,
  config: [],
  activeSubscription: null,
  pendingSubscription: null,
  hasActiveSubscription: false,
  canGoOnline: false,
  isLoading: false,

  fetchConfig: async () => {
    try {
      const res = await apiService.get<{ shifts: ShiftConfig[]; currentShift: ShiftType }>('/driver/shifts/config')
      set({
        config: res.shifts,
        currentShift: res.currentShift,
      })
    } catch {
      // Silenciar: no es crítico
    }
  },

  fetchActive: async () => {
    set({ isLoading: true })
    try {
      const res = await apiService.get<{
        hasActiveSubscription: boolean
        canGoOnline: boolean
        currentShift: ShiftType
        subscription: ActiveSubscription | null
        pendingSubscription: ActiveSubscription | null
      }>('/driver/shifts/active')
      set({
        hasActiveSubscription: res.hasActiveSubscription,
        canGoOnline: res.canGoOnline,
        activeSubscription: res.subscription,
        pendingSubscription: res.pendingSubscription,
        currentShift: res.currentShift,
        isLoading: false,
      })
    } catch {
      set({
        hasActiveSubscription: false,
        canGoOnline: false,
        activeSubscription: null,
        pendingSubscription: null,
        isLoading: false,
      })
    }
  },
}))
