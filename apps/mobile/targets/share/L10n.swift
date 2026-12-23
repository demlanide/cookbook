import SwiftUI
import UIKit

/// The app's translations for this sheet: assets/strings.json, written by scripts/i18n.mjs from the
/// same catalogs. Texts are looked up by their English words, as in the app.
enum L10n {
  /// The app's language, from config.json; until that is read, the phone's.
  static var lang = phoneLanguage() {
    didSet { catalog = load(lang) }
  }
  private static var catalog = load(lang)

  private static func load(_ lang: String) -> [String: Any] {
    guard let url = Bundle.main.url(forResource: "strings", withExtension: "json"),
      let data = try? Data(contentsOf: url),
      let all = try? JSONSerialization.jsonObject(with: data) as? [String: [String: Any]]
    else { return [:] }
    return all[lang] ?? [:]
  }

  private static func phoneLanguage() -> String {
    let id = Locale.preferredLanguages.first ?? "en"
    if id.hasPrefix("zh") {
      let traditional = ["Hant", "TW", "HK", "MO"].contains { id.contains($0) } && !id.contains("Hans")
      return traditional ? "zh-Hant" : "zh-Hans"
    }
    let code = String(id.prefix { $0 != "-" && $0 != "_" })
    return ["pt": "pt-BR", "no": "nb", "nn": "nb"][code] ?? code
  }

  static func fill(_ text: String, _ vars: [String: String]) -> String {
    vars.reduce(text) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
  }

  static func text(_ english: String) -> String { catalog[english] as? String ?? english }

  /// The catalogs keep one text per plural form, in the order of src/i18n/plural.ts.
  static func plural(_ n: Int, _ one: String, _ many: String) -> String {
    guard let forms = catalog[many] as? [String], !forms.isEmpty else { return n == 1 ? one : many }
    return forms[min(index(n), forms.count - 1)]
  }

  private static func index(_ n: Int) -> Int {
    let d = n % 10
    let h = n % 100
    switch lang {
    case "ja", "ko", "zh-Hans", "zh-Hant": return 0
    case "ru", "uk":
      if d == 1 && h != 11 { return 0 }
      return (2...4).contains(d) && !(12...14).contains(h) ? 1 : 2
    case "pl":
      if n == 1 { return 0 }
      return (2...4).contains(d) && !(12...14).contains(h) ? 1 : 2
    case "cs": return n == 1 ? 0 : (2...4).contains(n) ? 1 : 2
    case "fr", "pt-BR": return n <= 1 ? 0 : 1
    default: return n == 1 ? 0 : 1
    }
  }
}

func t(_ english: String, _ vars: [String: String] = [:]) -> String {
  L10n.fill(L10n.text(english), vars)
}

func tn(_ n: Int, _ one: String, _ many: String, _ vars: [String: String] = [:]) -> String {
  L10n.fill(L10n.plural(n, one, many), vars.merging(["n": String(n)]) { given, _ in given })
}

/// "Save to *Dinner Shelf*": the words between stars in the title's italics.
func rich(_ text: String, _ plain: Font, _ marked: Font) -> Text {
  text.components(separatedBy: "*").enumerated().reduce(Text(verbatim: "")) { sum, part in
    sum + Text(verbatim: part.element).font(part.offset % 2 == 1 ? marked : plain)
  }
}
