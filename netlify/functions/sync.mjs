import { getStore } from "@netlify/blobs";
import { handle } from "../sync-service.mjs";

export default async (request) => {
  const origin = request.headers.get("origin");
  const headers = { "Cache-Control": "no-store", Vary: "Origin" };
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
  }
  if (request.method === "OPTIONS") return new Response(null, { headers });
  const reply = (data, status) => Response.json(data, { headers, status });
  if (request.method !== "POST" || !request.headers.get("content-type")?.startsWith("application/json"))
    return reply({ error: "Expected JSON." }, 400);
  try {
    const text = await request.text();
    if (text.length > 4500000) return reply({ error: "Library too large for cloud sync." }, 413);
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
    const store = getStore({ name: "cinema-private", consistency: "strong" });
    return reply(await handle(store, JSON.parse(text), token), 200);
  } catch (error) {
    return error.status && error.status < 500
      ? reply({ error: error.message }, error.status)
      : reply({ error: "Sync storage unavailable. Try again later." }, 503);
  }
};
