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

    if (!genre && !language) {
      return {
        statusCode: 200,
        body: JSON.stringify({ results: [] }),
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
        body: JSON.stringify({ error: "TMDB discover request failed." }),
      };
    }

    const data = await response.json();
    const results = data && Array.isArray(data.results) ? data.results : [];

    return {
      statusCode: 200,
      body: JSON.stringify({ results }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Discover proxy failed." }),
    };
  }
};
