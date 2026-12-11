import type { Config } from "@netlify/functions";
import { purgeCache } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { denied } from "../lib/spike-auth.mts";

export default async (req: Request) => {
  const d = denied(req); if (d) return d;
  const u = new URL(req.url);
  if (u.searchParams.get("purge")) {
    await purgeCache({ tags: ["spike-tag"] });
    return Response.json({ purged: true, at: new Date().toISOString() });
  }
  if (u.searchParams.get("blobs")) {
    const t0 = Date.now();
    const store = getStore({ name: "spike", consistency: "strong" });
    await store.setJSON("counter", { n: Date.now() });
    const t1 = Date.now();
    const got = await store.get("counter", { type: "json" });
    const t2 = Date.now();
    const settings = await store.get("settings", { type: "json" });
    return Response.json({ set_ms: t1 - t0, get_ms: t2 - t1, got, settings_from_cli: settings });
  }
  return new Response(JSON.stringify({ generated: new Date().toISOString() }), {
    headers: {
      "content-type": "application/json",
      "Netlify-CDN-Cache-Control": "public, durable, max-age=3600, stale-while-revalidate=60",
      "Netlify-Cache-Tag": "spike-tag",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
};

export const config: Config = { path: "/api/spike/cache" };
