const ALLOWED_INDIAN_LANGUAGES = new Set(["te", "ta", "hi", "kn", "ml"]);
const SEARCH_CACHE = new Map();
const CACHE_TTL_MS = 60 * 1000;

const responseHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300",
};

exports.handler = async (event) => {
  try {
    const apiKey = process.env.TMDB_API_KEY;
    if (!apiKey) {
      return {
        statusCode: 500,
        body: JSON.stringify({ error: "TMDB_API_KEY is not configured." }),
      };
    }

    const query = (event.queryStringParameters && event.queryStringParameters.query) || "";
    const indianOnly =
      (event.queryStringParameters && event.queryStringParameters.indianOnly) === "1";
    const normalizedQuery = query.trim().toLowerCase();
    const cacheKey = `${normalizedQuery}|${indianOnly ? "1" : "0"}`;

    if (!normalizedQuery) {
      return {
        statusCode: 200,
        headers: responseHeaders,
        body: JSON.stringify({ results: [] }),
      };
    }

    const cachedEntry = SEARCH_CACHE.get(cacheKey);
    if (cachedEntry && Date.now() - cachedEntry.createdAt < CACHE_TTL_MS) {
      return {
        statusCode: 200,
        headers: responseHeaders,
        body: JSON.stringify({ results: cachedEntry.results }),
      };
    }

    const endpoint = new URL("https://api.themoviedb.org/3/search/movie");
    endpoint.searchParams.set("api_key", apiKey);
    endpoint.searchParams.set("query", query);
    endpoint.searchParams.set("language", "en-US");
    endpoint.searchParams.set("region", "IN");
    endpoint.searchParams.set("include_adult", "false");

    const response = await fetch(endpoint.toString());
    if (!response.ok) {
      return {
        statusCode: response.status,
        headers: responseHeaders,
        body: JSON.stringify({ error: "TMDB search request failed." }),
      };
    }

    const data = await response.json();
    const baseResults = data && Array.isArray(data.results) ? data.results : [];

    const filteredResults = indianOnly
      ? baseResults.filter((movie) =>
          ALLOWED_INDIAN_LANGUAGES.has(String(movie.original_language || "").toLowerCase())
        )
      : baseResults;

    SEARCH_CACHE.set(cacheKey, {
      createdAt: Date.now(),
      results: filteredResults,
    });

    return {
      statusCode: 200,
      headers: responseHeaders,
      body: JSON.stringify({ results: filteredResults }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: responseHeaders,
      body: JSON.stringify({ error: "Search proxy failed." }),
    };
  }
};
