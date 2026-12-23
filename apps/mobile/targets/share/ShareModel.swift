import Foundation
import SwiftUI
import UIKit

/// Shared with the app. The app writes share/config.json (server, session, collections);
/// this extension writes share/inbox/<id>.json, which the app turns into recipes when it opens.
let appGroup = "group.com.dinnershelf.app"

struct ShareCollection: Decodable, Identifiable, Hashable {
  let id: String
  let name: String
  let tone: String
}

struct ShareConfig: Decodable {
  let apiUrl: String
  let token: String?
  let deviceId: String
  let collections: [ShareCollection]
  let savedUrls: [String]
  /// The language the app speaks; missing until the updated app has been opened once.
  let lang: String?
}

/// What the server read, plus the few facts the sheet shows.
struct FoundRecipe {
  let draft: [String: Any]
  let thumbnailUrl: String?
  /// The shared recipe this copy follows ({ rcpId, version }), handed on to the app.
  let shared: [String: Any]?
  let title: String
  let eyebrow: String
  let minutes: Int?
  let kcal: Int?
  let ingredientCount: Int
  let stepCount: Int
  let hasNutrition: Bool
  let isVideo: Bool
  let sourceUrl: String?

  init(draft: [String: Any], thumbnailUrl: String?, shared: [String: Any]? = nil) {
    self.draft = draft
    self.thumbnailUrl = thumbnailUrl
    self.shared = shared
    title = draft["title"] as? String ?? t("Recipe")
    let source = draft["source"] as? [String: Any] ?? [:]
    let platform = source["platform"] as? String ?? "website"
    let labels = [
      "tiktok": "TikTok", "instagram": "Instagram", "youtube": "YouTube", "pinterest": "Pinterest",
      "website": t("Website"), "screenshot": t("Screenshot"), "cookbook": t("Cookbook"),
    ]
    let author = source["author"] as? String
    eyebrow = [labels[platform] ?? t("Website"), author].compactMap { $0 }.joined(separator: " · ")
    isVideo = ["tiktok", "instagram", "youtube"].contains(platform)
    sourceUrl = source["url"] as? String
    minutes = draft["totalMinutes"] as? Int
    let nutrition = draft["nutrition"] as? [String: Any]
    hasNutrition = nutrition != nil
    kcal = (nutrition?["kcal"] as? NSNumber).map { Int(truncating: $0) }
    ingredientCount = (draft["ingredients"] as? [Any])?.count ?? 0
    stepCount = (draft["steps"] as? [Any])?.count ?? 0
  }
}

enum Phase {
  case loading
  case reading(images: Bool)
  case found(FoundRecipe)
  case saved(FoundRecipe)
  case duplicate
  case limit(limit: Int, resetsAt: String, url: String?)
  case failed(title: String, body: String, url: String?)
  case notSetUp
  /// Nothing is sent to the AI until the person allows it (shared with the app: ai-consent.json).
  case askAI
}

@MainActor
final class ShareModel: ObservableObject {
  @Published var phase: Phase = .loading
  /// Which reading step to show as in progress: caption, video audio, nutrition.
  @Published var step = 0
  @Published var picked: Set<String> = []
  @Published var newCollections: [ShareCollection] = []
  @Published var groceries = false {
    didSet { if let id = savedId, case .saved(let r) = phase { writeRecipe(id: id, recipe: r) } }
  }

  /// The card is on screen; false slides it away before the extension closes.
  @Published var visible = false

  var close: () -> Void = {}
  var openApp: (URL) -> Void = { _ in }

  private(set) var config: ShareConfig?
  private(set) var savedId: String?
  private var sharedUrl: String?
  private var stepTimer: Timer?
  /// The server's job for the shared link, once it took it (POST /import/jobs).
  private var jobId: String?
  /// The link is still being handed over or read: closing leaves it to the app to finish.
  private var readingLink = false
  /// The reading that waits for "Allow AI reading".
  private var afterConsent: (() -> Void)?

  var collections: [ShareCollection] { (config?.collections ?? []) + newCollections }

  var pickedNames: String {
    let names = collections.filter { picked.contains($0.id) }.map(\.name)
    switch names.count {
    case 0: return t("Library")
    case 1: return names[0]
    case 2: return t("{a} & {b}", ["a": names[0], "b": names[1]])
    default: return tn(names.count, "{n} collection", "{n} collections")
    }
  }

  private var folder: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
      .appendingPathComponent("share", isDirectory: true)
  }

  // MARK: Start

  func start(link: URL?, text: String, images: [UIImage]) {
    guard let folder, let data = try? Data(contentsOf: folder.appendingPathComponent("config.json")),
      let cfg = try? JSONDecoder().decode(ShareConfig.self, from: data)
    else {
      phase = .notSetUp
      return
    }
    config = cfg
    if let lang = cfg.lang { L10n.lang = lang }
    if let url = link?.absoluteString ?? Self.firstLink(in: text) {
      sharedUrl = url
      if cfg.savedUrls.contains(where: { Self.sameLink($0, url) }) {
        phase = .duplicate
        return
      }
      whenAIAllowed { self.readLink(url) }
    } else if !images.isEmpty {
      whenAIAllowed {
        let jpegs = images.compactMap { Self.uploadJpeg($0) }
        self.read(images: true) {
          try await self.post("/import/images", body: ["kind": "screenshots", "images": jpegs], timeout: 120)
        }
      }
    } else {
      phase = .failed(
        title: t("Nothing to save here"),
        body: t("Share a link to a recipe video or page, or screenshots of a recipe."),
        url: nil)
    }
  }

  // MARK: AI consent (App Store guideline 5.1.2(i))

  private var consentFile: URL? { folder?.appendingPathComponent("ai-consent.json") }

  private var aiAllowed: Bool {
    guard let file = consentFile, let data = try? Data(contentsOf: file),
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return false }
    return json["allowed"] as? Bool == true
  }

  private func whenAIAllowed(_ go: @escaping () -> Void) {
    if aiAllowed {
      go()
    } else {
      afterConsent = go
      phase = .askAI
    }
  }

  /// "Allow AI reading": recorded for the app too, then the reading starts.
  func allowAI() {
    if let folder, let file = consentFile {
      try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      let iso = ISO8601DateFormatter()
      iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
      let json: [String: Any] = ["allowed": true, "at": iso.string(from: Date())]
      if let data = try? JSONSerialization.data(withJSONObject: json) {
        try? data.write(to: file, options: .atomic)
      }
    }
    let go = afterConsent
    afterConsent = nil
    go?()
  }

  private func read(
    images: Bool = false, _ call: @escaping () async throws -> [String: Any], onFail: (() -> Void)? = nil
  ) {
    phase = .reading(images: images)
    step = 0
    // The server doesn't report progress; move the steps along roughly as reading usually goes.
    stepTimer = Timer.scheduledTimer(withTimeInterval: images ? 4 : 5, repeats: true) { [weak self] _ in
      Task { @MainActor in
        guard let self else { return }
        if self.step < (images ? 1 : 2) { self.step += 1 }
      }
    }
    Task {
      do {
        let json = try await call()
        stepTimer?.invalidate()
        handle(json)
      } catch {
        stepTimer?.invalidate()
        if let onFail {
          onFail()
          return
        }
        phase = .failed(
          title: t("Can’t reach Dinner Shelf"),
          body: t("Check your connection and try again, or open Dinner Shelf and paste the link there."),
          url: sharedUrl)
      }
    }
  }

  /// Hands the link to the server's queue and follows it while the sheet is open. The server keeps
  /// reading if the sheet closes; the app picks the recipe up (see dismiss()).
  private func readLink(_ url: String) {
    readingLink = true
    read {
      let answer = try await self.post("/import/jobs", body: ["url": url], timeout: 20)
      guard let job = answer["job"] as? [String: Any] else { throw URLError(.badServerResponse) }
      self.jobId = job["id"] as? String
      if job["status"] as? String == "done", let result = job["result"] as? [String: Any] { return result }
      guard let id = self.jobId else { throw URLError(.badServerResponse) }
      while true {
        try await Task.sleep(nanoseconds: 2_000_000_000)
        if let polled = try? await self.get("/import/jobs/\(id)"), let j = polled["job"] as? [String: Any],
          j["status"] as? String == "done", let result = j["result"] as? [String: Any]
        {
          return result
        }
      }
    } onFail: {
      // Couldn't hand it over: the app sends it when the server is back, so nothing is lost.
      self.leaveForApp(jobId: nil, url: url)
      self.phase = .failed(
        title: t("Saved for later"),
        body: t("Dinner Shelf couldn’t be reached just now. The recipe goes to your Library once it’s back."),
        url: nil)
    }
  }

  /// A note for the app: finish this link (by its job, or send it) and save the recipe.
  private func leaveForApp(jobId: String?, url: String) {
    readingLink = false
    write(
      name: "\(UUID().uuidString.lowercased()).json",
      ["pendingJob": ["jobId": jobId ?? NSNull(), "url": url, "collectionIds": Array(picked)]])
  }

  private func handle(_ json: [String: Any]) {
    readingLink = false
    if json["ok"] as? Bool == true, let draft = json["draft"] as? [String: Any] {
      let found = FoundRecipe(
        draft: draft, thumbnailUrl: json["thumbnailUrl"] as? String, shared: json["shared"] as? [String: Any])
      if let src = found.sourceUrl, config?.savedUrls.contains(where: { Self.sameLink($0, src) }) == true {
        phase = .duplicate
        return
      }
      phase = .found(found)
      return
    }
    let code = json["error"] as? String ?? "failed"
    if code == "limit" {
      phase = .limit(
        limit: (json["limit"] as? NSNumber)?.intValue ?? 10, resetsAt: json["resetsAt"] as? String ?? "",
        url: sharedUrl)
      return
    }
    let copy = Self.problems[code] ?? Self.problems["failed"]!
    phase = .failed(title: copy.0, body: copy.1, url: sharedUrl)
  }

  // MARK: Saving

  func toggle(_ id: String) {
    if picked.contains(id) { picked.remove(id) } else { picked.insert(id) }
  }

  func addCollection(named name: String) {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return }
    let tones = ["#C98F6B", "#8E9A7E", "#D8B79A", "#B5A07F", "#C7A28C", "#A9B3B8"]
    let c = ShareCollection(id: UUID().uuidString.lowercased(), name: trimmed, tone: tones[newCollections.count % tones.count])
    newCollections.append(c)
    picked.insert(c.id)
  }

  /// Puts the recipe in the inbox; the app adds it to the library next time it opens.
  func save(thenOpen path: ((String) -> String)? = nil) {
    guard case .found(let r) = phase else { return }
    let id = UUID().uuidString.lowercased()
    savedId = id
    writeRecipe(id: id, recipe: r)
    phase = .saved(r)
    if let path, let url = URL(string: "dinnershelf://\(path(id))") { openApp(url) }
  }

  /// Slides the card down, then closes the extension.
  func dismiss() {
    guard visible else { return }
    // Closed while the link was read: the server goes on, the app saves the recipe when it's ready.
    if readingLink, let url = sharedUrl { leaveForApp(jobId: jobId, url: url) }
    visible = false
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.close() }
  }

  func open(_ path: String) {
    if let url = URL(string: "dinnershelf://\(path)") { openApp(url) }
  }
  /// Opens the Privacy Policy in Safari (and closes the Share sheet, as opening anything does).
  func openPrivacy() {
    if let url = URL(string: "https://dinnershelf.com/privacy") { openApp(url) }
  }

  /// Over the free limit: keep the link for later.
  func queueForLater(_ url: String) {
    write(name: "\(UUID().uuidString.lowercased()).json", ["queuedUrl": url])
    dismiss()
  }

  private func writeRecipe(id: String, recipe r: FoundRecipe) {
    let fresh = newCollections.filter { picked.contains($0.id) }.map { ["id": $0.id, "name": $0.name, "tone": $0.tone] }
    write(
      name: "\(id).json",
      [
        "id": id,
        "draft": r.draft,
        "thumbnailUrl": r.thumbnailUrl ?? NSNull(),
        "shared": r.shared ?? NSNull(),
        "collectionIds": Array(picked),
        "newCollections": fresh,
        "groceries": groceries,
        "createdAt": ISO8601DateFormatter().string(from: Date()),
      ])
  }

  private func write(name: String, _ object: [String: Any]) {
    guard let folder else { return }
    let inbox = folder.appendingPathComponent("inbox", isDirectory: true)
    try? FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
    if let data = try? JSONSerialization.data(withJSONObject: object) {
      try? data.write(to: inbox.appendingPathComponent(name), options: .atomic)
    }
  }

  // MARK: Server

  private func post(_ path: String, body: [String: Any], timeout: TimeInterval) async throws -> [String: Any] {
    guard let cfg = config, let url = URL(string: cfg.apiUrl + path) else { throw URLError(.badURL) }
    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.timeoutInterval = timeout
    req.setValue("application/json", forHTTPHeaderField: "content-type")
    req.setValue(cfg.deviceId, forHTTPHeaderField: "x-ds-device")
    if let token = cfg.token { req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
    req.httpBody = try JSONSerialization.data(withJSONObject: body)
    let (data, _) = try await URLSession.shared.data(for: req)
    return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
  }

  private func get(_ path: String) async throws -> [String: Any] {
    guard let cfg = config, let url = URL(string: cfg.apiUrl + path) else { throw URLError(.badURL) }
    var req = URLRequest(url: url)
    req.timeoutInterval = 15
    req.setValue(cfg.deviceId, forHTTPHeaderField: "x-ds-device")
    if let token = cfg.token { req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
    let (data, _) = try await URLSession.shared.data(for: req)
    return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
  }

  // MARK: Helpers

  static func firstLink(in text: String) -> String? {
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
    let range = NSRange(text.startIndex..., in: text)
    return detector.firstMatch(in: text, range: range)?.url?.absoluteString
  }

  /// Same post with or without tracking bits: compare host and path only.
  static func sameLink(_ a: String, _ b: String) -> Bool {
    guard let x = URLComponents(string: a), let y = URLComponents(string: b) else { return a == b }
    let host = { (h: String?) in (h ?? "").replacingOccurrences(of: "www.", with: "") }
    let path = { (p: String) in p.hasSuffix("/") ? String(p.dropLast()) : p }
    return host(x.host) == host(y.host) && path(x.path) == path(y.path) && (x.path.count > 1 || x.query == y.query)
  }

  /// About 1280px on the long side, like the app sends.
  static func uploadJpeg(_ image: UIImage) -> String? {
    let longest = max(image.size.width, image.size.height)
    let scale = min(1, 1280 / max(longest, 1))
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
    return resized.jpegData(compressionQuality: 0.7)?.base64EncodedString()
  }

  static var problems: [String: (String, String)] {
    [
    "no_recipe": (
      t("This post has no written recipe"),
      t("We couldn’t find ingredients in the caption or the video. Try the link in the creator’s comment or bio, or share a screenshot of the recipe.")
    ),
    "private": (t("This post is private or needs a login"), t("We can only read public posts.")),
    "not_found": (t("This post was removed"), t("The page no longer exists. Check that the link is complete.")),
    "unsupported": (t("We couldn’t read this page"), t("The page needs a login or blocks apps from reading it.")),
    "too_long": (t("This video is over 10 minutes"), t("Long videos usually hold several recipes. Try the creator’s website.")),
    "invalid_link": (t("That doesn’t look like a recipe link"), t("Share a TikTok, Instagram, YouTube or recipe page.")),
    "failed": (t("We couldn’t finish reading this one"), t("It’s on our side, not yours. Try again in a minute.")),
    "removed": (t("The creator asked us not to save this recipe"), t("We respect their wish. You can still watch it in the app it came from.")),
    ]
  }
}
