#!/usr/bin/env python3
"""eXpenses — web pregled fiskalnih računa.

Mali web server (samo standardna Python biblioteka) koji prikazuje podatke iz bekapa
koji Android aplikacija šalje na ovu mašinu preko SFTP-a.

Pokretanje:
    ./venv/bin/python troskovi.py --backup ~/bekap/fiskalni-racuni-bekap.json --port 8765 --password tajna

Zatim u pregledaču: http://<adresa-mašine>:8765  (korisničko ime je bilo šta, lozinka je --password)
"""
import argparse
import base64
import hmac
import json
import mimetypes
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
WWW = HERE / "www"                                   # samo za web: index.html, web.js, web-after.js, web.css
ZAJEDNICKO = HERE.parent / "android" / "assets" / "www"  # isti fajlovi kao u Android aplikaciji
FOLDERI = (WWW, ZAJEDNICKO)                          # prvo se traži u www/, pa u aplikaciji
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("application/javascript", ".js")


def load_backup(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f), os.path.getmtime(path)
    except FileNotFoundError:
        return {"items": [], "data": {}, "missing": True}, 0
    except Exception as e:  # npr. fajl se upravo upisuje
        return {"items": [], "data": {}, "error": str(e)}, 0


def nadji_fajl(path):
    """Statični fajl iz www/ ili iz aplikacije (bez izlaska iz foldera)."""
    for folder in FOLDERI:
        f = (folder / path.lstrip("/")).resolve()
        if f.is_relative_to(folder.resolve()) and f.is_file():
            return f
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "eXpenses/1.0"

    def log_message(self, fmt, *args):
        if self.server.verbose:
            super().log_message(fmt, *args)

    def authorized(self):
        pw = self.server.password
        if not pw:
            return True
        h = self.headers.get("Authorization", "")
        if h.startswith("Basic "):
            try:
                user_pw = base64.b64decode(h[6:]).decode("utf-8")
                given = user_pw.split(":", 1)[1] if ":" in user_pw else ""
                return hmac.compare_digest(given, pw)
            except Exception:
                return False
        return False

    def send(self, code, body, ctype, extra=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.authorized():
            self.send(401, "Potrebna je lozinka", "text/plain; charset=utf-8",
                      {"WWW-Authenticate": 'Basic realm="eXpenses", charset="UTF-8"'})
            return
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            data, mtime = load_backup(self.server.backup)
            html = (WWW / "index.html").read_text(encoding="utf-8")
            # podaci se ugrađuju direktno u stranicu; "</" se zaštićuje da ne zatvori <script>
            payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
            inject = f"<script>window.__BACKUP={payload};window.__BACKUP_MTIME={mtime};</script>"
            self.send(200, html.replace("<!--BACKUP-->", inject), "text/html; charset=utf-8")
            return
        if path == "/api/mtime":
            _, mtime = load_backup(self.server.backup)
            self.send(200, json.dumps({"mtime": mtime}), "application/json")
            return
        if path == "/api/backup":
            data, _ = load_backup(self.server.backup)
            self.send(200, json.dumps(data, ensure_ascii=False), "application/json; charset=utf-8")
            return
        f = nadji_fajl(path)
        if f is None:
            self.send(404, "Nema", "text/plain; charset=utf-8")
            return
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype == "application/javascript":
            ctype += "; charset=utf-8"
        self.send(200, f.read_bytes(), ctype)


def main():
    ap = argparse.ArgumentParser(description="eXpenses — web pregled bekapa fiskalnih računa")
    ap.add_argument("--backup", default=os.path.expanduser("~/bekap/fiskalni-racuni-bekap.json"),
                    help="putanja do bekap fajla koji šalje telefon")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--host", default="0.0.0.0", help="0.0.0.0 = sve mreže, 127.0.0.1 = samo ova mašina")
    ap.add_argument("--password", default=os.environ.get("FR_PASSWORD", ""),
                    help="lozinka za pristup (ili promenljiva FR_PASSWORD); prazno = bez lozinke")
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args()
    srv = ThreadingHTTPServer((a.host, a.port), Handler)
    srv.backup = os.path.expanduser(a.backup)
    srv.password = a.password
    srv.verbose = a.verbose
    if not os.path.exists(srv.backup):
        print(f"Upozorenje: bekap još ne postoji ({srv.backup}). Stranica će biti prazna dok telefon ne pošalje bekap.",
              file=sys.stderr)
    if not a.password:
        print("Upozorenje: radi bez lozinke. Dodaj --password ako mašini pristupaju i drugi.", file=sys.stderr)
    print(f"eXpenses: http://{'localhost' if a.host in ('0.0.0.0', '127.0.0.1') else a.host}:{a.port}  (bekap: {srv.backup})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
