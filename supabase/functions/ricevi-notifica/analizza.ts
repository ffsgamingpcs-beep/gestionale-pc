// Interpreta il testo di una notifica di Vinted o Facebook Marketplace.
import { leggiPrezzo } from "../ricevi-email/estrai.ts";

export function fonteDaApp(app: string): string | null {
  const a = app.toLowerCase();
  if (a.includes("vinted")) return "vinted";
  if (a.includes("facebook") || a.includes("marketplace") || a.includes("katana")) return "facebook";
  return null;
}

export function linkRicerca(fonte: string, testo: string): string {
  const q = encodeURIComponent(testo.slice(0, 80));
  return fonte === "vinted"
    ? `https://www.vinted.it/catalog?search_text=${q}&order=newest_first`
    : `https://www.facebook.com/marketplace/search/?query=${q}&sortBy=creation_time_descend`;
}

/** Id stabile per non salvare due volte la stessa notifica. */
export function idNotifica(fonte: string, testo: string): string {
  let h = 0;
  for (const c of fonte + testo.toLowerCase().replace(/\s+/g, " ")) h = (h * 31 + c.charCodeAt(0)) | 0;
  return "n" + (h >>> 0).toString(36);
}

export { leggiPrezzo };
