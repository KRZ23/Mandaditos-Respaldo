import type { NavigatorScreenParams } from '@react-navigation/native'
import type { CompositeNavigationProp as CNP } from '@react-navigation/native'
import type { MaterialTopTabNavigationProp } from '@react-navigation/material-top-tabs'
import type { DrawerNavigationProp } from '@react-navigation/drawer'

export type RootStackParamList = {
  Splash: undefined
  AuthStack: NavigatorScreenParams<AuthStackParamList> | undefined
  ClientTabs: NavigatorScreenParams<ClientTabParamList> | undefined
  /** Módulo Courier: marketplace de comida y tiendas */
  CourierModule: NavigatorScreenParams<CourierStackParamList> | undefined
  DriverTabs: NavigatorScreenParams<DriverDrawerParamList> | undefined
  /** Ciclo 39: el panel. Solo para PLATFORM_ADMIN. */
  AdminTabs: NavigatorScreenParams<AdminDrawerParamList> | undefined
  /** Panel del comercio: cocina y estado del local. Solo para MERCHANT. */
  MerchantDashboard: undefined
  Chat: { orderId: string; counterpartName?: string }
  /** Ciclo 34: perfil público de un repartidor. Lo ven cliente y repartidor. */
  DriverProfile: { driverId: string }
  /** Ciclo 39: mis papeles. Solo repartidores. */
  MisDocumentos: undefined
}

/** Módulo Courier: marketplace de comida y tiendas */
export type CourierStackParamList = {
  CourierHome: undefined
  Comercios: undefined
  CourierOrders: undefined
  Promotions: undefined
  Category: { type: string }
  Merchant: { id: string }
  Product: { merchantId: string; productId: string }
  Cart: undefined
  Checkout: undefined
  OrderSuccess: { orderId: string }
  CourierTracking: { orderId: string }
}

export type AuthStackParamList = {
  Login: undefined
  Register: undefined
  ForgotPassword: undefined
  ResetPassword: { token?: string } | undefined
}

/** Drawer navigator: Main (tabs swipeables) + Tracking (oculto). */
export type ClientTabParamList = {
  Main: NavigatorScreenParams<ClientScreensParamList>
  Tracking: { orderId?: string } | undefined
}

/** Las tres pantallas swipeables dentro de Main. */
export type ClientScreensParamList = {
  Home: undefined
  MyErrands: undefined
  Profile: undefined
}

/** Navegación compuesta para pantallas dentro de las tabs client.
 *  Puede navegar a rutas de tabs (Home/MyErrands/Profile), drawer (Tracking)
 *  y root stack (Chat, DriverProfile, CourierModule). */
export type ClientScreenNav = CNP<
  MaterialTopTabNavigationProp<ClientScreensParamList>,
  DrawerNavigationProp<ClientTabParamList>
>

/** Drawer navigator: Main (tabs swipeables). Sidebar + logout. */
export type DriverDrawerParamList = {
  Main: NavigatorScreenParams<DriverScreensParamList>
}

/** Las cinco pantallas swipeables dentro de Main (driver). */
export type DriverScreensParamList = {
  Home: undefined
  ActiveDelivery: undefined
  Earnings: undefined
  ShiftSubscription: undefined
  Profile: undefined
}

/** Navegación compuesta para pantallas dentro de las tabs driver. */
export type DriverScreenNav = CNP<
  MaterialTopTabNavigationProp<DriverScreensParamList>,
  DrawerNavigationProp<DriverDrawerParamList>
>

/** Drawer navigator: Main (tabs swipeables). Sidebar + logout. */
export type AdminDrawerParamList = {
  Main: NavigatorScreenParams<AdminScreensParamList>
}

/** Las seis pantallas swipeables dentro de Main (admin). */
export type AdminScreensParamList = {
  Resumen: undefined
  Mandados: undefined
  Personas: undefined
  Documentos: undefined
  Turnos: undefined
  Comercios: undefined
}
