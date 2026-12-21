# Avvisi offerte componenti PC usati: versione 1

## 1. Cosa si può fare su ogni sito (verificato a dicembre 2026)

| Sito | API ufficiale | Avvisi nativi | Scelta per la v1 |
|---|---|---|---|
| **eBay** | Sì, **Browse API**: gratuita, filtri per prezzo, condizione "usato", ordinamento "più recenti", mercato EBAY_IT | Ricerche salvate con email/push | **Automatizzato** dallo script `avvisi.py` |
| **Subito** | No, nessuna API pubblica | Sì: **Salva ricerca** con notifiche push nell'app ed email (Salvati → Ricerche → campanella) | Avvisi nativi dell'app |
| **Vinted** | No, nessuna API pubblica | Ricerche salvate, ma con un **contatore** di nuovi articoli nella barra di ricerca, non con notifiche push | Avvisi nativi (limitati) |
| **Facebook Marketplace** | No, nessuna API per gli annunci | Notifiche Marketplace per le ricerche salvate (Impostazioni → Notifiche → Marketplace) | Avvisi nativi |
| **Amazon** | La vecchia PA-API 5 è stata dismessa e sostituita dalla **Creators API**, riservata agli affiliati Amazon con vendite qualificate | No per l'usato | Da decidere (vedi domande): Keepa o Amazon Seconds (ex Warehouse) |

**Perché non leggiamo in automatico Subito, Vinted e Facebook:** non hanno API pubbliche e, in generale, le loro condizioni d'uso vietano l'accesso automatizzato. Esistono servizi a pagamento che lo fanno (es. "scraper" su Apify), ma il rischio è il blocco dell'account con cui compri e vendi. *Ipotesi da confermare: non ho letto parola per parola le condizioni d'uso di ogni sito.* Per la v1 ho scelto la strada sicura: API ufficiale dove c'è, avvisi nativi dove non c'è.

## 2. Come funziona lo script (eBay)

Ogni 10 minuti `avvisi.py`:
1. cerca su eBay.it ogni componente di `config.yaml`, solo usato, solo annunci spediti in Italia, dai più recenti;
2. scarta i titoli con parole come "rotto", "per ricambi", "solo scatola", "cerco", "mining";
3. calcola **prezzo + spedizione** e tiene solo quelli sotto il tuo `prezzo_max` e almeno il 15% sotto il prezzo di riferimento;
4. salva tutto in `annunci.db` (un database SQLite: è la base del futuro gestionale) senza doppioni;
5. ti manda un messaggio **Telegram** con titolo, prezzo, sconto e link.

Non compra niente: ogni acquisto lo confermi tu.

## 3. Installazione (circa 20 minuti, una volta sola)

1. **Python 3.10+** installato sul PC.
2. Nella cartella `avvisi`: `pip install -r requirements.txt`
3. Prova subito senza chiavi: `python avvisi.py --demo` (mostra annunci finti).
4. **Chiavi eBay (gratis):** registrati su https://developer.ebay.com, crea un'applicazione e copia *App ID (Client ID)* e *Cert ID (Client Secret)* del keyset **Production**.
5. **Bot Telegram (gratis):** su Telegram scrivi a `@BotFather` → `/newbot` → copia il token. Poi scrivi un messaggio qualsiasi al tuo bot e apri `https://api.telegram.org/bot<TOKEN>/getUpdates` per leggere il tuo `chat id`.
6. Copia `.env.example` come `.env` e incolla le 4 chiavi.
7. Avvia: `python avvisi.py` (oppure `python avvisi.py --once` dentro l'Utilità di pianificazione di Windows / cron).

## 4. Come personalizzare

Apri `config.yaml`: ogni ricerca ha `query`, `escludi`, `prezzo_max` e `prezzo_rif`. **I prezzi che ho messo sono mie stime dell'usato italiano: vanno corretti con i tuoi.**

## 5. Prossimi passi possibili

- Leggere le **email di avviso di Subito** (e degli altri siti) dalla tua casella e farle passare per gli stessi filtri e lo stesso Telegram: così tutto arriva in un unico posto, senza scraping.
- Collegare `annunci.db` al database dei componenti acquistati e al builder.
- Prezzi di riferimento calcolati in automatico dalle vendite concluse invece che a mano.
