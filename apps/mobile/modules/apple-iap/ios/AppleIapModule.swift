import ExpoModulesCore
import StoreKit

/// Premium through Apple, for every App Store but the US one. Hands the app Apple's signed
/// transactions; our server checks them, and only then is a transaction finished.
public class AppleIapModule: Module {
  private var updates: Task<Void, Never>?

  public func definition() -> ModuleDefinition {
    Name("AppleIap")

    Events("onTransaction")

    // Renewals, purchases approved by a parent or made on another device while the app is open.
    OnStartObserving {
      self.updates = Task { [weak self] in
        for await result in StoreKit.Transaction.updates {
          self?.sendEvent("onTransaction", Self.signed(result))
        }
      }
    }

    OnStopObserving {
      self.updates?.cancel()
      self.updates = nil
    }

    // The App Store account's country, three letters ("USA"); nil when the store can't say.
    AsyncFunction("storefront") { () async -> String? in
      await Storefront.current?.countryCode
    }

    AsyncFunction("products") { (ids: [String]) async throws -> [[String: Any?]] in
      var list: [[String: Any?]] = []
      for product in try await Product.products(for: ids) {
        guard let subscription = product.subscription else { continue }
        var trialDays = 0
        if let offer = subscription.introductoryOffer, offer.paymentMode == .freeTrial,
          await subscription.isEligibleForIntroOffer {
          trialDays = Self.days(offer.period) * offer.periodCount
        }
        list.append([
          "id": product.id,
          "price": product.displayPrice,
          "perMonth": subscription.subscriptionPeriod.unit == .year
            ? (product.price / 12).formatted(product.priceFormatStyle) : nil,
          "trialDays": trialDays,
        ])
      }
      return list
    }

    // The account's id rides on the purchase, so the server knows whose it is even if the app dies here.
    AsyncFunction("purchase") { (id: String, account: String) async throws -> [String: Any?] in
      guard let product = try await Product.products(for: [id]).first else {
        return ["status": "unavailable"]
      }
      var options: Set<Product.PurchaseOption> = []
      if let token = UUID(uuidString: account) {
        options.insert(.appAccountToken(token))
      }
      switch try await product.purchase(options: options) {
      case .success(let result):
        return Self.signed(result).merging(["status": "success"]) { _, new in new }
      case .pending:
        return ["status": "pending"]
      case .userCancelled:
        return ["status": "cancelled"]
      @unknown default:
        return ["status": "cancelled"]
      }
    }

    // Bought but not yet confirmed by our server.
    AsyncFunction("unfinished") { () async -> [[String: Any?]] in
      var list: [[String: Any?]] = []
      for await result in StoreKit.Transaction.unfinished { list.append(Self.signed(result)) }
      return list
    }

    AsyncFunction("finish") { (id: String) async in
      for await result in StoreKit.Transaction.unfinished where String(result.unsafePayloadValue.id) == id {
        await result.unsafePayloadValue.finish()
      }
    }

    // "Restore": asks the App Store again (it may want the password), then what this Apple Account has.
    AsyncFunction("restore") { () async throws -> [[String: Any?]] in
      try await AppStore.sync()
      var list: [[String: Any?]] = []
      for await result in StoreKit.Transaction.currentEntitlements { list.append(Self.signed(result)) }
      return list
    }

    // Apple's own sheet to change plan or cancel.
    AsyncFunction("manage") { @MainActor () async throws in
      guard let scene = UIApplication.shared.connectedScenes
        .first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene
      else { return }
      try await AppStore.showManageSubscriptions(in: scene)
    }
  }

  private static func signed(_ result: VerificationResult<StoreKit.Transaction>) -> [String: Any?] {
    ["id": String(result.unsafePayloadValue.id), "jws": result.jwsRepresentation]
  }

  private static func days(_ period: Product.SubscriptionPeriod) -> Int {
    switch period.unit {
    case .day: return period.value
    case .week: return period.value * 7
    case .month: return period.value * 30
    case .year: return period.value * 365
    @unknown default: return 0
    }
  }
}
