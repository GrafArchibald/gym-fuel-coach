import UIKit
import WebKit
import Capacitor

private class AppIconMessageHandler: NSObject, WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let requested = (message.body as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let targetName: String? = requested.isEmpty ? nil : requested
        DispatchQueue.main.async {
            guard UIApplication.shared.supportsAlternateIcons else { return }
            if UIApplication.shared.alternateIconName == targetName { return }
            UIApplication.shared.setAlternateIconName(targetName) { _ in }
        }
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    private let iconHandler = AppIconMessageHandler()
    private var iconBridgeAttached = false

    private func attachIconBridgeIfNeeded() {
        guard !iconBridgeAttached else { return }
        if let vc = self.window?.rootViewController as? CAPBridgeViewController,
           let webView = vc.webView {
            webView.configuration.userContentController.add(iconHandler, name: "setAppIcon")
            iconBridgeAttached = true
        }
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
            self.attachIconBridgeIfNeeded()
        }
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {}
    func applicationDidEnterBackground(_ application: UIApplication) {}
    func applicationWillEnterForeground(_ application: UIApplication) {}

    func applicationDidBecomeActive(_ application: UIApplication) {
        attachIconBridgeIfNeeded()
    }

    func applicationWillTerminate(_ application: UIApplication) {}

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}
