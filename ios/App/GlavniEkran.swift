import UIKit
import WebKit
import UniformTypeIdentifiers
import UserNotifications

/// Ceo interfejs je web (isti fajlovi kao na Androidu, android/assets/www); ovo je most window.Android.
final class GlavniEkran: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate,
                         UIDocumentPickerDelegate, UIGestureRecognizerDelegate {
    let baza = Baza()
    var web: WKWebView!
    private let gornja = UIView(), donja = UIView()
    private var tamno = false
    private var birac: String = ""          // "folder" | "import" | "export"
    private var skriveni: [WKWebView] = []  // fetchRendered
    private var purs: PursPregled?

    static let UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"

    override var preferredStatusBarStyle: UIStatusBarStyle { tamno ? .lightContent : .darkContent }

    func lang() -> String { baza.kvGet("lang") }
    func tr(_ sr: String, _ en: String, _ sq: String) -> String { lang() == "en" ? en : lang() == "sq" ? sq : sr }

    // ------------------------------------------------------------------ prikaz
    override func viewDidLoad() {
        super.viewDidLoad()
        let d = UserDefaults.standard
        let st = UIColor(hex: d.string(forKey: "barStatus") ?? "#e7eae8"), nv = UIColor(hex: d.string(forKey: "barNav") ?? "#ffffff")
        tamno = d.bool(forKey: "barDark")
        gornja.backgroundColor = st; donja.backgroundColor = nv; view.backgroundColor = nv

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(Fajlovi(), forURLScheme: "app")
        cfg.allowsInlineMediaPlayback = true                  // video sa kamere unutar stranice (skener)
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.userContentController.add(Slaba(self), name: "most")
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = nv
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        if #available(iOS 16.4, *) { web.isInspectable = true }

        for v in [gornja, donja, web!] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            gornja.topAnchor.constraint(equalTo: view.topAnchor), gornja.bottomAnchor.constraint(equalTo: g.topAnchor),
            gornja.leadingAnchor.constraint(equalTo: view.leadingAnchor), gornja.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            donja.topAnchor.constraint(equalTo: g.bottomAnchor), donja.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            donja.leadingAnchor.constraint(equalTo: view.leadingAnchor), donja.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.topAnchor.constraint(equalTo: g.topAnchor), web.bottomAnchor.constraint(equalTo: g.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: g.leadingAnchor), web.trailingAnchor.constraint(equalTo: g.trailingAnchor),
        ])

        // prevlačenje od levog ivice = „nazad“ (kao dugme Nazad na Androidu)
        let ivica = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(nazad(_:)))
        ivica.edges = .left
        ivica.delegate = self
        view.addGestureRecognizer(ivica)

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(uPozadinu), name: UIApplication.didEnterBackgroundNotification, object: nil)

        ucitaj()
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool { true }

    @objc private func nazad(_ g: UIScreenEdgePanGestureRecognizer) {
        if g.state == .ended && g.translation(in: view).x > 60 { js("window.__IOS && __IOS.back()") }
    }

    /// Skripte se prave iznova pri svakom učitavanju: u njima je trenutno stanje baze.
    private func ucitaj() {
        let uc = web.configuration.userContentController
        uc.removeAllUserScripts()
        let most = (try? String(contentsOf: Bundle.main.url(forResource: "ios", withExtension: "js", subdirectory: "ios-web")!)) ?? ""
        uc.addUserScript(WKUserScript(source: "window.__IOS_DB=" + baza.sveKaoJson() + ";\n" + most,
                                      injectionTime: .atDocumentStart, forMainFrameOnly: true))
        uc.addUserScript(WKUserScript(source: "(function(){var l=document.createElement('link');l.rel='stylesheet';l.href='ios.css';document.head.appendChild(l)})()",
                                      injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        web.load(URLRequest(url: URL(string: "app://localhost/index.html")!))
    }

    /// Ako prikaz pukne (npr. premalo memorije), pokreni ga ponovo sa svežom bazom.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === web { ucitaj() }
    }

    @objc private func uPozadinu() {
        let app = UIApplication.shared
        var task: UIBackgroundTaskIdentifier = .invalid
        task = app.beginBackgroundTask { app.endBackgroundTask(task); task = .invalid }
        js("window.__IOS && __IOS.pause()")
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
    }

    func js(_ code: String) { DispatchQueue.main.async { self.web.evaluateJavaScript(code, completionHandler: nil) } }

    /// Poziv JS funkcije sa argumentima (bezbedno pretvorenim u JSON).
    func zovi(_ f: String, _ args: Any...) {
        let a = (try? JSONSerialization.data(withJSONObject: args)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
        js("window.__IOS && __IOS.\(f).apply(null, \(a))")
    }

    // ------------------------------------------------------------------ kamera, linkovi
    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == "localhost" ? .grant : .prompt)
    }

    func webView(_ webView: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return decisionHandler(.cancel) }
        if u.scheme == "app" || u.scheme == "about" || u.scheme == "blob" || u.scheme == "data" { return decisionHandler(.allow) }
        UIApplication.shared.open(u)
        decisionHandler(.cancel)
    }

    /// window.open (npr. link iz računa) → Safari
    func webView(_ webView: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures w: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, u.scheme == "https" || u.scheme == "http" { UIApplication.shared.open(u) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: tr("Otkaži", "Cancel", "Anulo"), style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }

    // ------------------------------------------------------------------ poruke iz JS-a (ios.js)
    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let op = m["op"] as? String else { return }
        let s = { (k: String) in (m[k] as? String) ?? "" }
        switch op {
        case "put": if let r = m["row"] as? [String: Any] { baza.put(r) }
        case "del": if let id = (m["id"] as? NSNumber)?.int64Value { baza.delete(id) }
        case "kv": baza.kvSet(s("k"), s("v"))
        case "bulk": baza.bulk(rows: (m["rows"] as? [[String: Any]]) ?? [], kv: (m["kv"] as? [String: Any]) ?? [:])
        case "fetch": preuzmi(url: s("url"), id: s("id"), body: m["body"] as? String, ct: s("ct"))
        case "fetchRendered": preuzmiIscrtano(url: s("url"), id: s("id"))
        case "purs": otvoriPurs(url: s("url"), fill: s("fill"))
        case "chooseFolder": izaberi("folder", UIDocumentPickerViewController(forOpeningContentTypes: [.folder]))
        case "writeBackup": upisiBekap(json: s("json"), ime: s("name"))
        case "exportFile":
            if let f = privremeni(ime: s("name"), podaci: Data(s("json").utf8)) {
                izaberi("export", UIDocumentPickerViewController(forExporting: [f], asCopy: true))
            }
        case "importFile": izaberi("import", UIDocumentPickerViewController(forOpeningContentTypes: [.json, .plainText, .data], asCopy: true))
        case "shareFile":
            let podaci = m["b64"] != nil ? (Data(base64Encoded: s("b64"), options: .ignoreUnknownCharacters) ?? Data()) : Data(s("text").utf8)
            if let f = privremeni(ime: s("name"), podaci: podaci) { podeli([f]) }
        case "shareText": podeli([s("text")])
        case "copy": UIPasteboard.general.string = s("text")
        case "print": stampaj(html: s("html"), ime: s("name"))
        case "open": if let u = URL(string: s("url")) { UIApplication.shared.open(u) }
        case "vibrate": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "bars": trake(status: s("status"), nav: s("nav"), dark: (m["dark"] as? Bool) ?? false)
        case "reminders": Podsetnici.zakazi(json: s("json"))
        case "notify": Podsetnici.odmah(id: s("id"), naslov: s("title"), tekst: s("text"))
        case "askNotifications": Podsetnici.traziDozvolu()
        default: NSLog("most: nepoznato \(op)")
        }
    }

    private func trake(status: String, nav: String, dark: Bool) {
        let d = UserDefaults.standard
        d.set(status, forKey: "barStatus"); d.set(nav, forKey: "barNav"); d.set(dark, forKey: "barDark")
        gornja.backgroundColor = UIColor(hex: status)
        donja.backgroundColor = UIColor(hex: nav)
        view.backgroundColor = UIColor(hex: nav)
        web.backgroundColor = UIColor(hex: nav)
        tamno = dark
        setNeedsStatusBarAppearanceUpdate()
    }

    // ------------------------------------------------------------------ preuzimanje računa
    private func preuzmi(url: String, id: String, body: String?, ct: String) {
        guard let u = URL(string: url), u.scheme == "https" else { return zovi("fetched", id, false, "Dozvoljen je samo https link") }
        var r = URLRequest(url: u, timeoutInterval: 20)
        r.setValue(Self.UA, forHTTPHeaderField: "User-Agent")
        if let b = body {
            r.httpMethod = "POST"
            r.httpBody = Data(b.utf8)
            r.setValue(ct, forHTTPHeaderField: "Content-Type")
            r.setValue("application/json, text/plain, */*", forHTTPHeaderField: "Accept")
        } else {
            r.setValue("text/html,application/xhtml+xml", forHTTPHeaderField: "Accept")
            r.setValue("sr-RS,sr;q=0.9", forHTTPHeaderField: "Accept-Language")
        }
        URLSession.shared.dataTask(with: r) { data, resp, err in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let txt = data.map { String(data: $0, encoding: .utf8) ?? String(decoding: $0, as: UTF8.self) } ?? ""
            if let e = err { self.zovi("fetched", id, false, "\(type(of: e)): \(e.localizedDescription)") }
            else if code >= 400 { self.zovi("fetched", id, false, body != nil ? "HTTP \(code) \(txt)" : "HTTP \(code)") }
            else { self.zovi("fetched", id, true, txt) }
        }.resume()
    }

    /// Stranica koja se sama iscrtava JavaScript-om: učita se u nevidljivom prikazu dok se ne pojavi račun.
    private func preuzmiIscrtano(url: String, id: String) {
        guard url.hasPrefix("https://"), let u = URL(string: url) else { return zovi("fetched", id, false, "samo https") }
        let hw = WKWebView(frame: CGRect(x: 0, y: 0, width: 4, height: 4))
        hw.alpha = 0
        hw.customUserAgent = Self.UA
        view.addSubview(hw)
        skriveni.append(hw)
        hw.load(URLRequest(url: u))
        var pokusaj = 0
        func proveri() {
            hw.evaluateJavaScript("document.documentElement ? document.documentElement.outerHTML : ''") { v, _ in
                let html = (v as? String) ?? ""
                pokusaj += 1
                let gotovo = html.contains("ФИСКАЛНИ РАЧУН") || html.contains("FISKALNI RA") || html.contains("није пронађен")
                if gotovo || pokusaj >= 25 {
                    self.zovi("fetched", id, !html.isEmpty, html)
                    hw.removeFromSuperview()
                    self.skriveni.removeAll { $0 === hw }
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.8, execute: proveri)
                }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8, execute: proveri)
    }

    private func otvoriPurs(url: String, fill: String) {
        guard url.hasPrefix("https://suf.purs.gov.rs/") || url.hasPrefix("https://suf.poreskaupravars.org/"), let u = URL(string: url) else { return }
        purs?.dismiss(animated: false)
        let p = PursPregled(url: u, popuni: fill, naslov: tr("Proveri podatke i pokreni proveru na sajtu Poreske uprave",
                                                            "Check the data and start the check on the Tax Administration site",
                                                            "Kontrollo të dhënat dhe nis verifikimin në faqen e tatimeve"),
                            zatvori: tr("Zatvori", "Close", "Mbyll"))
        p.gotovo = { [weak self] adresa, html in
            self?.purs = nil
            if let a = adresa { self?.zovi("pursPage", a, html ?? "") } else { self?.zovi("pursClosed") }
        }
        p.modalPresentationStyle = .fullScreen
        purs = p
        present(p, animated: true)
    }

    // ------------------------------------------------------------------ fajlovi: bekap, izvoz, vraćanje
    private func izaberi(_ vrsta: String, _ p: UIDocumentPickerViewController) {
        birac = vrsta
        p.delegate = self
        present(p, animated: true)
    }

    func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let u = urls.first else { return }
        switch birac {
        case "folder":
            let ok = u.startAccessingSecurityScopedResource()
            defer { if ok { u.stopAccessingSecurityScopedResource() } }
            if let b = try? u.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
                UserDefaults.standard.set(b, forKey: "bekapFolder")
                zovi("folderChosen", Self.izvor(u))
            } else {
                zovi("backupWritten", false, tr("Ne mogu da zapamtim folder", "Cannot remember the folder", "Nuk mund ta mbaj mend dosjen"), "")
            }
        case "import":
            let ok = u.startAccessingSecurityScopedResource()
            defer { if ok { u.stopAccessingSecurityScopedResource() } }
            if let t = try? String(contentsOf: u, encoding: .utf8) { zovi("importText", t) }
            else { zovi("importText", "x") }
        case "export":
            zovi("backupDone", true, tr("Bekap je sačuvan", "Backup saved", "Kopja u ruajt"))
        default: break
        }
    }

    static func izvor(_ u: URL) -> String {
        let p = u.path
        if p.contains("Mobile Documents") { return "iCloud Drive" }
        if p.contains("/File Provider Storage") || p.contains("/Containers/Shared/AppGroup") { return "Na mom iPhone-u" }
        return "Fajlovi"
    }

    private func upisiBekap(json: String, ime: String) {
        guard let b = UserDefaults.standard.data(forKey: "bekapFolder") else {
            return zovi("backupWritten", false, tr("Folder za bekap nije izabran", "No backup folder chosen", "Nuk është zgjedhur dosja"), "")
        }
        DispatchQueue.global(qos: .utility).async {
            var stale = false
            do {
                let folder = try URL(resolvingBookmarkData: b, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
                let ok = folder.startAccessingSecurityScopedResource()
                defer { if ok { folder.stopAccessingSecurityScopedResource() } }
                if stale, let nb = try? folder.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
                    UserDefaults.standard.set(nb, forKey: "bekapFolder")
                }
                let cilj = folder.appendingPathComponent(ime)
                var greska: Error?
                var cErr: NSError?
                NSFileCoordinator().coordinate(writingItemAt: cilj, options: .forReplacing, error: &cErr) { u in
                    do { try Data(json.utf8).write(to: u, options: .atomic) } catch { greska = error }
                }
                if let e = greska ?? cErr { throw e }
                self.zovi("backupWritten", true, "", ime)
            } catch {
                self.zovi("backupWritten", false, self.tr("Ne mogu da upišem bekap — izaberi folder ponovo (", "Cannot write the backup — choose the folder again (", "Nuk mund të shkruaj kopjen — zgjidh dosjen sërish (") + error.localizedDescription + ")", "")
            }
        }
    }

    private func privremeni(ime: String, podaci: Data) -> URL? {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("share", isDirectory: true)
        try? FileManager.default.removeItem(at: dir)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let cisto = ime.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
        let f = dir.appendingPathComponent(cisto.isEmpty ? "fajl" : cisto)
        do { try podaci.write(to: f); return f } catch { return nil }
    }

    private func podeli(_ stvari: [Any]) {
        let a = UIActivityViewController(activityItems: stvari, applicationActivities: nil)
        a.popoverPresentationController?.sourceView = view
        a.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 40, width: 1, height: 1)
        present(a, animated: true)
    }

    /// Sistemski dijalog za štampu — u njemu je i čuvanje kao PDF (dva prsta raširiti na pregledu → Podeli).
    private func stampaj(html: String, ime: String) {
        let pc = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = ime
        info.outputType = .grayscale
        pc.printInfo = info
        pc.printFormatter = UIMarkupTextPrintFormatter(markupText: html)
        pc.present(animated: true)
    }
}

/// Bez ovoga WKUserContentController drži jak pokazivač na ekran.
final class Slaba: NSObject, WKScriptMessageHandler {
    weak var cilj: WKScriptMessageHandler?
    init(_ c: WKScriptMessageHandler) { cilj = c }
    func userContentController(_ uc: WKUserContentController, didReceive m: WKScriptMessage) { cilj?.userContentController(uc, didReceive: m) }
}

extension UIColor {
    convenience init(hex: String) {
        var h = hex.trimmingCharacters(in: .whitespaces)
        if h.hasPrefix("#") { h.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: h).scanHexInt64(&v)
        if h.count == 3 { v = ((v & 0xF00) << 8 | (v & 0xF0) << 4 | (v & 0xF)) * 0x11 }
        self.init(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
    }
}
