/**
 * Gestionale PC - inoltro email di avviso (Subito, Facebook Marketplace, Vinted)
 * Gira dentro la Gmail aziendale, ogni 10 minuti. Legge solo le email di quei mittenti
 * e le manda al gestionale, che estrae gli annunci e applica ricerche e prezzi.
 *
 * Installazione: incolla questo file su script.google.com (account aziendale),
 * scrivi la chiave in CHIAVE qui sotto, poi esegui una volta la funzione "installa".
 */
const INDIRIZZO = "https://rcappsvdyqqedyunybmp.supabase.co/functions/v1/ricevi-email";
const CHIAVE = "INCOLLA_QUI_LA_CHIAVE";
const RICERCA = "from:(subito.it OR facebookmail.com OR vinted) newer_than:2d -label:gestionale-inviata";

function inoltraAvvisi() {
  const etichetta = GmailApp.getUserLabelByName("gestionale-inviata") || GmailApp.createLabel("gestionale-inviata");
  const discussioni = GmailApp.search(RICERCA, 0, 50);
  for (const d of discussioni) {
    let tuttoOk = true;
    for (const m of d.getMessages()) {
      const risposta = UrlFetchApp.fetch(INDIRIZZO, {
        method: "post",
        contentType: "application/json",
        headers: { "x-email-secret": CHIAVE },
        payload: JSON.stringify({
          id: m.getId(),
          mittente: m.getFrom(),
          oggetto: m.getSubject(),
          data: m.getDate().toISOString(),
          html: m.getBody(),
        }),
        muteHttpExceptions: true,
      });
      if (risposta.getResponseCode() !== 200) {
        tuttoOk = false;
        console.log("Errore " + risposta.getResponseCode() + ": " + risposta.getContentText());
      }
    }
    if (tuttoOk) d.addLabel(etichetta);
  }
}

/** Da eseguire una sola volta: attiva il controllo ogni 10 minuti. */
function installa() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("inoltraAvvisi").timeBased().everyMinutes(10).create();
  inoltraAvvisi();
}
