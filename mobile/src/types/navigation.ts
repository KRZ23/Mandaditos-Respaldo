import type { NavigatorScreenParams } from '@react-navigation/native'
import type { CompositeNavigationProp as CNP } from '@react-navigation/native'
import type { MaterialTopTabNavigationProp } from '@react-navigation/material-top-tabs'
import type { DrawerNavigationProp } from '@react-navigation/drawer'

export type RootStackParamList = {
  Splash: undefined
  AuthStack: NavigatorScreenParams<AuthStackParamList> | undefined
  /** Pantalla de carga entre el login (o la verificación del registro) y el mapa. */
  PostAuthLoading: undefined
  ClientTabs: NavigatorScreenParams<ClientTabParamList> | undefined
  /**
   * Módulo Courier: marketplace de comida y tiendas.
   *
   * Ciclo 69: los params son los del **drawer**, no los del stack. Estaba
   * tipado con `CourierStackParamList` y no era cierto: la ruta que existe acá
   * es `Main`, y navegar con `{ screen: 'CourierTracking' }` no coincidía con
   * nada — el drawer caía en su pantalla inicial. Por eso tocar la
   * notificación de "tu pedido está listo" no llevaba al seguimiento.
   */
  CourierModule: NavigatorScreenParams<CourierDrawerParamList> | undefined
  DriverTabs: NavigatorScreenParams<DriverDrawerParamList> | undefined
  /** Ciclo 39: el panel. Solo para PLATFORM_ADMIN. */
  AdminTabs: NavigatorScreenParams<AdminDrawerParamList> | undefined
  /** Panel del comercio: cocina y estado del local. Solo para MERCHANT. */
  MerchantDashboard: undefined
  Chat: { orderId: string; counterpartName?: string }
  /** Plan 100: chat con el local de un pedido de comida (no E2EE). */
  ChatLocal: { orderId: string }
  /** Ciclo 34: perfil público de un repartidor. Lo ven cliente y repartidor. */
  DriverProfile: { driverId: string }
  /** Ciclo 39: mis papeles. Solo repartidores. */
  MisDocumentos: undefined
  /** 2026-11-12: un mandado del historial del repartidor. */
  DriverHistoryDetail: { orderId: string }
}

/** Módulo Courier: marketplace de comida y tiendas */
export type CourierStackParamList = {
  CourierHome: undefined
  Comercios: undefined
  CourierOrders: undefined
  Promotions: undefined
  Category: { type: string }
  /** Plan 84: `listId` abre esa carta del local; sin él, como antes. */
  Merchant: { id: string; promotionId?: string; listId?: string }
  Product: { merchantId: string; productId: string; promotionId?: string; listId?: string }
  Cart: undefined
  CourierDelivery: { orderId: string }
  Checkout: undefined
  /**
   * `pagado` distingue el pedido cobrado del que llegó acá con el cobro
   * cancelado (ciclo 75): las dos rutas terminan en esta pantalla, y solo una
   * merece el sonido de pago.
   */
  OrderSuccess: { orderId: string; pagado?: boolean }
  CourierTracking: { orderId: string }
  /** Ciclo 81: pagar (o cancelar) un pedido que quedó sin pagar. */
  CourierPayment: { orderId: string }
  /** El mismo Perfil de Mandados: la cuenta es una sola. */
  Profile: undefined
}

export type AuthStackParamList = {
  Login: undefined
  Register: undefined
  ForgotPassword: undefined
  /** Ciclo 85: `bienvenida` = invitación de repartidor; la pantalla dice "Confirma tu cuenta". */
  ResetPassword: { token?: string; bienvenida?: boolean } | undefined
  /** Ciclo 76: el código que llegó al correo al registrarse o al entrar sin verificar. */
  VerifyEmail: { email: string; retryAfter: number }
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
/** Lo único que cuelga del drawer de Courier es el stack entero. */
export type CourierDrawerParamList = {
  Main: NavigatorScreenParams<CourierStackParamList> | undefined
}

export type DriverDrawerParamList = {
  Main: NavigatorScreenParams<DriverScreensParamList>
}

/** Las cinco pantallas swipeables dentro de Main (driver). */
export type DriverScreensParamList = {
  Home: undefined
  ActiveDelivery: undefined
  Earnings: undefined
  History: undefined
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

/** Las pantallas swipeables dentro de Main (admin). */
export type AdminScreensParamList = {
  Resumen: undefined
  /** Ciclo 86: cuánto ganó cada repartidor, cada comercio y la plataforma. */
  Finanzas: undefined
  Mandados: undefined
  Personas: undefined
  Documentos: undefined
  Turnos: undefined
  Comercios: undefined
  /** Ciclo 79: reportes hechos desde el chat. */
  Reportes: undefined
  /** Ciclo 81: reembolsos de comida; los fallidos se reintentan acá. */
  Reembolsos: undefined
  /** 2026-11-30: interruptores de la plataforma (Courier abierto o no). */
  Ajustes: undefined
}
