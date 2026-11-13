import { API_BASE_URL } from '../config/api'

/** El catálogo puede entregar un nombre de archivo o una URL completa. */
export function merchantImageUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  if (/^https?:\/\//i.test(value)) return value
  if (/^merchant_[0-9a-f]{32}\.(jpg|png|webp)$/.test(value)) return `${API_BASE_URL}/merchant-images/${value}`
  return undefined
}
