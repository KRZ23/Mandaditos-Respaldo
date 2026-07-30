import type { NavigatorScreenParams } from '@react-navigation/native'

export type RootStackParamList = {
  Splash: undefined
  AuthStack: undefined
  ClientTabs: NavigatorScreenParams<ClientTabParamList> | undefined
  DriverTabs: undefined
  Payment: undefined
}

export type AuthStackParamList = {
  Login: undefined
  Register: undefined
}

export type ClientTabParamList = {
  Home: undefined
  CreateErrand: undefined
  Tracking: { orderId?: string } | undefined
  Profile: undefined
}

export type DriverTabParamList = {
  Home: undefined
  ActiveDelivery: undefined
  Earnings: undefined
  Profile: undefined
}
