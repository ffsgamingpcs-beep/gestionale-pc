#!/usr/bin/env python3
"""
Avvisi offerte componenti PC usati - versione 1.

Cosa fa:
  1. Legge le ricerche da config.yaml.
  2. Interroga eBay Italia tramite l'API ufficiale (Browse API), solo usato, più recenti prima.
  3. Scarta annunci con parole escluse, sopra il prezzo massimo o con sconto insufficiente.
  4. Salva ogni annuncio trovato nel database locale annunci.db (niente doppioni).
  5. Ti manda una notifica Telegram per ogni nuova offerta (o la stampa a schermo).

Non compra nulla: la decisione finale è sempre tua.

Uso:
  python avvisi.py --demo          prova senza chiavi, con annunci finti
  python avvisi.py --once          un solo giro di controllo
  python avvisi.py                 controlla ogni N minuti (default 10)
  python avvisi.py --intervallo 5
"""
import argparse
import base64
import os
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
import yaml

BASE = Path(__file__).resolve().parent
DB_PATH = BASE / "annunci.db"
EBAY_TOKEN_URL = "https://api.ebay.com/identity/v1/oauth2/token"
EBAY_SEARCH_URL = "https://api.ebay.com/buy/browse/v1/item_summary/search"


# ---------------------------------------------------------------- config
def carica_env(path=BASE / ".env"):
    """Legge un semplice file .env (CHIAVE=valore) senza dipendenze extra."""
    if path.exists():
        for riga in path.read_text(encoding="utf-8").splitlines():
            riga = riga.strip()
            if riga and not riga.startswith("#") and "=" in riga:
                k, v = riga.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def carica_config(path=BASE / "config.yaml"):
    with open(path, encoding="utf-8") as f:
        return yaml.safe_load(f)


# ---------------------------------------------------------------- database
def apri_db():
    con = sqlite3.connect(DB_PATH)
    con.execute(
        """CREATE TABLE IF NOT EXISTS annunci (
            fonte TEXT NOT NULL,
            id TEXT NOT NULL,
            ricerca TEXT,
            titolo TEXT,
            prezzo REAL,
            spedizione REAL,
            totale REAL,
            sconto_pct REAL,
            condizione TEXT,
            tipo TEXT,
            venditore TEXT,
            luogo TEXT,
            url TEXT,
            trovato_il TEXT,
            notificato INTEGER DEFAULT 0,
            stato TEXT DEFAULT 'nuovo',   -- nuovo / interessante / comprato / scartato
            PRIMARY KEY (fonte, id)
        )"""
    )
    return con


def gia_visto(con, fonte, id_):
    return con.execute("SELECT 1 FROM annunci WHERE fonte=? AND id=?", (fonte, id_)).fetchone() is not None


def salva(con, a):
    con.execute(
        """INSERT OR IGNORE INTO annunci
           (fonte,id,ricerca,titolo,prezzo,spedizione,totale,sconto_pct,condizione,tipo,venditore,luogo,url,trovato_il)
           VALUES (:fonte,:id,:ricerca,:titolo,:prezzo,:spedizione,:totale,:sconto_pct,:condizione,:tipo,:venditore,:luogo,:url,:trovato_il)""",
        a,
    )
    con.commit()


# ---------------------------------------------------------------- eBay
class Ebay:
    def __init__(self, client_id, client_secret, marketplace="EBAY_IT"):
        self.client_id = client_id
        self.client_secret = client_secret
        self.marketplace = marketplace
        self._token = None
        self._scade = 0

    def token(self):
        if self._token and time.time() < self._scade - 60:
            return self._token
        cred = base64.b64encode(f"{self.client_id}:{self.client_secret}".encode()).decode()
        r = requests.post(
            EBAY_TOKEN_URL,
            headers={"Authorization": f"Basic {cred}", "Content-Type": "application/x-www-form-urlencoded"},
            data={"grant_type": "client_credentials", "scope": "https://api.ebay.com/oauth/api_scope"},
            timeout=30,
        )
        r.raise_for_status()
        j = r.json()
        self._token = j["access_token"]
        self._scade = time.time() + int(j.get("expires_in", 7200))
        return self._token

    def cerca(self, ricerca, impostazioni):
        opzioni = "FIXED_PRICE|BEST_OFFER|AUCTION" if impostazioni.get("includi_aste") else "FIXED_PRICE|BEST_OFFER"
        filtri = [
            f"price:[..{ricerca['prezzo_max']}]",
            "priceCurrency:EUR",
            "conditions:{USED}",
            f"buyingOptions:{{{opzioni}}}",
            "deliveryCountry:IT",
        ]
        r = requests.get(
            EBAY_SEARCH_URL,
            headers={
                "Authorization": f"Bearer {self.token()}",
                "X-EBAY-C-MARKETPLACE-ID": self.marketplace,
                "X-EBAY-C-ENDUSERCTX": "contextualLocation=country=IT",
            },
            params={
                "q": ricerca["query"],
                "filter": ",".join(filtri),
                "sort": "newlyListed",
                "limit": impostazioni.get("risultati_per_ricerca", 50),
            },
            timeout=30,
        )
        r.raise_for_status()
        for it in r.json().get("itemSummaries", []):
            prezzo = float(it.get("price", {}).get("value", 0) or 0)
            if "AUCTION" in it.get("buyingOptions", []) and it.get("currentBidPrice"):
                prezzo = float(it["currentBidPrice"]["value"])
            sped = None
            for s in it.get("shippingOptions", []) or []:
                if s.get("shippingCost"):
                    sped = float(s["shippingCost"]["value"])
                    break
            luogo = it.get("itemLocation", {})
            yield {
                "fonte": "eBay",
                "id": it["itemId"],
                "titolo": it.get("title", ""),
                "prezzo": prezzo,
                "spedizione": sped,
                "condizione": it.get("condition", ""),
                "tipo": "asta" if "AUCTION" in it.get("buyingOptions", []) else "compralo subito",
                "venditore": (it.get("seller") or {}).get("username", ""),
                "luogo": ", ".join(x for x in [luogo.get("city"), luogo.get("country")] if x),
                "url": it.get("itemWebUrl", ""),
            }


class EbayDemo:
    """Annunci finti per provare il sistema senza chiavi eBay."""

    def cerca(self, ricerca, impostazioni):
        base = ricerca["prezzo_rif"]
        esempi = [
            (f"{ricerca['nome']} usata perfettamente funzionante", round(base * 0.70), 8.0),
            (f"{ricerca['nome']} come nuova con scatola originale", round(base * 0.95), 0.0),
            (f"{ricerca['nome']} non funzionante per ricambi", round(base * 0.30), 7.0),
        ]
        for i, (titolo, prezzo, sped) in enumerate(esempi):
            yield {
                "fonte": "eBay (demo)",
                "id": f"demo-{ricerca['nome']}-{i}",
                "titolo": titolo,
                "prezzo": float(prezzo),
                "spedizione": sped,
                "condizione": "Usato",
                "tipo": "compralo subito",
                "venditore": "venditore_demo",
                "luogo": "Milano, IT",
                "url": "https://www.ebay.it/",
            }


# ---------------------------------------------------------------- filtri
def valuta(annuncio, ricerca, impostazioni):
    """Ritorna lo sconto % se l'annuncio è un'offerta valida, altrimenti None."""
    titolo = annuncio["titolo"].lower()
    escluse = [w.lower() for w in (impostazioni.get("parole_escluse_globali") or []) + (ricerca.get("escludi") or [])]
    for w in escluse:
        # confronto per parola intera, così "ti" non scarta "titanium" ma scarta "3060 ti"
        parole = titolo.replace("-", " ").replace("/", " ").split()
        if (" " in w and w in titolo) or w in parole:
            return None
    totale = annuncio["prezzo"] + (annuncio["spedizione"] or 0)
    annuncio["totale"] = totale
    if totale > ricerca["prezzo_max"]:
        return None
    sconto = (1 - totale / ricerca["prezzo_rif"]) * 100
    if sconto < impostazioni.get("sconto_minimo_percento", 0):
        return None
    return round(sconto, 1)


# ---------------------------------------------------------------- notifiche
def formatta(a):
    sped = "spedizione non indicata" if a["spedizione"] is None else (
        "spedizione gratis" if a["spedizione"] == 0 else f"+ {a['spedizione']:.2f} € sped."
    )
    return (
        f"🔔 {a['ricerca']} su {a['fonte']}\n"
        f"{a['titolo']}\n"
        f"💶 {a['prezzo']:.2f} € {sped} → totale {a['totale']:.2f} € (-{a['sconto_pct']:.0f}% sul prezzo di riferimento)\n"
        f"{a['tipo']} · {a['condizione']} · {a['luogo']}\n"
        f"{a['url']}"
    )


def notifica(testo):
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if token and chat:
        try:
            requests.post(
                f"https://api.telegram.org/bot{token}/sendMessage",
                data={"chat_id": chat, "text": testo, "disable_web_page_preview": "false"},
                timeout=30,
            ).raise_for_status()
            return True
        except requests.RequestException as e:
            print(f"[!] Telegram non raggiungibile: {e}", file=sys.stderr)
    print(testo + "\n" + "-" * 60)
    return False


# ---------------------------------------------------------------- giro
def giro(fonte, config, con):
    imp = config.get("impostazioni", {})
    nuovi = 0
    for ricerca in config["ricerche"]:
        try:
            risultati = list(fonte.cerca(ricerca, imp))
        except requests.RequestException as e:
            print(f"[!] Errore nella ricerca '{ricerca['nome']}': {e}", file=sys.stderr)
            continue
        for a in risultati:
            if gia_visto(con, a["fonte"], a["id"]):
                continue
            sconto = valuta(a, ricerca, imp)
            if sconto is None:
                continue
            a.update(ricerca=ricerca["nome"], sconto_pct=sconto,
                     trovato_il=datetime.now(timezone.utc).isoformat(timespec="seconds"))
            salva(con, a)
            notifica(formatta(a))
            con.execute("UPDATE annunci SET notificato=1 WHERE fonte=? AND id=?", (a["fonte"], a["id"]))
            con.commit()
            nuovi += 1
    print(f"[{datetime.now():%H:%M}] controllo finito: {nuovi} nuove offerte")
    return nuovi


def main():
    p = argparse.ArgumentParser(description="Avvisi offerte componenti PC usati")
    p.add_argument("--demo", action="store_true", help="usa annunci finti, senza chiavi eBay")
    p.add_argument("--once", action="store_true", help="un solo controllo e poi esce")
    p.add_argument("--intervallo", type=int, default=10, help="minuti tra un controllo e l'altro")
    args = p.parse_args()

    carica_env()
    config = carica_config()
    con = apri_db()

    if args.demo:
        fonte = EbayDemo()
    else:
        cid, sec = os.environ.get("EBAY_CLIENT_ID"), os.environ.get("EBAY_CLIENT_SECRET")
        if not (cid and sec):
            sys.exit("Mancano EBAY_CLIENT_ID e EBAY_CLIENT_SECRET nel file .env (vedi LEGGIMI.md). "
                     "Per una prova usa: python avvisi.py --demo")
        fonte = Ebay(cid, sec, config.get("impostazioni", {}).get("marketplace_ebay", "EBAY_IT"))

    while True:
        giro(fonte, config, con)
        if args.once or args.demo:
            break
        time.sleep(args.intervallo * 60)


if __name__ == "__main__":
    main()
