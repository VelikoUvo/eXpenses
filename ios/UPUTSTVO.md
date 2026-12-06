# eXpenses za iPhone (samo za ličnu upotrebu, bez App Store-a)

## Kako je napravljena
- Isti interfejs kao Android: fajlovi iz `android/assets/www/` ulaze u aplikaciju nepromenjeni.
- `ios/App/*.swift` je ono što je na Androidu Java: prikaz (WKWebView), baza (SQLite), preuzimanje računa,
  bekap u iCloud Drive / Fajlove, deljenje, štampa, podsetnici.
- `ios/ios-web/ios.js` je most `window.Android`. iPhone ne dozvoljava da JS sinhrono dobije odgovor
  od Swift-a, pa je cela baza u memoriji stranice (kao `web/www/web.js`), a svaka izmena se odmah upisuje u SQLite.
- `ios/ios-web/ios.css` sakriva ono što na iPhone-u još ne radi (SFTP).

## Pravljenje
Na Linuxu može sa xtool-om (vidi dole), a GitHub je pravi i na svom Mac-u (Xcode):
- kod je u **javnom** repozitorijumu `github.com/VelikoUvo/expenses-iphone` (samo `ios/`,
  `android/assets/www/`, `.github/` — vidi `.gitignore`; ključevi, lozinke i bekap nikad ne idu tamo),
- posle svakog `git push` GitHub (`.github/workflows/ios.yml`) na svom Mac-u napravi `eXpenses.ipa`
  (nepotpisan) i stavi ga u izdanje **„najnovije“** (Releases).
- Nova verzija: podigni `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` u `ios/project.yml`, pa
  ```bash
  git add -A && git commit -m "opis" && git push
  ```
- Javni repozitorijum: pravljenje je besplatno i neograničeno; .ipa može da skine svako (u njoj nema podataka).

### Pravljenje na Linuxu (xtool)
`Package.swift` + `xtool.yml` + `xtool-Info.plist` (verzije u njemu drži usklađene sa `project.yml`):
```bash
cd ios && source ~/.local/share/swiftly/env.sh && xtool dev build -c release
```
Rezultat: `ios/xtool/eXpenses.app`. Za `.ipa` (`--ipa`) treba `zip`.
`xtool dev` (instaliranje) sa besplatnim Apple ID-jem pada („maximum number of registered iPhone devices“),
zato se `.ipa` instalira **iloader**-om (iloader.app): telefon kablom, prijava Apple ID-jem, izaberi svoj `.ipa`.
Potpis važi 7 dana — posle toga ponovo isto, podaci ostaju.

## Instaliranje na iPhone (SideStore, besplatan Apple ID)
SideStore potpisuje aplikaciju tvojim Apple ID-jem direktno na telefonu. Tačne korake i alate za prvo
podešavanje vidi na **docs.sidestore.io** (menjaju se sa verzijama iOS-a). Ukratko:
1. Jednom, sa računarom (radi i sa Linuxa): instaliraš SideStore na iPhone i napraviš „pairing“ fajl.
2. Na iPhone-u: Podešavanja → Privatnost i bezbednost → **Developer Mode** uključi (traži restart).
3. Preuzmi `eXpenses.ipa` iz izdanja „najnovije“ (link: github.com/VelikoUvo/expenses-iphone/releases/download/najnovije/eXpenses.ipa) → Podeli → SideStore,
   ili u SideStore-u: My Apps → „+“ → izaberi fajl.
4. **Potpis važi 7 dana.** SideStore ga obnavlja sam (uz svoj VPN dodatak); ako zaboraviš, aplikacija se ne
   otvara dok ne klikneš „Refresh“ u SideStore-u — podaci ostaju.
5. Nova verzija: isto kao korak 3; podaci ostaju.

Sa plaćenim Apple Developer nalogom (99 USD/god.) nema obnavljanja na 7 dana i može widget.

## Šta (još) ne radi na iPhone-u
- widget (za besplatan Apple ID ne može da deli podatke sa aplikacijom),
- bekap na Linux server (SFTP) — za sada bekap ide u iCloud Drive / Fajlove,
- prepoznavanje rominga i zemlje mreže (iPhone to ne daje) — zemlja se bira ručno u Podešavanjima,
- „Nazad“ je prevlačenje od leve ivice ekrana.

## Prelazak sa Androida
Na Androidu: Podešavanja → Napredno → bekap u fajl (ili deljenje bekapa), prebaci `.json` u iCloud Drive,
pa na iPhone-u: Podešavanja → Napredno → **Vrati iz bekapa…**
