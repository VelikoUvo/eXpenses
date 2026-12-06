#!/usr/bin/env bash
# eXpenses – web pregled fiskalnih računa na portu 8765.
# Lozinka: promenljiva FR_PASSWORD (prazno = bez lozinke). Primer:
#   FR_PASSWORD=tajna ./pokreni.sh            # dostupno sa svih adresa
#   ./pokreni.sh --host 127.0.0.1             # samo ovaj računar
cd "$(dirname "$0")"
if ./venv/bin/python -c "import socket,sys; s=socket.socket(); sys.exit(s.connect_ex(('127.0.0.1', 8765)) != 0)"; then
    echo "Server već radi na portu 8765 – otvori http://localhost:8765"
    exit 0
fi
exec ./venv/bin/python troskovi.py --backup "$HOME/bekap/fiskalni-racuni-bekap.json" --port 8765 "$@"
