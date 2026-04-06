const DISCOVER_CACHE = new Map();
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

    const genre = (event.queryStringParameters && event.queryStringParameters.genre) || "";
    const language = (event.queryStringParameters && event.queryStringParameters.language) || "";
    const cacheKey = `${String(genre)}|${String(language)}`;

    if (!genre && !language) {
      return {
        statusCode: 200,
        headers: responseHeaders,
        body: JSON.stringify({ results: [] }),
      };
    }

    const cachedEntry = DISCOVER_CACHE.get(cacheKey);
    if (cachedEntry && Date.now() - cachedEntry.createdAt < CACHE_TTL_MS) {
      return {
        statusCode: 200,
        headers: responseHeaders,
        body: JSON.stringify({ results: cachedEntry.results }),
      };
    }

    const endpoint = new URL("https://api.themoviedb.org/3/discover/movie");
    endpoint.searchParams.set("api_key", apiKey);
    endpoint.searchParams.set("with_genres", genre);
    endpoint.searchParams.set("with_original_language", language);
    endpoint.searchParams.set("region", "IN");
    endpoint.searchParams.set("sort_by", "popularity.desc");

    const response = await fetch(endpoint.toString());
    if (!response.ok) {
      return {
        statusCode: response.status,
        headers: responseHeaders,
        body: JSON.stringify({ error: "TMDB discover request failed." }),
      };
    }

    const data = await response.json();
    const results = data && Array.isArray(data.results) ? data.results : [];

    DISCOVER_CACHE.set(cacheKey, {
      createdAt: Date.now(),
      results,
    });

    return {
      statusCode: 200,
      headers: responseHeaders,
      body: JSON.stringify({ results }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: responseHeaders,
      body: JSON.stringify({ error: "Discover proxy failed." }),
    };
  }
};
