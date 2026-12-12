import SwiftUI
import WebKit

@main
struct CashflowFXApp: App {
    var body: some Scene {
        WindowGroup {
            LocalWebView()
                .ignoresSafeArea(.container, edges: .bottom)
        }
    }
}

struct LocalWebView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        let web = WKWebView(frame: .zero, configuration: cfg)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.96, green: 0.97, blue: 0.98, alpha: 1)
        #if DEBUG
        if #available(iOS 16.4, *) {
            web.isInspectable = true // Enable Safari Web Inspector debugging
        }
        #endif
        if let url = Bundle.main.url(forResource: "index", withExtension: "html") {
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
