const genres = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Sci-Fi",
  53: "Thriller",
  10752: "War",
  37: "Western",
};
const languages = {
  en: "English",
  te: "Telugu",
  hi: "Hindi",
  ta: "Tamil",
  kn: "Kannada",
  ml: "Malayalam",
  ko: "Korean",
  ja: "Japanese",
  fr: "French",
  es: "Spanish",
  bn: "Bengali",
  mr: "Marathi",
  pa: "Punjabi",
  gu: "Gujarati",
  de: "German",
  it: "Italian",
};
const code = (map, label) => Object.keys(map).find((key) => map[key] === label);
export default async (request) => {
  const p = new URL(request.url).searchParams,
    q = (p.get("q") || "").trim().slice(0, 160);
  const key = process.env.TMDB_API_KEY?.trim();
  const reply = (body, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const get = async (url, headers = {}) => {
    const attempt = () => fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    const r = await attempt().catch(attempt);
    if (!r.ok) throw new Error();
    return r.json();
  };
  try {
    if (!key) {
      if (!q) return reply({ results: [] });
      const { metas } = await get(
        "https://v3-cinemeta.strem.io/catalog/movie/top/search=" + encodeURIComponent(q) + ".json",
      );
      return reply({
        results: metas
          .filter((m) => m.type === "movie" && /^tt\d+$/.test(m.id))
          .slice(0, 30)
          .map((m) => ({
            id: m.id,
            title: m.name,
            date: /^\d{4}/.exec(m.releaseInfo)?.[0] || "",
            posterUrl: "https://images.metahub.space/poster/small/" + m.id + "/img",
          })),
      });
    }
    const params = new URLSearchParams({ region: "IN", language: "en-US", include_adult: "false" }),
      headers = {};
    if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
    else params.set("api_key", key);
    if (q) params.set("query", q);
    else {
      if (p.has("genre")) params.set("with_genres", code(genres, p.get("genre")) || "");
      if (p.has("language")) params.set("with_original_language", code(languages, p.get("language")) || "");
      if (p.has("indian")) params.set("with_origin_country", "IN");
      if (p.has("recent")) {
        params.set(
          "primary_release_date.gte",
          new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10),
        );
        params.set("primary_release_date.lte", new Date().toISOString().slice(0, 10));
      }
    }
    const { results } = await get(
      "https://api.themoviedb.org/3/" + (q ? "search" : "discover") + "/movie?" + params,
      headers,
    );
    return reply({
      results: results
        .filter((m) => !m.adult && Number.isInteger(m.id))
        .map((m) => ({
          id: String(m.id),
          title: m.title,
          date: m.release_date || "",
          score: Math.round((m.vote_average || 0) * 10) / 10,
          overview: m.overview || "",
          language: languages[m.original_language] || m.original_language || "",
          genres: (m.genre_ids || []).map((id) => genres[id]).filter(Boolean),
          posterUrl: m.poster_path ? "https://image.tmdb.org/t/p/w342" + m.poster_path : "",
        })),
    });
  } catch {
    return reply({ error: "Online search unavailable." }, 502);
  }
};
