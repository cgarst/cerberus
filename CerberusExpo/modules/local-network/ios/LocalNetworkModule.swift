import ExpoModulesCore

public class LocalNetworkModule: Module {
  private var pending: LocalNetworkAccess?

  public func definition() -> ModuleDefinition {
    Name("LocalNetwork")

    AsyncFunction("requestAccess") { (promise: Promise) in
      let access = LocalNetworkAccess { [weak self] granted in
        self?.pending = nil
        promise.resolve(granted)
      }
      self.pending = access
      access.start()
    }
    .runOnQueue(.main)
  }
}
