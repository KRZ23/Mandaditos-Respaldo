// ============================================================
// iOS: ciclo de vida por escenas (UIScene)
// ============================================================
// iOS 27 aborta al arrancar a toda app que no adopte escenas
// (`_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`), y la
// plantilla nativa de Expo SDK 56 no las trae. `ios/` se genera con prebuild y
// no está en git, así que el cambio vive acá:
//
// 1. Info.plist declara la escena y su delegado.
// 2. Copia `SceneDelegate.swift` al proyecto y lo agrega al target.
// 3. El AppDelegate deja de crear la ventana: eso pasa a hacerlo la escena.
//
// Al subir a Expo SDK 58 (que lo trae de fábrica con `ExpoAppSceneDelegate`)
// este plugin sobra y hay que quitarlo de app.json.

const fs = require('fs')
const path = require('path')
const {
  IOSConfig,
  withAppDelegate,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
} = require('expo/config-plugins')

const FILE = 'SceneDelegate.swift'
const MARKER = '// ios-scene-lifecycle: la ventana la crea SceneDelegate.'

const withSceneManifest = (config) =>
  withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    }
    return cfg
  })

const withSceneDelegateFile = (config) =>
  withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const projectName = IOSConfig.XcodeUtils.getProjectName(cfg.modRequest.projectRoot)
      const dest = path.join(cfg.modRequest.platformProjectRoot, projectName, FILE)
      fs.copyFileSync(path.join(__dirname, FILE), dest)
      return cfg
    },
  ])

const withSceneDelegateInProject = (config) =>
  withXcodeProject(config, (cfg) => {
    const project = cfg.modResults
    const projectName = IOSConfig.XcodeUtils.getProjectName(cfg.modRequest.projectRoot)
    const filepath = `${projectName}/${FILE}`
    if (!project.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: projectName, project })
    }
    return cfg
  })

// El bloque que la plantilla de SDK 56 pone en didFinishLaunching.
const WINDOW_BLOCK =
  /#if os\(iOS\) \|\| os\(tvOS\)\s*\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\s*\n\s*factory\.startReactNative\([\s\S]*?\)\s*\n#endif\s*\n/

const withoutAppDelegateWindow = (config) =>
  withAppDelegate(config, (cfg) => {
    const src = cfg.modResults.contents
    if (src.includes(MARKER)) return cfg
    if (!WINDOW_BLOCK.test(src)) {
      throw new Error(
        '[ios-scene-lifecycle] No encontré en AppDelegate.swift el bloque que crea la ventana. ' +
          '¿Cambió la plantilla de Expo? Revisa el plugin.',
      )
    }
    cfg.modResults.contents = src.replace(WINDOW_BLOCK, `    ${MARKER}\n\n`)
    return cfg
  })

module.exports = (config) =>
  withoutAppDelegateWindow(
    withSceneDelegateInProject(withSceneDelegateFile(withSceneManifest(config))),
  )
