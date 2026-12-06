# eXpenses — fiskalni računi i troškovi

Aplikacija za skeniranje i pregled fiskalnih računa (Srbija, PURS QR kod), sa analizom troškova,
budžetom, putovanjima, garancijama i ponavljajućim troškovima. Svi podaci su samo na telefonu.

| Folder | Šta je |
|---|---|
| `android/` | Android aplikacija: interfejs je HTML/JS u `android/assets/www/` (WebView), Java deo u `android/src/` |
| `ios/` | iPhone verzija (Swift + WKWebView, isti `android/assets/www/`), za ličnu upotrebu preko SideStore-a — `ios/UPUTSTVO.md` |
| `web/` | „Troškovi“: web pregled bekapa na računaru (samo standardni Python) — `web/UPUTSTVO.md` |

## Pravljenje
- **Android:** `cd android && ./build.sh` (bez Gradle-a: `aapt2`, `javac`, `dx.jar`, `uber-apk-signer.jar`
  iz `$SDK`, podrazumevano `~/android-sdk`). Ključevi za potpisivanje i lozinke (`*.jks`, `android/potpis.env`)
  nisu u repozitorijumu.
- **iPhone:** pravi ga GitHub Actions (`.github/workflows/ios.yml`) posle svakog `git push` koji menja
  `ios/` ili `android/assets/www/`; `.ipa` je u izdanju „najnovije“ (Releases).
