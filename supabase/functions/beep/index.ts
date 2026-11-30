// PetPager beep sender. Runs every minute (pg_cron), finds pets that need their owner,
// and sends a push "poke" to that phone. The phone's app shows the actual message.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const jwk = JSON.parse(Deno.env.get("VAPID_PRIVATE_JWK") ?? "{}");
const PUBLIC = Deno.env.get("VAPID_PUBLIC") ?? "";
const SUBJECT = "https://petpager.github.io";

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));

let key: CryptoKey | null = null;
async function vapid(endpoint: string) {
  key ??= await crypto.subtle.importKey("jwk", { ...jwk, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const aud = new URL(endpoint).origin;
  const body = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(body));
  return `vapid t=${body}.${b64url(sig)}, k=${PUBLIC}`;
}

Deno.serve(async () => {
  const { data, error } = await sb.rpc("pp_due");
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  const results: string[] = [];
  for (const row of data ?? []) {
    try {
      const ep = row.sub?.endpoint as string;
      const r = await fetch(ep, {
        method: "POST",
        headers: { Authorization: await vapid(ep), TTL: "1800", Urgency: "high", "Content-Length": "0" },
      });
      results.push(String(r.status));
      if (r.status === 404 || r.status === 410) await sb.from("pp_devices").delete().eq("id", row.device_id);
    } catch (e) {
      results.push("err " + (e as Error).message);
    }
  }
  if (Math.random() < 1 / 720) await sb.rpc("pp_cleanup");
  return new Response(JSON.stringify({ sent: results }), { headers: { "Content-Type": "application/json" } });
});
