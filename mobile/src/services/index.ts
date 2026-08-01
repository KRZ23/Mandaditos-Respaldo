import { ApiService } from './api'
import { AuthService } from './authService'
import { OrderService } from './orderService'
import { GpsService } from './gpsService'
import { ChatService } from './chatService'
import { mapsService } from './maps'

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://192.168.1.8:3000'

export const apiService = new ApiService({ baseURL: API_BASE_URL })
export const authService = new AuthService(apiService)
export const orderService = new OrderService(apiService)
export const gpsService = new GpsService(apiService)
export const chatService = new ChatService(apiService)
export { mapsService }
export type { IMapsService, RouteInfo, AddressResult } from './maps'
