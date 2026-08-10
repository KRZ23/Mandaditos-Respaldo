import { ApiService } from './api'
import { AuthService } from './authService'
import { OrderService } from './orderService'
import { BidService } from './bidService'
import { GpsService } from './gpsService'
import { ChatService } from './chatService'
import { DriverService } from './driverService'
import { AdminService } from './adminService'
import { mapsService } from './maps'

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://192.168.1.8:3000'

export const apiService = new ApiService({ baseURL: API_BASE_URL })
export const authService = new AuthService(apiService)
export const orderService = new OrderService(apiService)
export const bidService = new BidService(apiService)
export const gpsService = new GpsService(apiService)
export const chatService = new ChatService(apiService)
export const driverService = new DriverService(apiService)
// Ciclo 39. Va acá como todos: crear una `ApiService` aparte fue lo que rompió
// el arranque —el constructor pide `{ baseURL }` y recibía la cadena suelta—.
export const adminService = new AdminService(apiService)
export { mapsService }
export type { Bid, AcceptBidResponse } from './bidService'
export type { IMapsService, RouteInfo, AddressResult } from './maps'
export type { DriverProfile, DriverStats } from './driverService'
