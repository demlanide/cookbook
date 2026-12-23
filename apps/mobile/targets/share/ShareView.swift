import SwiftUI
import UIKit

// Tokens from the design canvas, as in the app's theme.ts.
private enum C {
  static let ink = Color(hex: 0x111111)
  static let muted = Color(hex: 0x666660)
  static let surface = Color(hex: 0xF4F4F2)
  static let line = Color(hex: 0xEDEDEA)
  static let border = Color(hex: 0xE0E0DC)
  static let borderStrong = Color(hex: 0xBDBDB8)
  static let accent = Color(hex: 0x9C4126)
  static let track = Color(hex: 0xE2E1DC)
}

private enum F {
  // Bodoni has no Cyrillic and Jost lacks some Ukrainian letters: same choice as the app's theme.ts.
  private static var cyrillic: Bool { ["ru", "uk"].contains(L10n.lang) }
  private static var sans: String { L10n.lang == "uk" ? "Manrope" : "Jost" }
  static func display(_ size: CGFloat) -> Font {
    .custom(cyrillic ? "PlayfairDisplay-Medium" : "BodoniModa-Medium", size: size)
  }
  static func italic(_ size: CGFloat) -> Font {
    .custom(cyrillic ? "PlayfairDisplay-MediumItalic" : "BodoniModa-MediumItalic", size: size)
  }
  static func body(_ size: CGFloat) -> Font { .custom("\(sans)-Regular", size: size) }
  static func medium(_ size: CGFloat) -> Font { .custom("\(sans)-Medium", size: size) }
  static func semibold(_ size: CGFloat) -> Font { .custom("\(sans)-SemiBold", size: size) }
}

extension Color {
  init(hex: UInt32) {
    self.init(
      red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
  }
  init(css: String) {
    self.init(hex: UInt32(css.replacingOccurrences(of: "#", with: ""), radix: 16) ?? 0xC98F6B)
  }
}

struct ShareView: View {
  @ObservedObject var model: ShareModel
  @State private var naming = false
  @State private var newName = ""
  @State private var drag: CGFloat = 0

  var body: some View {
    ZStack(alignment: .bottom) {
      // The app the person shares from stays visible behind, dimmed; tapping it closes.
      Color.black.opacity(model.visible ? 0.35 : 0)
        .ignoresSafeArea()
        .contentShape(Rectangle())
        .onTapGesture { model.dismiss() }
        .accessibilityHidden(true)
      if model.visible {
        card
          .offset(y: max(drag, 0))
          .gesture(
            DragGesture()
              .onChanged { drag = $0.translation.height }
              .onEnded { v in
                if v.translation.height > 120 || v.predictedEndTranslation.height > 280 {
                  model.dismiss()
                } else {
                  withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { drag = 0 }
                }
              }
          )
          .transition(.move(edge: .bottom))
      }
    }
    .animation(.spring(response: 0.38, dampingFraction: 0.9), value: model.visible)
    .onAppear { model.visible = true }
    .alert(t("New collection"), isPresented: $naming) {
      TextField(t("e.g. Sunday brunch"), text: $newName)
      Button(t("Cancel"), role: .cancel) { newName = "" }
      Button(t("Create")) {
        model.addCollection(named: newName)
        newName = ""
      }
    }
  }

  /// Sized to what it shows, like a system sheet at its smallest height.
  private var card: some View {
    VStack(alignment: .leading, spacing: 16) {
      Capsule().fill(C.border).frame(width: 36, height: 5)
        .frame(maxWidth: .infinity)
        .padding(.top, -8)
        .accessibilityHidden(true)
      header
      content
    }
    .padding(.horizontal, 20)
    .padding(.top, 18)
    .padding(.bottom, 12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(
      UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous)
        .fill(Color.white)
        .ignoresSafeArea(edges: .bottom)
    )
    .foregroundStyle(C.ink)
  }

  // MARK: Header

  private var header: some View {
    HStack(spacing: 10) {
      // The Dinner Shelf cloche, from assets/logo-mark@2x/@3x.png in this extension's bundle.
      Image(uiImage: UIImage(named: "logo-mark") ?? UIImage())
        .resizable()
        .scaledToFit()
        .frame(width: 44, height: 28)
        .accessibilityHidden(true)
      rich(t("Save to *Dinner Shelf*"), F.display(24), F.italic(24))
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityAddTraits(.isHeader)
      Button(action: model.dismiss) {
        Image(systemName: "xmark").font(.system(size: 13, weight: .semibold))
          .frame(width: 40, height: 40)
          .overlay(Circle().stroke(C.border, lineWidth: 1))
      }
      .accessibilityLabel(t("Close"))
    }
  }

  // MARK: Phases

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading:
      ProgressView().frame(maxWidth: .infinity).padding(.vertical, 60)
    case .reading(let images):
      reading(images: images)
    case .found(let r):
      found(r)
    case .saved(let r):
      saved(r)
    case .duplicate:
      message(
        title: t("Already in your library"),
        body: t("You saved this one before. Open Dinner Shelf to cook it or add it to Meals."),
        primary: (t("Open Dinner Shelf"), { model.open("") }))
    case .limit(let limit, let resetsAt, let url):
      limitView(limit: limit, resetsAt: resetsAt, url: url)
    case .failed(let title, let body, let url):
      message(
        title: title, body: body,
        primary: url.map { u in
          (t("Try in Dinner Shelf"), { model.open("import?url=\(u.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")") })
        })
    case .askAI:
      askAI
    case .notSetUp:
      message(
        title: t("Open Dinner Shelf once first"),
        body: t("Open the app and finish setting up, then share recipes from anywhere."),
        primary: (t("Open Dinner Shelf"), { model.open("") }))
    }
  }

  /// Same words as the app's "Reading recipes with AI" sheet.
  private var askAI: some View {
    VStack(alignment: .leading, spacing: 12) {
      rich(t("Reading recipes *with AI*"), F.display(26), F.italic(26))
        .accessibilityAddTraits(.isHeader)
      Text(
        t("To read a recipe from a link, screenshot or photo, and to estimate calories, Dinner Shelf sends what you share to Anthropic’s Claude AI. Anthropic uses it only to answer us and doesn’t train its models on it.")
      )
      .font(F.body(15)).foregroundStyle(C.muted).fixedSize(horizontal: false, vertical: true)
      Text(t("Typing recipes and calories yourself never uses AI."))
        .font(F.body(15)).foregroundStyle(C.muted).fixedSize(horizontal: false, vertical: true)
      bigButton(t("Allow AI reading"), action: model.allowAI)
        .padding(.top, 4)
      HStack(spacing: 24) {
        linkButton(t("Not now"), action: model.dismiss)
        linkButton(t("Privacy Policy"), action: model.openPrivacy)
          .foregroundStyle(C.muted)
      }
    }
  }

  private func reading(images: Bool) -> some View {
    let steps = images ? [t("Screenshots"), t("Nutrition")] : [t("Caption"), t("Video audio"), t("Nutrition")]
    return VStack(alignment: .leading, spacing: 16) {
      VStack(alignment: .leading, spacing: 14) {
        RoundedRectangle(cornerRadius: 14).fill(Color(hex: 0x8A5A40).opacity(0.25)).frame(height: 150)
          .overlay(ProgressView())
        VStack(alignment: .leading, spacing: 8) {
          Capsule().fill(C.track).frame(width: 220, height: 16)
          Capsule().fill(C.line).frame(width: 130, height: 12)
        }
        .padding(.horizontal, 4)
      }
      .padding(12)
      .background(RoundedRectangle(cornerRadius: 22).fill(C.surface))

      VStack(alignment: .leading, spacing: 10) {
        HStack {
          Text(t("Reading the recipe…")).font(F.medium(13)).lineLimit(1).minimumScaleFactor(0.6)
          Spacer()
          Text(t("{n} of {total}", ["n": "\(min(model.step + 1, steps.count))", "total": "\(steps.count)"])).font(F.body(13)).foregroundStyle(C.muted)
        }
        GeometryReader { geo in
          ZStack(alignment: .leading) {
            Capsule().fill(C.line)
            Capsule().fill(C.ink).frame(width: geo.size.width * CGFloat(model.step + 1) / CGFloat(steps.count + 1))
          }
        }
        .frame(height: 4)
        .animation(.easeInOut(duration: 0.6), value: model.step)
        HStack(spacing: 16) {
          ForEach(Array(steps.enumerated()), id: \.offset) { i, name in
            HStack(spacing: 6) {
              if i < model.step {
                Image(systemName: "checkmark").font(.system(size: 10, weight: .bold))
              } else if i == model.step {
                Circle().fill(C.accent).frame(width: 8, height: 8)
              } else {
                Circle().stroke(C.borderStrong, lineWidth: 1).frame(width: 8, height: 8)
              }
              Text(name).font(F.body(12))
            }
            .foregroundStyle(i <= model.step ? C.ink : C.muted)
          }
        }
      }
      if !images {
        rich(
          t("*You can close this.* We’ll save it to {where} when it’s ready.", ["where": model.pickedNames]),
          F.body(13), F.medium(13))
          .foregroundStyle(C.muted)
      }
      bigButton(t("Save"), enabled: false) {}
      linkButton(images ? t("Cancel") : t("Close"), action: model.dismiss)
    }
  }

  private func found(_ r: FoundRecipe) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      VStack(alignment: .leading, spacing: 12) {
        ZStack(alignment: .topLeading) {
          cover(r.thumbnailUrl).frame(height: 150).clipShape(RoundedRectangle(cornerRadius: 14))
          HStack(spacing: 6) {
            Image(systemName: "checkmark").font(.system(size: 10, weight: .bold))
            Text(t("Recipe found")).font(F.semibold(11)).lineLimit(1).minimumScaleFactor(0.6)
          }
          .padding(.horizontal, 10).frame(height: 26)
          .background(Capsule().fill(Color.white))
          .padding(10)
        }
        VStack(alignment: .leading, spacing: 4) {
          Text(r.eyebrow.uppercased()).font(F.semibold(10)).tracking(1.8).foregroundStyle(C.accent).lineLimit(1).minimumScaleFactor(0.6)
          Text(r.title).font(F.display(24)).lineLimit(2)
        }
        .padding(.horizontal, 4)
        HStack(spacing: 6) {
          if let m = r.minutes { chip(t("{n} min", ["n": "\(m)"])) }
          if let k = r.kcal { chip(t("{n} kcal", ["n": "\(k)"])) }
          chip(tn(r.ingredientCount, "{n} ingredient", "{n} ingredients"))
        }
        .padding(.horizontal, 4).padding(.bottom, 4)
      }
      .padding(12)
      .background(RoundedRectangle(cornerRadius: 22).fill(C.surface))

      VStack(alignment: .leading, spacing: 10) {
        (Text(t("SAVE TO")).font(F.medium(11)).tracking(2.4) + Text(verbatim: "  · " + t("pick any")).font(F.body(12))).lineLimit(1).minimumScaleFactor(0.6)
          .foregroundStyle(C.muted)
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(alignment: .top, spacing: 14) {
            ForEach(model.collections) { c in
              Button {
                model.toggle(c.id)
              } label: {
                VStack(spacing: 6) {
                  Circle().fill(Color(css: c.tone)).frame(width: 48, height: 48)
                    .padding(2)
                    .overlay(Circle().stroke(model.picked.contains(c.id) ? C.ink : C.border, lineWidth: 1))
                  Text(c.name).font(F.medium(11)).lineLimit(1).frame(maxWidth: 64)
                }
              }
              .accessibilityAddTraits(model.picked.contains(c.id) ? .isSelected : [])
            }
            Button {
              naming = true
            } label: {
              VStack(spacing: 6) {
                Image(systemName: "plus").font(.system(size: 15))
                  .frame(width: 48, height: 48)
                  .overlay(Circle().strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [3])).foregroundStyle(C.borderStrong))
                  .padding(2)
                Text(t("New")).font(F.medium(11)).lineLimit(1).minimumScaleFactor(0.6)
              }
            }
            .accessibilityLabel(t("New collection"))
          }
          .padding(.vertical, 2)
        }
      }
      .buttonStyle(.plain)

      bigButton(t("Save to {where}", ["where": model.pickedNames])) { model.save() }
      linkButton(t("Not right? Edit details")) { model.save(thenOpen: { "recipe/\($0)/edit" }) }
    }
  }

  private func saved(_ r: FoundRecipe) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 14) {
        ZStack(alignment: .bottomTrailing) {
          cover(r.thumbnailUrl).frame(width: 72, height: 72).clipShape(Circle())
          Image(systemName: "checkmark").font(.system(size: 12, weight: .bold)).foregroundStyle(.white)
            .frame(width: 30, height: 30).background(Circle().fill(C.ink))
            .overlay(Circle().stroke(Color.white, lineWidth: 3))
            .offset(x: 4, y: 4)
        }
        VStack(alignment: .leading, spacing: 4) {
          rich(t("Saved to *{where}*", ["where": model.pickedNames]), F.display(26), F.italic(26)).lineLimit(2)
          Text([r.title, r.kcal.map { t("{n} kcal", ["n": "\($0)"]) }].compactMap { $0 }.joined(separator: " · "))
            .font(F.body(13)).foregroundStyle(C.muted).lineLimit(1)
        }
      }
      VStack(alignment: .leading, spacing: 10) {
        tick(
          t(
            "{ingredients} & {steps} extracted",
            [
              "ingredients": tn(r.ingredientCount, "{n} ingredient", "{n} ingredients"),
              "steps": tn(r.stepCount, "{n} step", "{n} steps"),
            ]))
        if r.hasNutrition { tick(t("Calories & macros calculated")) }
        if r.sourceUrl != nil { tick(r.isVideo ? t("Original video linked") : t("Original recipe linked")) }
      }
      .padding(.vertical, 14).padding(.horizontal, 16)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(RoundedRectangle(cornerRadius: 20).fill(C.surface))

      Toggle(isOn: $model.groceries) {
        VStack(alignment: .leading, spacing: 2) {
          Text(t("Add ingredients to Groceries")).font(F.medium(14)).lineLimit(1).minimumScaleFactor(0.6)
          Text(tn(r.ingredientCount, "{n} item to your list", "{n} items to your list")).font(F.body(12)).foregroundStyle(C.muted).lineLimit(1).minimumScaleFactor(0.6)
        }
      }
      .tint(C.ink)
      .padding(.horizontal, 4)

      HStack(spacing: 10) {
        bigButton(t("Add to Meals")) { if let id = model.savedId { model.open("meals/add?recipeId=\(id)") } }
        Button {
          if let id = model.savedId { model.open("recipe/\(id)") }
        } label: {
          Text(t("Open in app")).font(F.medium(15)).lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity).frame(height: 56)
            .overlay(Capsule().stroke(C.ink, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
      }
      linkButton(t("Done"), action: model.dismiss)
    }
  }

  private func limitView(limit: Int, resetsAt: String, url: String?) -> some View {
    let day = Self.shortDay(resetsAt)
    return VStack(alignment: .leading, spacing: 16) {
      Text(t("FREE PLAN")).font(F.medium(11)).tracking(2.4).foregroundStyle(C.muted).lineLimit(1).minimumScaleFactor(0.6)
      rich(
        tn(limit, "That’s all {n} free AI use *this month*", "That’s all {n} free AI uses *this month*"),
        F.display(30), F.italic(30))
      VStack(alignment: .leading, spacing: 6) {
        Capsule().fill(C.ink).frame(height: 8)
        HStack {
          Text(t("{n} of {total} used", ["n": "\(limit)", "total": "\(limit)"]))
          Spacer()
          Text(t("Resets {day}", ["day": day]))
        }
        .font(F.body(12)).foregroundStyle(C.muted)
      }
      tick(t("Your recipes, Meals, groceries and Discover stay free"))
      tick(t("Typing a recipe in never counts"))
      bigButton(t("Unlimited AI · try 7 days free")) { model.open("paywall") }
      if let url {
        Button {
          model.queueForLater(url)
        } label: {
          Text(t("Import it on {day}", ["day": day])).font(F.medium(15)).lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity).frame(height: 52)
            .overlay(Capsule().stroke(C.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
      }
    }
  }

  private func message(title: String, body: String, primary: (String, () -> Void)?) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      Text(title).font(F.display(28)).fixedSize(horizontal: false, vertical: true)
      Text(body).font(F.body(15)).foregroundStyle(C.muted).fixedSize(horizontal: false, vertical: true)
      if let primary { bigButton(primary.0, action: primary.1) }
      linkButton(t("Close"), action: model.dismiss)
    }
  }

  // MARK: Pieces

  @ViewBuilder private func cover(_ url: String?) -> some View {
    let tone = Color(hex: 0x8A5A40)
    if let url, let u = URL(string: url) {
      AsyncImage(url: u) { image in
        image.resizable().scaledToFill()
      } placeholder: {
        tone
      }
    } else {
      tone
    }
  }

  private func chip(_ text: String) -> some View {
    Text(text).font(F.medium(12)).lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 12).frame(height: 30).background(Capsule().fill(Color.white))
  }

  private func tick(_ text: String) -> some View {
    HStack(spacing: 10) {
      Image(systemName: "checkmark").font(.system(size: 12, weight: .bold))
      Text(text).font(F.body(14))
    }
  }

  private func bigButton(_ title: String, enabled: Bool = true, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(title).font(F.medium(16)).foregroundStyle(enabled ? Color.white : C.muted).lineLimit(1).minimumScaleFactor(0.6)
        .frame(maxWidth: .infinity).frame(height: 56)
        .background(Capsule().fill(enabled ? C.ink : C.line))
    }
    .buttonStyle(.plain)
    .disabled(!enabled)
  }

  private func linkButton(_ title: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(title).font(F.medium(13)).underline().lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity).frame(minHeight: 32)
    }
    .buttonStyle(.plain)
  }

  /// "Dec 1" from an ISO date.
  static func shortDay(_ iso: String) -> String {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let date = parser.date(from: iso) else { return t("next month") }
    let f = DateFormatter()
    f.locale = Locale(identifier: L10n.lang)
    f.setLocalizedDateFormatFromTemplate("MMMd")
    f.timeZone = TimeZone(identifier: "UTC")
    return f.string(from: date)
  }
}
