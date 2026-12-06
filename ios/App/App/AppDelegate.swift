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

private class ShareFileMessageHandler: NSObject, WKScriptMessageHandler {
    weak var window: UIWindow?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let content = body["content"] as? String else { return }
        let rawName = (body["filename"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let leaf = URL(fileURLWithPath: rawName).lastPathComponent
        let safeName = (leaf.isEmpty || leaf == "/" || leaf == ".") ? "unit88_widget.json" : leaf
        let fileURL = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)

        do {
            try content.write(to: fileURL, atomically: true, encoding: .utf8)
        } catch {
            return
        }

        DispatchQueue.main.async {
            let sceneRoot = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap { $0.windows }
                .first(where: { $0.isKeyWindow })?.rootViewController
            var topVC = self.window?.rootViewController ?? sceneRoot
            while let presented = topVC?.presentedViewController {
                topVC = presented
            }
            guard let presenter = topVC else { return }

            let activityVC = UIActivityViewController(activityItems: [fileURL], applicationActivities: nil)
            if let popover = activityVC.popoverPresentationController, let view = presenter.view {
                popover.sourceView = view
                popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                popover.permittedArrowDirections = []
            }
            presenter.present(activityVC, animated: true)
        }
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    private let iconHandler = AppIconMessageHandler()
    private let shareHandler = ShareFileMessageHandler()
    private var iconBridgeAttached = false

    private func attachIconBridgeIfNeeded() {
        shareHandler.window = self.window
        guard !iconBridgeAttached else { return }
        if let vc = self.window?.rootViewController as? CAPBridgeViewController,
           let webView = vc.webView {
            webView.configuration.userContentController.add(iconHandler, name: "setAppIcon")
            webView.configuration.userContentController.add(shareHandler, name: "shareFile")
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
