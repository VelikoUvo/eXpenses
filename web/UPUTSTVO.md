# eXpenses — web pregled fiskalnih računa

Web stranica koja prikazuje iste podatke kao Android aplikacija: račune (sa celim tekstom računa), kategorije, analizu, prodavce i ušteđevinu. Podatke čita iz bekapa koji telefon automatski šalje na ovu mašinu (Podešavanja → Bekap na Linux server) i sama se osvežava kad stigne novi bekap. Služi samo za pregled — skeniranje i izmene se rade na telefonu.

## Probno pokretanje

```bash
cd ~/projekti/fiskalni_racuni/web
FR_PASSWORD=NEKA-LOZINKA ./pokreni.sh
```

Otvori u pregledaču `http://localhost:8765` (sa drugog uređaja: `http://<IP ili Tailscale ime mašine>:8765`). Pregledač traži korisničko ime (bilo koje) i lozinku.

## Da radi stalno, i posle restarta

```bash
cd ~/projekti/fiskalni_racuni/web
cp troskovi.service.primer troskovi.service      # troskovi.service nije u git-u (sadrži lozinku)
nano troskovi.service                            # promeni FR_PASSWORD
cp troskovi.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now troskovi
loginctl enable-linger $USER                        # da radi i kad nisi ulogovan
```

Status: `systemctl --user status troskovi`

## Napomene
- Putanja bekapa je podrazumevano `~/bekap/fiskalni-racuni-bekap.json` — ista kao predlog u aplikaciji. Ako si u aplikaciji upisao drugu, promeni `--backup` (u `pokreni.sh` i `troskovi.service`).
- Ako je uključen firewall: `sudo ufw allow 8765/tcp` (ili samo za Tailscale: `sudo ufw allow in on tailscale0 to any port 8765`).
- Veza je obična HTTP. Za pristup van kuće koristi Tailscale (saobraćaj je već šifrovan), a ne prosleđivanje porta na ruteru. Za HTTPS preko Tailscale-a: `tailscale serve --bg 8765`.
