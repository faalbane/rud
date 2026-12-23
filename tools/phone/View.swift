// What a link opens in inside another app (X, Instagram, a mail): a web view under a title bar. No tabs, no new windows, no downloads, and with "private" a storage that forgets.
import UIKit
import WebKit

@main final class App: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    let w = UIWindow(frame: UIScreen.main.bounds); w.rootViewController = Page(); w.makeKeyAndVisible(); window = w; return true
  }
}

final class Page: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad(); view.backgroundColor = .black
    let said = CommandLine.arguments, c = WKWebViewConfiguration(); if said.contains("private") { c.websiteDataStore = .nonPersistent() }; c.applicationNameForUserAgent = said.contains("chrome") ? "CriOS/143.0.7499.108 Mobile/15E148 Safari/604.1" : "Mobile/15E148 Twitter for iPhone/11.50"
    if !said.contains("inline") { c.allowsInlineMediaPlayback = true }
    let web = WKWebView(frame: .zero, configuration: c), bar = UILabel(); web.isInspectable = true; web.allowsBackForwardNavigationGestures = true
    bar.text = "faalbane.github.io"; bar.textAlignment = .center; bar.textColor = .white; bar.font = .systemFont(ofSize: 15, weight: .semibold); bar.backgroundColor = .black
    for v in [bar, web] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }; let s = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([bar.topAnchor.constraint(equalTo: s.topAnchor), bar.leadingAnchor.constraint(equalTo: view.leadingAnchor), bar.trailingAnchor.constraint(equalTo: view.trailingAnchor), bar.heightAnchor.constraint(equalToConstant: 44),
      web.topAnchor.constraint(equalTo: bar.bottomAnchor), web.leadingAnchor.constraint(equalTo: view.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.trailingAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor)])
    if let u = said.last.flatMap({ URL(string: $0) }) { web.load(URLRequest(url: u)) }
  }
}
