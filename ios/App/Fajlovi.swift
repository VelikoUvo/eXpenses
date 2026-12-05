import Foundation
import WebKit

/// Servira app://localhost/… iz aplikacije: prvo folder „ios-web“ (samo za iPhone), pa „www“
/// (kopija android/assets/www, ista kao na Androidu) — isto pravilo kao web server „Troškovi“.
final class Fajlovi: NSObject, WKURLSchemeHandler {
    private static let tipovi: [String: String] = [
        "html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json",
        "wasm": "application/wasm", "png": "image/png", "jpg": "image/jpeg", "svg": "image/svg+xml",
        "woff2": "font/woff2", "woff": "font/woff", "ttf": "font/ttf", "txt": "text/plain", "gz": "application/gzip",
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var put = url.path.removingPercentEncoding ?? url.path
        while put.hasPrefix("/") { put.removeFirst() }
        if put.isEmpty { put = "index.html" }
        if put.contains("..") { return nije(task, url) }
        let koren = Bundle.main.resourceURL!
        let kandidati = [koren.appendingPathComponent("ios-web").appendingPathComponent(put),
                         koren.appendingPathComponent("www").appendingPathComponent(put)]
        guard let f = kandidati.first(where: { FileManager.default.fileExists(atPath: $0.path) }),
              let data = try? Data(contentsOf: f) else { return nije(task, url) }
        let ext = f.pathExtension.lowercased()
        var tip = Self.tipovi[ext] ?? "application/octet-stream"
        if tip.hasPrefix("text/") || tip == "application/json" { tip += "; charset=utf-8" }
        let r = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                headerFields: ["Content-Type": tip, "Content-Length": String(data.count), "Cache-Control": "no-cache"])!
        task.didReceive(r)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { }

    private func nije(_ task: WKURLSchemeTask, _ url: URL) {
        let r = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
        task.didReceive(r)
        task.didReceive(Data())
        task.didFinish()
    }
}
