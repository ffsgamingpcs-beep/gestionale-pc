// Edge Function: endpoint per le notifiche eBay "Marketplace Account Deletion".
// eBay lo richiede per attivare le chiavi Production.
// GET ?challenge_code=...  -> risponde con sha256(challenge_code + token + endpoint) in esadecimale
// POST (notifica di cancellazione account) -> 200. Il gestionale non salva dati di utenti eBay
// (niente username, nomi o indirizzi), quindi non c'è nulla da cancellare.
import { createClient } from "npm:@supabase/supabase-js@2";

const ENDPOINT = "https://rcappsvdyqqedyunybmp.supabase.co/functions/v1/ebay-cancellazione";

async function sha256Hex(testo: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(testo));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "GET") {
    const code = new URL(req.url).searchParams.get("challenge_code");
    if (!code) return new Response("manca challenge_code", { status: 400 });
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data } = await db.from("segreti_interni").select("valore").eq("nome", "ebay_verifica").single();
    if (!data) return new Response("token non configurato", { status: 500 });
    const challengeResponse = await sha256Hex(code + data.valore + ENDPOINT);
    return new Response(JSON.stringify({ challengeResponse }), { headers: { "Content-Type": "application/json" } });
  }
  if (req.method === "POST") {
    await req.text(); // notifica ricevuta: nessun dato utente eBay da cancellare
    return new Response(null, { status: 200 });
  }
  return new Response("metodo non gestito", { status: 405 });
});
