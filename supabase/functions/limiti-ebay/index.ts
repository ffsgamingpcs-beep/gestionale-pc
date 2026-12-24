// Edge Function di servizio (solo cron secret): chiamate eBay (Browse) rimaste oggi, dall'Analytics API.
// Con { q, min, max } restituisce anche i titoli trovati, per controllare a mano una ricerca.
import { createClient } from "npm:@supabase/supabase-js@2";
Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await db.from("segreti_interni").select("valore").eq("nome", "cron").single();
  if (!seg || req.headers.get("x-cron-secret") !== seg.valore) return new Response("non autorizzato", { status: 401 });
  const cred = btoa(`${Deno.env.get("EBAY_CLIENT_ID")}:${Deno.env.get("EBAY_CLIENT_SECRET")}`);
  const t = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: `Basic ${cred}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  const token = (await t.json()).access_token;
  const corpo = await req.json().catch(() => ({}));
  if (corpo?.q) {
    const url = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
    url.search = new URLSearchParams({ q: String(corpo.q), limit: "100", filter: [`price:[${corpo.min ?? ""}..${corpo.max ?? ""}]`, "priceCurrency:EUR", "conditions:{USED}", "buyingOptions:{FIXED_PRICE|BEST_OFFER}", "deliveryCountry:IT", "itemLocationCountry:IT"].join(",") }).toString();
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "X-EBAY-C-MARKETPLACE-ID": "EBAY_IT" } });
    const d = await r.json();
    return new Response(JSON.stringify({ totale: d.total, titoli: (d.itemSummaries ?? []).map((x: { title: string; price: { value: string } }) => `${x.price?.value} ${x.title}`) }), { headers: { "Content-Type": "application/json" } });
  }
  const r = await fetch("https://api.ebay.com/developer/analytics/v1_beta/rate_limit/?api_context=buy&api_name=browse", { headers: { Authorization: `Bearer ${token}` } });
  return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json" } });
});
