import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Entry point of "Save to Dinner Shelf" in the Share menu. Reads what was shared and shows the
/// SwiftUI sheet, which reads the recipe and saves it without leaving the app the person is in.
final class ShareViewController: UIViewController {
  private let model = ShareModel()

  // Over the app the person shares from, so it stays visible behind our own bottom card,
  // instead of the system's full-height sheet.
  override init(nibName: String?, bundle: Bundle?) {
    super.init(nibName: nibName, bundle: bundle)
    modalPresentationStyle = .overFullScreen
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    modalPresentationStyle = .overFullScreen
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
    model.close = { [weak self] in
      self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
    model.openApp = { [weak self] url in self?.openHostApp(url) }

    let host = UIHostingController(rootView: ShareView(model: model))
    host.view.backgroundColor = .clear
    addChild(host)
    view.addSubview(host.view)
    host.view.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      host.view.topAnchor.constraint(equalTo: view.topAnchor),
      host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
    host.didMove(toParent: self)

    Task { await loadInput() }
  }

  /// A link (TikTok, Instagram, a recipe site), text with a link inside, or up to 6 screenshots.
  private func loadInput() async {
    let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
    var link: URL?
    var text = items.compactMap { $0.attributedContentText?.string }.joined(separator: " ")
    var images: [UIImage] = []

    for provider in items.flatMap({ $0.attachments ?? [] }) {
      if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
        let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL
      {
        if url.isFileURL, let image = UIImage(contentsOfFile: url.path) {
          images.append(image)
        } else if !url.isFileURL, link == nil {
          link = url
        }
      } else if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
        if let image = await loadImage(provider) { images.append(image) }
      } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
        let shared = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String
      {
        text += " " + shared
      }
    }
    let foundLink = link
    let foundText = text
    let foundImages = Array(images.prefix(6))
    await MainActor.run { model.start(link: foundLink, text: foundText, images: foundImages) }
  }

  private func loadImage(_ provider: NSItemProvider) async -> UIImage? {
    guard let item = try? await provider.loadItem(forTypeIdentifier: UTType.image.identifier) else { return nil }
    if let image = item as? UIImage { return image }
    if let url = item as? URL, let data = try? Data(contentsOf: url) { return UIImage(data: data) }
    if let data = item as? Data { return UIImage(data: data) }
    return nil
  }

  /// Extensions can't open URLs directly; the app found up the responder chain can.
  private func openHostApp(_ url: URL) {
    var responder: UIResponder? = self
    while let current = responder {
      if let application = current as? UIApplication {
        application.open(url)
        break
      }
      responder = current.next
    }
    extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
  }
}
