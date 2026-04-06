const ALLOWED_INDIAN_LANGUAGES = new Set(["te", "ta", "hi", "kn", "ml"]);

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

    if (!query.trim()) {
      return {
        statusCode: 200,
        body: JSON.stringify({ results: [] }),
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

    return {
      statusCode: 200,
      body: JSON.stringify({ results: filteredResults }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Search proxy failed." }),
    };
  }
};
