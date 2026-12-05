import UIKit
import WebKit

/// Sajt Poreske uprave unutar aplikacije (kad QR nije čitljiv): popuni formu podacima sa računa
/// i čeka da se pojavi račun; tada stranicu vraća aplikaciji i zatvara se. Isto kao openOverlay na Androidu.
final class PursPregled: UIViewController, WKNavigationDelegate {
    private let url: URL, popuni: String, naslov: String, zatvoriTekst: String
    private var web: WKWebView!
    private var popunjeno = false, kraj = false
    var gotovo: ((String?, String?) -> Void)?

    private static let PREPOZNAJ =
        "(function(){var t=document.body?(document.body.innerText||''):'';" +
        "if(!/=+\\s*(ФИСКАЛНИ РАЧУН|FISKALNI RA[ČC]UN)\\s*=+/i.test(t))return '';" +
        "return location.href+'\\n'+document.documentElement.outerHTML;})()"

    init(url: URL, popuni: String, naslov: String, zatvori: String) {
        self.url = url; self.popuni = popuni; self.naslov = naslov; self.zatvoriTekst = zatvori
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        let plava = UIColor(red: 0x2b / 255.0, green: 0x3b / 255.0, blue: 0xd3 / 255.0, alpha: 1)
        view.backgroundColor = plava
        let traka = UIView(); traka.backgroundColor = plava
        let l = UILabel(); l.text = naslov; l.textColor = .white; l.font = .systemFont(ofSize: 14); l.numberOfLines = 2
        let b = UIButton(type: .system); b.setTitle(zatvoriTekst, for: .normal); b.setTitleColor(.white, for: .normal)
        b.addTarget(self, action: #selector(zatvori), for: .touchUpInside)
        web = WKWebView(frame: .zero)
        web.navigationDelegate = self
        web.customUserAgent = GlavniEkran.UA
        web.backgroundColor = .white
        for v in [traka, l, b, web!] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false }
        view.addSubview(traka); traka.addSubview(l); traka.addSubview(b); view.addSubview(web)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            traka.topAnchor.constraint(equalTo: g.topAnchor), traka.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            traka.trailingAnchor.constraint(equalTo: view.trailingAnchor), traka.heightAnchor.constraint(equalToConstant: 52),
            l.leadingAnchor.constraint(equalTo: traka.leadingAnchor, constant: 12), l.centerYAnchor.constraint(equalTo: traka.centerYAnchor),
            l.trailingAnchor.constraint(lessThanOrEqualTo: b.leadingAnchor, constant: -8),
            b.trailingAnchor.constraint(equalTo: traka.trailingAnchor, constant: -12), b.centerYAnchor.constraint(equalTo: traka.centerYAnchor),
            web.topAnchor.constraint(equalTo: traka.bottomAnchor), web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        b.setContentCompressionResistancePriority(.required, for: .horizontal)
        web.load(URLRequest(url: url))
        proveri()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if !popunjeno && !popuni.isEmpty { popunjeno = true; webView.evaluateJavaScript(popuni, completionHandler: nil) }
    }

    private func proveri() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
            guard let s = self, !s.kraj else { return }
            s.web.evaluateJavaScript(Self.PREPOZNAJ) { v, _ in
                let t = (v as? String) ?? ""
                if let nl = t.firstIndex(of: "\n") {
                    s.zavrsi(String(t[..<nl]), String(t[t.index(after: nl)...]))
                } else { s.proveri() }
            }
        }
    }

    private func zavrsi(_ adresa: String?, _ html: String?) {
        if kraj { return }
        kraj = true
        dismiss(animated: true) { self.gotovo?(adresa, html) }
    }

    @objc private func zatvori() { zavrsi(nil, nil) }
}
