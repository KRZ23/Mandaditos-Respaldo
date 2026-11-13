// Generado por plugins/ios-scene-lifecycle (no editar en ios/: prebuild lo pisa).
//
// iOS 27 corta al arrancar a toda app que no adopte el ciclo de vida por
// escenas. La plantilla de Expo SDK 56 no lo trae (llega en SDK 58, con
// `ExpoAppSceneDelegate`); esto es esa misma clase, adaptada a lo que SDK 56 y
// React Native 0.85 exponen.
//
// Con escenas UIKit deja de llamar al AppDelegate para la ventana, los enlaces
// y el ciclo de vida. Este delegado crea la ventana, arranca React Native en
// ella y le reenvía todo al AppDelegate, que ya sabe repartirlo a los módulos
// de Expo (`super`) y a `RCTLinkingManager`.

internal import Expo
import React
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate? {
    UIApplication.shared.delegate as? AppDelegate
  }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }
    guard let appDelegate, let factory = appDelegate.reactNativeFactory else {
      fatalError("SceneDelegate: el AppDelegate no creó el RCTReactNativeFactory en didFinishLaunching.")
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    // Hay código que busca la ventana en `UIApplication.shared.delegate?.window`
    // (expo-system-ui, por ejemplo).
    appDelegate.window = window

    // Con escenas, el enlace que ARRANCA la app llega en `connectionOptions` y
    // no en las launch options, que es de donde `Linking.getInitialURL()` lo
    // lee. Sin esto, abrir la app desde `mandaditos://reset?...` en frío
    // perdería el enlace.
    let webActivity = connectionOptions.userActivities.first {
      $0.activityType == NSUserActivityTypeBrowsingWeb
    }
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: Self.launchOptions(
        url: connectionOptions.urlContexts.first?.url,
        userActivity: webActivity
      )
    )

    // Los suscriptores de Expo también tienen que enterarse del enlace de arranque.
    connectionOptions.urlContexts.forEach { open($0) }
    connectionOptions.userActivities.forEach { continueActivity($0) }
  }

  func sceneDidDisconnect(_ scene: UIScene) {
    window = nil
  }

  // MARK: Ciclo de vida → AppDelegate (y de ahí a los suscriptores de Expo)

  func sceneDidBecomeActive(_ scene: UIScene) {
    appDelegate?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    appDelegate?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    appDelegate?.applicationWillEnterForeground(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    appDelegate?.applicationDidEnterBackground(UIApplication.shared)
  }

  // MARK: Enlaces con la app abierta

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    URLContexts.forEach { open($0) }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    continueActivity(userActivity)
  }

  func scene(_ scene: UIScene, didUpdate userActivity: NSUserActivity) {
    appDelegate?.application(UIApplication.shared, didUpdate: userActivity)
  }

  func scene(
    _ scene: UIScene,
    didFailToContinueUserActivityWithType userActivityType: String,
    error: Error
  ) {
    appDelegate?.application(
      UIApplication.shared,
      didFailToContinueUserActivityWithType: userActivityType,
      error: error
    )
  }

  // MARK: Reenvío

  /// El `application(_:open:options:)` del AppDelegate llama a `super` (Expo)
  /// y a `RCTLinkingManager` (el evento `url` de JS): una sola vía, sin duplicados.
  private func open(_ context: UIOpenURLContext) {
    var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
    if let sourceApplication = context.options.sourceApplication {
      options[.sourceApplication] = sourceApplication
    }
    if let annotation = context.options.annotation {
      options[.annotation] = annotation
    }
    options[.openInPlace] = context.options.openInPlace
    _ = appDelegate?.application(UIApplication.shared, open: context.url, options: options)
  }

  private func continueActivity(_ userActivity: NSUserActivity) {
    _ = appDelegate?.application(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in }
    )
  }

  /// Las launch options que `Linking.getInitialURL()` espera. Las claves van
  /// como cadenas porque los accesores de `UIApplication` están deprecados
  /// desde iOS 26, pero React Native las sigue leyendo con estos nombres.
  private static func launchOptions(
    url: URL?,
    userActivity: NSUserActivity?
  ) -> [UIApplication.LaunchOptionsKey: Any]? {
    var launchOptions: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let url {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsURLKey")] = url
    }
    if let userActivity {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsUserActivityDictionaryKey")] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": userActivity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": userActivity,
      ]
    }
    return launchOptions.isEmpty ? nil : launchOptions
  }
}
