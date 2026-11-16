import { API_BASE_URL } from '../config/api'
import { MerchantChatService } from './merchantChatService'
import { ApiService } from './api'
import { AuthService } from './authService'
import { OrderService } from './orderService'
import { BidService } from './bidService'
import { GpsService } from './gpsService'
import { ChatService } from './chatService'
import { DriverService } from './driverService'
import { AdminService } from './adminService'
import { MerchantService } from './merchantService'
import { ProfilePhotoService } from './profilePhotoService'
import { PricingService } from './pricingService'
import { mapsService } from './maps'
import { NotificationPrefsService } from './notificationPrefsService'

export const apiService = new ApiService({ baseURL: API_BASE_URL })
export const authService = new AuthService(apiService)
export const orderService = new OrderService(apiService)
// Plan 100: chat con el local y estado del reembolso.
export const merchantChatService = new MerchantChatService(apiService)
export const bidService = new BidService(apiService)
export const gpsService = new GpsService(apiService)
export const chatService = new ChatService(apiService)
export const driverService = new DriverService(apiService)
// Ciclo 39. Va acá como todos: crear una `ApiService` aparte fue lo que rompió
// el arranque —el constructor pide `{ baseURL }` y recibía la cadena suelta—.
export const adminService = new AdminService(apiService)
export const merchantService = new MerchantService(apiService)
export const profilePhotoService = new ProfilePhotoService(apiService)
export const pricingService = new PricingService(apiService)
export const notificationPrefsService = new NotificationPrefsService(apiService)
export { API_BASE_URL, mapsService }
export { profilePhotoUrl, archivoLocalDeFoto } from './profilePhotoService'
export { estadoDeOferta, porKm } from './pricingService'
export type { BandaDeTarifa, EstadoDeOferta } from './pricingService'
export type { Bid, AcceptBidResponse } from './bidService'
export type { IMapsService, RouteInfo, AddressResult } from './maps'
export type { DriverProfile, DriverStats } from './driverService'
export type {
  Merchant,
  MerchantListItem,
  MerchantMenu,
  MenuItem,
  MenuOption,
  MenuOptionGroup,
  MerchantPaymentMethod,
  CheckoutInput,
  CheckoutLineInput,
  CheckoutResult,
} from './merchantService'
