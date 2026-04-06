(function () {
  const searchInput = document.getElementById("movie-search");
  const searchResults = document.getElementById("search-results");
  const genreFilterSelect = document.getElementById("genre-filter");
  const languageFilterSelect = document.getElementById("language-filter");
  const sortBySelect = document.getElementById("sort-by");
  const minYearInput = document.getElementById("min-year");
  const newOnlyCheckbox = document.getElementById("new-only");
  const watchedGrid = document.getElementById("watched-grid");
  const watchLaterGrid = document.getElementById("watch-later-grid");
  const favoritesGrid = document.getElementById("favorites-grid");
  const indianOnlyToggle = document.getElementById("indian-only-toggle");
  const navButtons = document.querySelectorAll("[data-tab]");
  const listPicker = document.getElementById("list-picker");
  const listPickerMovie = document.getElementById("list-picker-movie");
  const listTypeButtons = listPicker ? listPicker.querySelectorAll("[data-list-type]") : [];

  const movieSheet = document.getElementById("movie-sheet");
  const movieSheetBackdrop = document.getElementById("movie-sheet-backdrop");
  const sheetMovieTitle = document.getElementById("sheet-movie-title");
  const sheetMovieYear = document.getElementById("sheet-movie-year");
  const sheetMoviePoster = document.getElementById("sheet-movie-poster");
  const journalText = document.getElementById("journal-text");
  const movieTags = document.getElementById("movie-tags");
  const movieSheetSave = document.getElementById("movie-sheet-save");

  if (!searchInput || !searchResults) {
    return;
  }

  const posterBase = "https://image.tmdb.org/t/p/w500/";

  const escapeHtml = (value) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");

  const renderEmptyState = (message) => {
    searchResults.innerHTML = `<p class="rounded-2xl bg-zinc-800/60 p-4 text-sm text-zinc-500">${message}</p>`;
  };

  const renderOfflineState = () => {
    renderEmptyState("You are offline");
  };

  let selectedMovie = null;
  let activeMovieId = null;
  let latestSearchResults = [];

  const showListPicker = (movie) => {
    if (!listPicker || !listPickerMovie) {
      return;
    }

    selectedMovie = movie;
    listPickerMovie.textContent = movie.title;
    listPicker.classList.remove("hidden");
    listPicker.classList.add("flex");
    listPicker.setAttribute("aria-hidden", "false");
  };

  const hideListPicker = () => {
    if (!listPicker) {
      return;
    }

    selectedMovie = null;
    listPicker.classList.remove("flex");
    listPicker.classList.add("hidden");
    listPicker.setAttribute("aria-hidden", "true");
  };

  const debounce = (callback, delay = 300) => {
    let timeoutId;
    return (...args) => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => callback(...args), delay);
    };
  };

  const isReleasedWithinDays = (movie, days) => {
    if (!movie || !movie.release_date) {
      return false;
    }

    const releaseTime = new Date(movie.release_date).getTime();
    if (Number.isNaN(releaseTime)) {
      return false;
    }

    const now = Date.now();
    const diff = now - releaseTime;
    return diff >= 0 && diff <= days * 24 * 60 * 60 * 1000;
  };

  const renderMovieCard = (movie) => {
    const rawTitle = movie.title || "Untitled";
    const title = escapeHtml(rawTitle);
    const releaseDate = movie.release_date || "";
    const year = releaseDate ? releaseDate.slice(0, 4) : "-";
    const posterUrl = movie.poster_path ? `${posterBase}${movie.poster_path}` : "";
    const encodedTitle = encodeURIComponent(rawTitle);
    const encodedPosterUrl = encodeURIComponent(posterUrl);
    const isNewRelease = isReleasedWithinDays(movie, 60);
    const newBadgeMarkup = isNewRelease
      ? '<span class="mt-1 inline-flex items-center rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">New</span>'
      : "";

    const posterMarkup = posterUrl
      ? `<img src="${posterUrl}" alt="${title} poster" class="h-20 w-14 shrink-0 rounded-lg object-cover" loading="lazy" />`
      : '<div class="relative flex h-20 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-700"><div class="absolute inset-0 bg-[radial-gradient(circle_at_top,#52525b,transparent_65%)] opacity-40"></div><span class="relative text-[10px] font-medium uppercase tracking-wide text-zinc-300">No Poster</span></div>';

    return `
      <article class="flex items-center gap-3 rounded-2xl bg-zinc-800/70 p-3">
        ${posterMarkup}
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold text-zinc-100">${title}</p>
          <p class="mt-1 text-xs font-medium text-zinc-400">Year: ${year}</p>
          ${newBadgeMarkup}
        </div>
        <button
          type="button"
          data-add-movie="true"
          data-tmdb-id="${movie.id}"
          data-title="${encodedTitle}"
          data-year="${year}"
          data-poster-url="${encodedPosterUrl}"
          class="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-700/80 text-zinc-300 transition hover:bg-slate-700 hover:text-slate-100"
          aria-label="Add ${title}"
        >
          <svg
            class="h-4 w-4"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            stroke-width="1.8"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
        </button>
      </article>
    `;
  };

  const renderResults = (movies) => {
    if (!movies.length) {
      renderEmptyState("No movies found. Try typing just the exact title.");
      return;
    }

    searchResults.innerHTML = movies.map(renderMovieCard).join("");
  };

  const renderGrid = (container, movies, emptyMessage) => {
    if (!container) {
      return;
    }

    if (!movies.length) {
      container.innerHTML = `<p class="col-span-full rounded-xl bg-zinc-800/60 p-4 text-sm text-zinc-500">${emptyMessage}</p>`;
      return;
    }

    container.innerHTML = movies
      .map((movie) => {
        const title = escapeHtml(movie.title || "Untitled");
        const poster = movie.posterUrl
          ? `<img src="${movie.posterUrl}" alt="${title} poster" class="aspect-[2/3] w-full rounded-md object-cover" loading="lazy" />`
          : '<div class="aspect-[2/3] w-full rounded-md bg-zinc-800"></div>';

        return `<button type="button" data-entry-id="${movie.tmdbId}" class="block w-full" aria-label="Open ${title} details">${poster}</button>`;
      })
      .join("");
  };

  const renderSavedMovies = async () => {
    if (typeof getAllMovies !== "function") {
      return;
    }

    const allMovies = await getAllMovies();
    // Movies logged as favorites are inherently watched since users review them as favorites
    const watched = allMovies.filter((movie) => movie.listType === "watched" || movie.listType === "favorites");
    const watchLater = allMovies.filter((movie) => movie.listType === "watch-later");
    const favorites = allMovies.filter((movie) => movie.listType === "favorites");

    renderGrid(watchedGrid, watched, "No watched movies yet.");
    renderGrid(watchLaterGrid, watchLater, "No watch later movies yet.");
    renderGrid(favoritesGrid, favorites, "No favorite movies yet.");
  };

  window.renderSavedMovies = renderSavedMovies;

  let indianOnlyEnabled = false;

  const parseReleaseTime = (movie) => {
    if (!movie || !movie.release_date) {
      return 0;
    }

    const releaseTime = new Date(movie.release_date).getTime();
    return Number.isNaN(releaseTime) ? 0 : releaseTime;
  };

  const parseMovieYear = (movie) => {
    const yearText = movie && movie.release_date ? String(movie.release_date).slice(0, 4) : "";
    const year = Number(yearText);
    return Number.isFinite(year) ? year : 0;
  };

  const applySearchOptions = (movies) => {
    const minYear = Number(minYearInput && minYearInput.value ? minYearInput.value : 0);
    const newOnlyEnabled = Boolean(newOnlyCheckbox && newOnlyCheckbox.checked);
    const sortBy = sortBySelect ? sortBySelect.value : "newest";

    let output = [...movies];

    if (Number.isFinite(minYear) && minYear > 0) {
      output = output.filter((movie) => parseMovieYear(movie) >= minYear);
    }

    if (newOnlyEnabled) {
      output = output.filter((movie) => isReleasedWithinDays(movie, 60));
    }

    output.sort((a, b) => {
      if (sortBy === "oldest") {
        return parseReleaseTime(a) - parseReleaseTime(b);
      }

      if (sortBy === "title-asc") {
        const titleA = String(a && a.title ? a.title : "").toLowerCase();
        const titleB = String(b && b.title ? b.title : "").toLowerCase();
        return titleA.localeCompare(titleB);
      }

      if (sortBy === "rating-desc") {
        return Number(b && b.vote_average ? b.vote_average : 0) - Number(a && a.vote_average ? a.vote_average : 0);
      }

      return parseReleaseTime(b) - parseReleaseTime(a);
    });

    return output.slice(0, 12);
  };

  const renderSearchWithOptions = () => {
    const filteredAndSorted = applySearchOptions(latestSearchResults);
    if (!filteredAndSorted.length) {
      if (latestSearchResults.length) {
        renderEmptyState("No movies match your selected filters.");
      } else {
        renderEmptyState("No movies found. Try typing just the exact title.");
      }
      return;
    }

    renderResults(filteredAndSorted);
  };

  const allowedIndianLanguages = new Set(["te", "ta", "hi", "kn", "ml"]);

  const searchMovies = async (query) => {
    if (typeof TMDB_API_KEY !== "string" || TMDB_API_KEY.length === 0) {
      throw new Error("TMDB API key is missing.");
    }

    const languageFilter = indianOnlyEnabled ? "&with_original_language=te|ta|hi|kn|ml" : "";
    const endpoint = `https://api.themoviedb.org/3/search/movie?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}&language=en-US&region=IN&include_adult=false${languageFilter}`;
    const response = await fetch(endpoint);

    if (!response.ok) {
      throw new Error("Search request failed");
    }

    const data = await response.json();
    const filteredResults = (data.results || []).filter((movie) => {
      if (!indianOnlyEnabled) {
        return true;
      }

      return allowedIndianLanguages.has(String(movie.original_language || "").toLowerCase());
    });

    return filteredResults;
  };

  const discoverMovies = async (selectedGenreId, selectedLangCode) => {
    if (typeof TMDB_API_KEY !== "string" || TMDB_API_KEY.length === 0) {
      throw new Error("TMDB API key is missing.");
    }

    if (!selectedGenreId && !selectedLangCode) {
      return [];
    }

    const endpoint = `https://api.themoviedb.org/3/discover/movie?api_key=${TMDB_API_KEY}&with_genres=${encodeURIComponent(selectedGenreId)}&with_original_language=${encodeURIComponent(selectedLangCode)}&region=IN&sort_by=popularity.desc`;
    const response = await fetch(endpoint);

    if (!response.ok) {
      throw new Error("Discover request failed");
    }

    const data = await response.json();
    return data.results || [];
  };

  const clearDiscoverFilters = () => {
    if (genreFilterSelect) {
      genreFilterSelect.value = "";
    }

    if (languageFilterSelect) {
      languageFilterSelect.value = "";
    }
  };

  const runDiscoverFromFilters = async () => {
    const selectedGenreId = genreFilterSelect ? genreFilterSelect.value : "";
    const selectedLangCode = languageFilterSelect ? languageFilterSelect.value : "";

    if (!selectedGenreId && !selectedLangCode) {
      latestSearchResults = [];
      searchResults.innerHTML = "";
      return;
    }

    if (!navigator.onLine) {
      latestSearchResults = [];
      renderOfflineState();
      return;
    }

    renderEmptyState("Searching...");

    try {
      const movies = await discoverMovies(selectedGenreId, selectedLangCode);
      latestSearchResults = movies;
      renderSearchWithOptions();
    } catch (error) {
      renderEmptyState("Could not load results. Please try again.");
    }
  };

  const handleInput = debounce(async (event) => {
    const query = event.target.value.trim();

    if (!query) {
      await runDiscoverFromFilters();
      return;
    }

    clearDiscoverFilters();

    if (!navigator.onLine) {
      latestSearchResults = [];
      renderOfflineState();
      return;
    }

    renderEmptyState("Searching...");

    try {
      const movies = await searchMovies(query);
      latestSearchResults = movies;
      renderSearchWithOptions();
    } catch (error) {
      if (!navigator.onLine) {
        renderOfflineState();
        return;
      }
      renderEmptyState("Could not load results. Please try again.");
    }
  }, 300);

  searchInput.addEventListener("input", handleInput);

  [sortBySelect, minYearInput, newOnlyCheckbox].forEach((control) => {
    if (!control) {
      return;
    }

    control.addEventListener("input", () => {
      if (!latestSearchResults.length) {
        return;
      }

      renderSearchWithOptions();
    });

    control.addEventListener("change", () => {
      if (!latestSearchResults.length) {
        return;
      }

      renderSearchWithOptions();
    });
  });

  [genreFilterSelect, languageFilterSelect].forEach((control) => {
    if (!control) {
      return;
    }

    control.addEventListener("change", () => {
      if (searchInput.value.trim()) {
        return;
      }

      runDiscoverFromFilters();
    });
  });

  if (indianOnlyToggle) {
    indianOnlyToggle.addEventListener("click", () => {
      indianOnlyEnabled = !indianOnlyEnabled;
      indianOnlyToggle.setAttribute("aria-pressed", String(indianOnlyEnabled));
      indianOnlyToggle.classList.toggle("border-slate-500", indianOnlyEnabled);
      indianOnlyToggle.classList.toggle("bg-slate-700/40", indianOnlyEnabled);
      indianOnlyToggle.classList.toggle("text-slate-100", indianOnlyEnabled);

      const query = searchInput.value.trim();
      if (!query) {
        return;
      }

      searchInput.dispatchEvent(new Event("input"));
    });
  }

  searchResults.addEventListener("click", (event) => {
    const addButton = event.target.closest("[data-add-movie='true']");
    if (!addButton) {
      return;
    }

    const movie = {
      tmdbId: Number(addButton.dataset.tmdbId),
      title: decodeURIComponent(addButton.dataset.title || "Untitled"),
      year: addButton.dataset.year || "-",
      posterUrl: decodeURIComponent(addButton.dataset.posterUrl || ""),
    };

    showListPicker(movie);
  });

  listTypeButtons.forEach((button) => {
    button.addEventListener("click", async () => {
      if (!selectedMovie || typeof addMovie !== "function") {
        hideListPicker();
        return;
      }

      const listType = button.dataset.listType;
      const movieRecord = {
        tmdbId: selectedMovie.tmdbId,
        title: selectedMovie.title,
        year: selectedMovie.year,
        posterUrl: selectedMovie.posterUrl,
        listType,
        journalEntry: "",
        tags: "",
        createdAt: Date.now(),
      };

      try {
        await addMovie(movieRecord);
      } catch (error) {
        if (error && error.name === "ConstraintError" && typeof updateMovie === "function") {
          await updateMovie(movieRecord);
        }
      }

      hideListPicker();
      searchInput.value = "";
      renderEmptyState("Saved. Start typing to search for movies.");
      await renderSavedMovies();
    });
  });

  if (listPicker) {
    listPicker.addEventListener("click", (event) => {
      if (event.target === listPicker) {
        hideListPicker();
      }
    });
  }

  navButtons.forEach((button) => {
    button.addEventListener("click", () => {
      renderSavedMovies();
    });
  });

  renderSavedMovies();

  const showMovieSheet = async (tmdbId) => {
    if (!movieSheet || !movieSheetBackdrop) return;
    
    // Fetch individual movie detail or iterate over all
    const allMovies = await getAllMovies();
    const movie = allMovies.find(m => m.tmdbId === Number(tmdbId));
    if (!movie) return;

    activeMovieId = movie.tmdbId;

    if (sheetMovieTitle) sheetMovieTitle.textContent = movie.title || "Selected Movie";
    if (sheetMovieYear) sheetMovieYear.textContent = "Year: " + (movie.year || "-");
    
    if (sheetMoviePoster) {
      if (movie.posterUrl) {
        sheetMoviePoster.src = movie.posterUrl;
        sheetMoviePoster.classList.remove("hidden");
      } else {
        sheetMoviePoster.classList.add("hidden");
      }
    }

    if (journalText) journalText.value = movie.journalEntry || "";
    if (movieTags) movieTags.value = movie.tags || "";

    movieSheet.classList.remove("hidden", "pointer-events-none");
    movieSheet.setAttribute("aria-hidden", "false");
  };

  const hideMovieSheet = () => {
    if (!movieSheet) return;
    activeMovieId = null;
    movieSheet.classList.add("hidden", "pointer-events-none");
    movieSheet.setAttribute("aria-hidden", "true");
  };

  if (movieSheetBackdrop) {
    movieSheetBackdrop.addEventListener("click", hideMovieSheet);
  }

  if (movieSheetSave) {
    movieSheetSave.addEventListener("click", async () => {
      if (!activeMovieId || typeof updateMovie !== "function") return;
      
      const allMovies = await getAllMovies();
      const movie = allMovies.find(m => m.tmdbId === activeMovieId);
      
      if (!movie) return;

      const updatedMovie = {
        ...movie,
        journalEntry: journalText.value.trim(),
        tags: movieTags.value.trim(),
      };
      
      await updateMovie(updatedMovie);
      hideMovieSheet();
      await renderSavedMovies();
    });
  }

  [watchedGrid, watchLaterGrid, favoritesGrid].forEach(grid => {
    if (grid) {
      grid.addEventListener("click", (e) => {
        const item = e.target.closest("button[data-entry-id]");
        if (item) {
          showMovieSheet(item.dataset.entryId);
        }
      });
    }
  });

})();
