// Vercel serverless function — proxy to BrawlAPI (https://brawlapi.com).
// Runs on the server, so it can set a User-Agent and avoids browser CORS limits.
// Free public API, no key required. Personal use only.
//
//   GET /api/data            -> { brawlers:[{id,name,img}], maps:[{id,name,hash,mode,color,img}] }
//   GET /api/data?map=<id>   -> { stats:[{id, winRate, useRate}] }  (best brawlers on that map)
//
// NOTE: BrawlAPI list responses look like { list:[...] }. Map detail exposes a
// per-brawler tier list. If a field name differs after your first deploy, the
// two spots to check are marked with  // <-- FIELD  below.

const UA = "MetaDraftPersonal/1.0 (personal, non-commercial)";
const BASE = "https://api.brawlapi.com/v1";

async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!r.ok) throw new Error(url + " -> " + r.status);
  return r.json();
}

export default async function handler(req, res) {
  // Cache at Vercel's edge: fresh for 1h, serve stale up to 24h while revalidating.
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");

  const mapId = req.query.map;

  try {
    if (mapId) {
      const j = await get(`${BASE}/maps/${encodeURIComponent(mapId)}`);
      const raw = j.stats || (j.data && j.data.stats) || []; // <-- FIELD: per-map brawler stats
      const stats = raw
        .map((s) => ({
          id: s.brawler ?? s.id,
          winRate: Number(s.winRate ?? s.winrate ?? 0),
          useRate: Number(s.useRate ?? s.userate ?? 0),
        }))
        .filter((s) => s.winRate > 0);
      return res.status(200).json({ stats });
    }

    const [br, mp] = await Promise.all([get(`${BASE}/brawlers`), get(`${BASE}/maps`)]);

    const brList = br.list || br.items || br || [];
    const mpList = mp.list || mp.items || mp || [];

    const brawlers = brList
      .map((b) => ({ id: b.id, name: b.name, img: b.imageUrl }))
      .filter((b) => b.id && b.name);

    const maps = mpList
      .filter((m) => m && m.name && m.disabled !== true)
      .map((m) => ({
        id: m.id,
        name: m.name,
        hash: m.hash,
        mode: m.gameMode && m.gameMode.name,
        color: (m.gameMode && m.gameMode.color) || "#f4c430",
        img: m.imageUrl,
      }));

    return res.status(200).json({ brawlers, maps });
  } catch (e) {
    // Never hard-fail: the client falls back to its built-in roster + sample numbers.
    return res.status(200).json({ error: String(e && e.message ? e.message : e) });
  }
}
