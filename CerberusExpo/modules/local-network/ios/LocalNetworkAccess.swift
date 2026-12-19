import Network
import UIKit

/// iOS has no call that asks for local network access; the prompt appears when
/// the app first uses the network. This advertises a Bonjour service and looks
/// for it, which raises the prompt, and finding it means access was allowed.
/// Main queue only.
final class LocalNetworkAccess {
  // Must be listed under NSBonjourServices in app.json.
  private static let serviceType = "_cerberus-perm._tcp"
  private static let tick = 0.25
  // How long the app can be active without finding the service before access
  // counts as refused. The app is inactive while the prompt is showing.
  private static let activeLimit = 3.0

  private var completion: ((Bool) -> Void)?
  private var listener: NWListener?
  private var browser: NWBrowser?
  private var timer: Timer?
  private var observer: NSObjectProtocol?
  private var activeTime = 0.0

  init(completion: @escaping (Bool) -> Void) {
    self.completion = completion
  }

  func start() {
    startDiscovery()
    // Discovery begun before the prompt was answered may not pick up the answer.
    observer = NotificationCenter.default.addObserver(
      forName: UIApplication.didBecomeActiveNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.activeTime = 0
      self?.stopDiscovery()
      self?.startDiscovery()
    }
    timer = Timer.scheduledTimer(withTimeInterval: Self.tick, repeats: true) { [weak self] _ in
      guard let self, UIApplication.shared.applicationState == .active else { return }
      self.activeTime += Self.tick
      if self.activeTime >= Self.activeLimit {
        self.finish(false)
      }
    }
  }

  private func startDiscovery() {
    let name = UUID().uuidString

    listener = try? NWListener(using: .tcp)
    listener?.service = NWListener.Service(name: name, type: Self.serviceType)
    listener?.newConnectionHandler = { $0.cancel() }
    listener?.start(queue: .main)

    browser = NWBrowser(for: .bonjour(type: Self.serviceType, domain: nil), using: .tcp)
    browser?.browseResultsChangedHandler = { [weak self] results, _ in
      let found = results.contains { result in
        if case .service(let foundName, _, _, _) = result.endpoint {
          return foundName == name
        }
        return false
      }
      if found {
        self?.finish(true)
      }
    }
    browser?.start(queue: .main)
  }

  private func stopDiscovery() {
    listener?.cancel()
    listener = nil
    browser?.cancel()
    browser = nil
  }

  private func finish(_ granted: Bool) {
    guard let completion else { return }
    self.completion = nil
    stopDiscovery()
    timer?.invalidate()
    timer = nil
    if let observer {
      NotificationCenter.default.removeObserver(observer)
    }
    observer = nil
    completion(granted)
  }
}
