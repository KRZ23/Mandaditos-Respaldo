import { ApiService } from './api'
import { AuthService } from './authService'
import { OrderService } from './orderService'
import { GpsService } from './gpsService'
import { mapsService } from './maps'

export const API_BASE_URL = __DEV__ ? 'http://192.168.1.8:3000' : 'https://api.mandaditos.pe'

export const apiService = new ApiService({ baseURL: API_BASE_URL })
export const authService = new AuthService(apiService)
export const orderService = new OrderService(apiService)
export const gpsService = new GpsService(apiService)
export { mapsService }
export type { IMapsService, RouteInfo, AddressResult } from './maps'
