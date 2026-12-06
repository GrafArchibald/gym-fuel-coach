import UIKit
import WebKit
import CoreMotion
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

private class TiltMotionHandler: NSObject, WKScriptMessageHandler {
    private let motionManager = CMMotionManager()
    weak var webView: WKWebView?
    private var isRequested = false
    private var baseX: Double?
    private var baseY: Double?
    private var calibSamples = 0
    private var sumX = 0.0
    private var sumY = 0.0
    private var highTiltStart: TimeInterval?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let cmd = (message.body as? String)?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        if cmd == "start" {
            isRequested = true
            resetCalibration()
            startUpdates()
        } else if cmd == "recalibrate" {
            resetCalibration()
        } else if cmd == "stop" {
            isRequested = false
            stopUpdates()
        }
    }

    func pause() {
        stopUpdates()
    }

    func resume() {
        if isRequested {
            // Auto-calibrate to current holding posture every time the app reopens
            resetCalibration()
            startUpdates()
        }
    }

    private func resetCalibration() {
        baseX = nil
        baseY = nil
        calibSamples = 0
        sumX = 0.0
        sumY = 0.0
        highTiltStart = nil
    }

    private func startUpdates() {
        guard motionManager.isDeviceMotionAvailable, !motionManager.isDeviceMotionActive else { return }
        motionManager.deviceMotionUpdateInterval = 1.0 / 30.0
        motionManager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let self = self, let m = motion, let wv = self.webView else { return }
            let gx = m.gravity.x
            let gy = m.gravity.y

            if self.baseX == nil || self.baseY == nil {
                self.sumX += gx
                self.sumY += gy
                self.calibSamples += 1
                if self.calibSamples >= 6 {
                    self.baseX = self.sumX / Double(self.calibSamples)
                    self.baseY = self.sumY / Double(self.calibSamples)
                }
                wv.evaluateJavaScript("window.__onLcdTilt && window.__onLcdTilt(0, 0)", completionHandler: nil)
                return
            }

            guard let bx = self.baseX, let by = self.baseY else { return }
            let dx = gx - bx
            let dy = gy - by

            // If held strongly tilted for more than 5 seconds (e.g. posture change), auto-recalibrate to new angle
            let mag = hypot(dx, dy)
            let now = CACurrentMediaTime()
            if mag > 0.22 {
                if let start = self.highTiltStart {
                    if now - start >= 5.0 {
                        self.baseX = gx
                        self.baseY = gy
                        self.highTiltStart = nil
                        wv.evaluateJavaScript("window.__onLcdTilt && window.__onLcdTilt(0, 0)", completionHandler: nil)
                        return
                    }
                } else {
                    self.highTiltStart = now
                }
            } else {
                self.highTiltStart = nil
            }

            let nx = max(-1.0, min(1.0, dx * 2.5))
            let ny = max(-1.0, min(1.0, dy * 2.5))
            let js = String(format: "window.__onLcdTilt && window.__onLcdTilt(%.3f, %.3f)", nx, ny)
            wv.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func stopUpdates() {
        if motionManager.isDeviceMotionActive {
            motionManager.stopDeviceMotionUpdates()
        }
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    private let iconHandler = AppIconMessageHandler()
    private let shareHandler = ShareFileMessageHandler()
    private let tiltHandler = TiltMotionHandler()
    private var iconBridgeAttached = false

    private func attachIconBridgeIfNeeded() {
        shareHandler.window = self.window
        guard !iconBridgeAttached else { return }
        if let vc = self.window?.rootViewController as? CAPBridgeViewController,
           let webView = vc.webView {
            tiltHandler.webView = webView
            webView.configuration.userContentController.add(iconHandler, name: "setAppIcon")
            webView.configuration.userContentController.add(shareHandler, name: "shareFile")
            webView.configuration.userContentController.add(tiltHandler, name: "lcdTilt")
            iconBridgeAttached = true
        }
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
            self.attachIconBridgeIfNeeded()
        }
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        tiltHandler.pause()
    }
    func applicationDidEnterBackground(_ application: UIApplication) {
        tiltHandler.pause()
    }
    func applicationWillEnterForeground(_ application: UIApplication) {}

    func applicationDidBecomeActive(_ application: UIApplication) {
        attachIconBridgeIfNeeded()
        tiltHandler.resume()
    }

    func applicationWillTerminate(_ application: UIApplication) {}

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}
