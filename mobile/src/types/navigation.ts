import type { NavigatorScreenParams } from '@react-navigation/native'

export type RootStackParamList = {
  Splash: undefined
  AuthStack: NavigatorScreenParams<AuthStackParamList> | undefined
  /** Selector de módulo: Mandados o Courier */
  ModuleSelector: undefined
  ClientTabs: NavigatorScreenParams<ClientTabParamList> | undefined
  /** Módulo Courier: marketplace de comida y tiendas */
  CourierModule: NavigatorScreenParams<CourierStackParamList> | undefined
  DriverTabs: NavigatorScreenParams<DriverTabParamList> | undefined
  /** Ciclo 39: el panel. Solo para PLATFORM_ADMIN. */
  AdminTabs: NavigatorScreenParams<AdminTabParamList> | undefined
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
  Category: { type: string }
  Merchant: { id: string }
  Product: { merchantId: string; productId: string }
  Cart: undefined
  Checkout: undefined
  OrderSuccess: { orderId: string }
}

export type AuthStackParamList = {
  Login: undefined
  Register: undefined
  ForgotPassword: undefined
  ResetPassword: { token?: string } | undefined
}

export type ClientTabParamList = {
  /** Mapa a pantalla completa: es donde se pide un mandado. */
  Home: undefined
  MyErrands: undefined
  Tracking: { orderId?: string } | undefined
  Profile: undefined
}

export type DriverTabParamList = {
  Home: undefined
  ActiveDelivery: undefined
  Earnings: undefined
  Profile: undefined
}

/** Ciclo 39: las cuatro pestañas del panel de administración. */
export type AdminTabParamList = {
  Resumen: undefined
  Mandados: undefined
  Personas: undefined
  Documentos: undefined
}
