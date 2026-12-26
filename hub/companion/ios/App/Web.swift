import SwiftUI
import WebKit

/// Das ganze RED Loop. Fremde Seiten öffnet Safari.
struct Web: UIViewRepresentable {
    let address: String
    func makeCoordinator() -> Guard { Guard(host: URL(string: address)?.host) }
    func makeUIView(context: Context) -> WKWebView {
        let view = WKWebView()
        view.navigationDelegate = context.coordinator; view.allowsBackForwardNavigationGestures = true
        if let url = URL(string: address) { view.load(URLRequest(url: url)) }
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
    final class Guard: NSObject, WKNavigationDelegate {
        let host: String?
        init(host: String?) { self.host = host }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, url.host != host, ["http", "https"].contains(url.scheme ?? "") else { return decisionHandler(.allow) }
            UIApplication.shared.open(url); decisionHandler(.cancel)
        }
    }
}
