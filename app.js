import { api, downloadBackup, readLegacy } from "./db.js";
import { icon } from "./icons.js";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const normalize = text => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const year = movie => movie.date?.slice(0, 4) || "";
const hasJournal = movie => !!(movie.journal || movie.rating || movie.feeling || movie.tags);
const hasEntry = movie => movie.watchLater || movie.favorite || movie.watched || hasJournal(movie);
const grid = $("#grid");
const search = $("#movie-search");
const sort = $("#sort-by");
const filterForm = $("#filter-form");
const movieDialog = $("#movie-dialog");
const movieForm = $("#movie-form");
const settings = $("#settings");
const hero = $("#hero");
const localHost = ["localhost", "127.0.0.1"].includes(new URL(document.baseURI).hostname);
const localMessage = "Open the local app to save movies and journal entries.";
const lists = {
  "watch-later": ["watchLater", "bookmark", "Watch Later"],
  favorites: ["favorite", "heart", "Favorites"],
  watched: ["watched", "watched", "Watched"],
  journal: ["journal", "journal", "Journal"],
};
const moods = {
  "All moods": "grid", "Feel-good": "smile", "Romantic": "heart", "Thrilling": "bolt",
  "Emotional": "drop", "Inspiring": "sun", "Mind-bending": "orbit", "Funny": "laugh",
};
const indian = ["Telugu", "Hindi", "Tamil", "Kannada", "Malayalam", "Bengali", "Marathi", "Punjabi", "Gujarati"];
const spotlight = [
  ["313369", "Romance, Musical", "A jazz pianist and an aspiring actress fall in love while chasing their dreams in Los Angeles."],
  ["157336", "Sci-Fi, Adventure", "A father travels beyond our galaxy in search of a future for humanity and a way back to his daughter."],
  ["693134", "Sci-Fi, Adventure", "Paul Atreides joins the Fremen and faces a choice between the person he loves and the future of Arrakis."],
  ["1184918", "Animation, Family", "Stranded on a wild island, a robot discovers an unexpected purpose when she adopts an orphaned gosling."],
  ["579974", "Action, Drama", "Two men form an unlikely friendship in colonial India, each unaware of the other’s secret mission."],
];

const catalog = new Map();
const saved = new Map();
let tab = "discover", mood = "All moods", slide = 0, limit = 24;
let prefs = { theme: "dark", accent: "violet", compact: false };
let connected = false, tmdb = false, legacy = [];
let remote = [], loading = false, offline = false;
let debounce, controller, toastTimer;
let filters = {};
const query = () => search.value.trim();
const discovery = () => tab === "discover";
const results = new Map();

$$("[data-icon]").forEach(node => node.outerHTML = icon(node.dataset.icon));
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").hidden = true, 3200);
}

function feedback(dialog, text = "") {
  dialog.querySelector(".feedback").textContent = text;
}

function confirmAction(title, message, action) {
  const dialog = $("#confirm");
  $("#confirm-title").textContent = title;
  $("#confirm p").textContent = message;
  $('#confirm [value="confirm"]').textContent = action;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener("close",
    () => resolve(dialog.returnValue === "confirm"), { once: true }));
}

for (const dialog of $$("dialog")) {
  const close = () => dialog === movieDialog ? closeMovie() : dialog.close();
  dialog.querySelector("[data-close]")?.addEventListener("click", close);
  dialog.addEventListener("click", event => {
    if (event.target === dialog) close();
  });
}

function poster(movie) {
  const src = catalog.has(movie.id) ? "/assets/posters/" + movie.id + ".jpg" : movie.posterUrl;
  return `<span class="poster" aria-hidden="true">${icon("cinema")}<span>${esc(movie.title)}</span>
    ${src ? `<img loading="lazy" src="${esc(src)}" alt="">` : ""}</span>`;
}
document.addEventListener("error", e => {
  if (e.target.matches?.(".poster img")) e.target.remove();
}, true);

function score(movie) {
  return movie.score ? `<span class="score" title="TMDB user score">${icon("star", true)}${movie.score.toFixed(1)}</span>` : "";
}

function renderHero() {
  hero.hidden = !discovery() || !!query() || !catalog.size;
  if (hero.hidden) return;
  const [id, genre, text] = spotlight[slide];
  const movie = catalog.get(id);
  const { favorite, watchLater } = saved.get(id) || {};
  hero.dataset.movie = id;
  hero.innerHTML = `
    <img id="scene" src="/assets/scenes/${id}.jpg" alt="" fetchpriority="high">
    <div class="feature-content" aria-live="polite">
      <div class="eyebrow">${icon("sparkle")} Spotlight</div>
      <h2>${esc(movie.title)}</h2>
      <div class="metadata">${score(movie)}<span>${year(movie)}</span><span>${movie.runtime}</span><span>${genre}</span></div>
      <p>${text}</p>
      <div class="feature-actions">
        <button class="primary" data-quick="watchLater" aria-pressed="${!!watchLater}">
          ${icon(watchLater ? "check" : "bookmark")}${watchLater ? "In Watch Later" : "Watch Later"}
        </button>
        <button class="glass circle" data-quick="favorite" aria-pressed="${!!favorite}"
          title="${favorite ? "Remove from" : "Add to"} Favorites" aria-label="Favorite ${esc(movie.title)}">${icon("heart", favorite)}</button>
        <button class="glass" data-open="${id}">${icon("info")}Details</button>
      </div>
    </div>
    <div class="dots">${spotlight.map(([key], i) => `<button aria-label="Show ${esc(catalog.get(key).title)}" data-slide="${i}" aria-pressed="${slide === i}"></button>`).join("")}</div>
    <div class="arrows">
      <button class="circle glass" data-slide="${(slide + spotlight.length - 1) % spotlight.length}" aria-label="Previous movie">${icon("left")}</button>
      <button class="circle glass" data-slide="${(slide + 1) % spotlight.length}" aria-label="Next movie">${icon("right")}</button>
    </div>`;
}

function card(movie) {
  const { id, title, watchLater, favorite, watched } = movie;
  const inLater = !!watchLater;
  return `<article class="movie-card" data-movie="${id}">
    <button class="tile" data-open="${id}" aria-label="Open ${esc(title)}">
      ${poster(movie)}
      <strong title="${esc(title)}">${esc(title)}</strong>
      <span class="card-info">${year(movie)}${year(movie) && movie.score ? "<b>·</b>" : ""}${score(movie)}
        ${favorite ? icon("heart", true) : ""}${watched ? icon("watched") : ""}</span>
    </button>
    <button class="quick" data-quick="watchLater" aria-pressed="${inLater}"
      title="${inLater ? "Remove from" : "Add to"} Watch Later"
      aria-label="${inLater ? "Remove" : "Add"} ${esc(title)} ${inLater ? "from" : "to"} Watch Later">${icon("bookmark", inLater)}</button>
  </article>`;
}

function journalCard(movie) {
  const date = new Date(movie.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `<article class="journal-card">
    <button data-open="${movie.id}">${poster(movie)}
      <span class="entry">
        <small>${date}</small>
        <strong>${esc(movie.title)} ${year(movie) ? `<small>(${year(movie)})</small>` : ""}</strong>
        <span class="review-meta"><span>${"★".repeat(movie.rating)}</span>${esc(movie.feeling)}</span>
        <span class="thoughts">${esc(movie.journal)}</span>
        <small>${esc(movie.tags)}</small>
      </span>
    </button>
    <button class="circle" data-share="${movie.id}" aria-label="Share thoughts on ${esc(movie.title)}">${icon("share")}</button>
  </article>`;
}

function libraryEntries() {
  if (discovery()) return [...saved.values()];
  return [...saved.values()].filter(movie => tab === "journal" ? hasJournal(movie) : movie[lists[tab][0]])
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function matches(movie) {
  if (filters.genre && !movie.genres?.includes(filters.genre)) return false;
  if (filters.language && movie.language !== filters.language) return false;
  if (filters.indian && !indian.includes(movie.language)) return false;
  if (filters.year && Number(year(movie)) < Number(filters.year)) return false;
  if (filters.recent) {
    const days = (Date.now() - Date.parse(movie.date)) / 86400000;
    if (!(days >= 0 && days <= 60) || movie.date.length < 10) return false;
  }
  if (discovery() && !query() && mood !== "All moods") return movie.moods?.includes(mood);
  return true;
}

function filteredMovies() {
  const q = normalize(query());
  let local = discovery() ? [...catalog.values()] : libraryEntries();
  if (q) {
    if (discovery()) local.push(...saved.values());
    local = local.filter(movie => normalize([movie.title, movie.director, ...(discovery() ? [] :
      [movie.feeling, movie.tags, movie.journal])].join(" ")).includes(q));
  }
  // Prefer catalog metadata and one saved identity across the local and online providers.
  const unique = new Map(), titles = new Set();
  for (const movie of [...local, ...remote]) {
    const key = normalize(movie.title) + "|" + year(movie);
    if (titles.has(key) && movie.id.startsWith("tt") && !saved.has(movie.id)) continue;
    titles.add(key);
    unique.set(movie.id, saved.get(movie.id) || catalog.get(movie.id) || movie);
  }
  const movies = [...unique.values()].filter(matches);
  const by = {
    rating: (a,b) => (b.score || 0) - (a.score || 0),
    personal: (a,b) => (b.rating || 0) - (a.rating || 0),
    newest: (a,b) => b.date.localeCompare(a.date),
    oldest: (a,b) => (a.date || "9999").localeCompare(b.date || "9999"),
    title: (a,b) => a.title.localeCompare(b.title),
  };
  if (by[sort.value]) movies.sort(by[sort.value]);
  else if (q && discovery()) movies.sort((a,b) => Number(normalize(b.title) === q) - Number(normalize(a.title) === q));
  return movies;
}

function emptyView() {
  if (loading) return "";
  if (query() || Object.keys(filters).length || (discovery() && mood !== "All moods")) {
    return `<div class="empty">${icon("search")}<h2>No matches</h2><p>Try another title or clear your filters.</p>
      <button class="soft" data-reset>Clear search &amp; filters</button></div>`;
  }
  const texts = {
    "watch-later": ["What’s next?", "Tap the bookmark on any movie to save it here."],
    favorites: ["Keep your favorites close", "Tap the heart on a movie you love to add it here."],
    watched: ["Your watch history", "Open a movie and mark it as watched to keep track."],
    journal: ["Your movie journal", "Open a movie to rate it, capture a feeling or write your thoughts."],
  };
  if (discovery()) return "";
  const [title, description] = texts[tab];
  return `<div class="empty">${icon(lists[tab][1])}<h2>${title}</h2><p>${description}</p>
    <a class="primary" href="#discover">${icon("compass")}Discover movies</a></div>`;
}

function renderGrid() {
  const browsing = discovery() && !query();
  const movies = filteredMovies();
  results.clear();
  for (const movie of movies) results.set(movie.id, movie);
  $("#heading").textContent = discovery() ? (browsing ? "Explore by mood" : "Search results") : lists[tab][2];
  $("#moods").hidden = !browsing;
  $$("#moods button").forEach(btn => btn.setAttribute("aria-pressed", btn.dataset.mood === mood));
  $("#manual").hidden = browsing;
  $("#filter-count").textContent = Object.keys(filters).length;
  $("#filter-count").hidden = !Object.keys(filters).length;
  $("#sort-label").textContent = sort.selectedOptions[0].textContent;
  $("#clear-search").hidden = !search.value;
  $("kbd").hidden = !!search.value;
  const status = $("#search-status");
  status.textContent = loading ? "Searching online…" : offline ? "Online search is unavailable. Showing local matches." :
    query() ? `${movies.length} ${movies.length === 1 ? "match" : "matches"}` : "";
  status.hidden = !status.textContent;
  grid.classList.toggle("entries", tab === "journal");
  grid.innerHTML = movies.length ? movies.slice(0, limit).map(tab === "journal" ? journalCard : card).join("") : emptyView();
  $("#show-more").hidden = movies.length <= limit;
}

function refresh() {
  clearTimeout(debounce);
  controller?.abort();
  remote = [];
  limit = 24;
  const q = query();
  const hasDiscovery = tmdb && (filters.genre || filters.language || filters.indian || filters.recent);
  loading = !!(connected && discovery() && (q.length >= 2 || (!q && hasDiscovery && mood === "All moods")));
  offline = false;
  renderHero();
  renderGrid();
  if (!loading) return;
  const params = new URLSearchParams({ ...filters, q });
  controller = new AbortController();
  const { signal } = controller;
  debounce = setTimeout(async () => {
    try {
      const response = await api("search?" + params, "GET", undefined, signal);
      if (!signal.aborted) remote = response.results;
    } catch {
      if (!signal.aborted) offline = true;
    }
    if (!signal.aborted) {
      loading = false;
      renderGrid();
    }
  }, 320);
}

function navigate() {
  const target = location.hash.slice(1);
  tab = Object.hasOwn(lists, target) ? target : "discover";
  for (const link of $$("nav a")) {
    if (link.hash === "#" + tab) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = (discovery() ? "Discover" : lists[tab][2]) + " · My Cinema";
  sort.options[0].textContent = discovery() ? "Recommended" : "Recently updated";
  sort.value = "default";
  search.placeholder = discovery() ? "Search movies…" : tab === "journal" ? "Search journal…" : "Search this list…";
  resetView();
}

function resetView() {
  filters = {};
  mood = "All moods";
  search.value = "";
  refresh();
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", navigate);
$$("nav a, .brand").forEach(link => link.addEventListener("click", () => {
  if (link.hash === location.hash) navigate();
}));
search.addEventListener("input", () => {
  refresh();
  window.scrollTo(0, 0);
});
$("#clear-search").onclick = () => {
  search.value = "";
  search.focus();
  refresh();
};
document.addEventListener("keydown", event => {
  if (event.key === "/" && !event.metaKey && !event.ctrlKey && !$("dialog[open]") && document.activeElement !== search) {
    event.preventDefault();
    search.focus();
  }
});
sort.onchange = renderGrid;
$("#show-more").onclick = () => {
  limit += 24;
  renderGrid();
};

$("#moods").innerHTML = Object.entries(moods).map(([name, glyph]) =>
  `<button data-mood="${name}">${icon(glyph)}${name}</button>`).join("");
$("#moods").onclick = event => {
  const button = event.target.closest("button");
  if (!button) return;
  mood = button.dataset.mood;
  refresh();
};

function addOptions(selector, values) {
  for (const value of values.sort()) $(selector).add(new Option(value, value));
}
addOptions("#genre-filter", ["Action","Adventure","Animation","Comedy","Crime","Documentary","Drama","Family","Fantasy","History","Horror","Music","Mystery","Romance","Sci-Fi","Thriller","War","Western"]);
addOptions("#language-filter", [...indian, "English","Japanese","Korean","French","Spanish","German","Italian"]);

$("#filters").onclick = () => {
  filterForm.reset();
  for (const [key, value] of Object.entries(filters)) {
    const control = filterForm.elements[key];
    if (control.type === "checkbox") control.checked = true;
    else control.value = value;
  }
  $("#filter-hint").textContent = !tmdb && discovery()
    ? "Genre and language filters apply to movies with catalog details." : "";
  $("#filter-dialog").showModal();
};
filterForm.onsubmit = event => {
  event.preventDefault();
  filters = Object.fromEntries([...new FormData(filterForm)].filter(([, value]) => value));
  $("#filter-dialog").close();
  refresh();
};

function withMetadata(movie) {
  const film = catalog.get(movie.id);
  return film ? { ...movie, ...film } : movie;
}

let writing = false;
async function persist(movie, remove = false) {
  if (!connected) throw new Error(localHost ? "Reconnect your local library to save changes." : localMessage);
  if (writing) throw new Error("Please wait for the previous save.");
  writing = true;
  try {
    const data = await api("movies/" + movie.id, remove ? "DELETE" : "PUT", movie);
    if (remove) saved.delete(movie.id);
    else saved.set(movie.id, withMetadata(data));
    renderGrid();
    renderHero();
  } catch (error) {
    if (error.status === 409) await connect();
    throw error;
  } finally {
    writing = false;
  }
}

async function quickSave(button) {
  const id = button.closest("[data-movie]").dataset.movie;
  const key = button.dataset.quick;
  const movie = { ...(saved.get(id) || catalog.get(id) || results.get(id)) };
  movie[key] = !movie[key];
  button.disabled = true;
  try {
    await persist(movie, !hasEntry(movie));
    const list = key === "watchLater" ? "Watch Later" : "Favorites";
    toast(`${movie[key] ? "Added to" : "Removed from"} ${list}`);
    const selector = button.classList.contains("quick") ? ".movie-card" : "#hero";
    $(`${selector}[data-movie="${id}"] [data-quick="${key}"]`)?.focus({ preventScroll: true });
  } catch (error) {
    button.disabled = false;
    toast(error.message);
  }
}

$("main").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { open, slide: index, quick, share, reset } = button.dataset;
  if (index !== undefined) {
    const label = button.getAttribute("aria-label");
    slide = Number(index);
    renderHero();
    $$("#hero button").find(el => el.getAttribute("aria-label") === label)?.focus({ preventScroll: true });
  } else if (quick) quickSave(button);
  else if (reset !== undefined) resetView();
  else if (open) openMovie(saved.get(open) || results.get(open) || catalog.get(open));
  else if (share) shareReview(saved.get(share));
});

let touchX;
hero.addEventListener("touchstart", e => touchX = e.touches[0].clientX, { passive: true });
hero.addEventListener("touchend", e => {
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) < 60) return;
  slide = (slide + (dx < 0 ? 1 : -1) + spotlight.length) % spotlight.length;
  renderHero();
});

let draft, initialDraft;
const feelings = ["Happy", "Moved", "Inspired", "Excited", "In love", "Sad", "Amazed", "Thoughtful", "Disappointed", "Confused"];
const journal = $("#journal-text");
const tags = $("#movie-tags");
$("#manual").onclick = () => {
  const list = discovery() || tab === "journal" ? "watchLater" : lists[tab][0];
  openMovie({ id: "manual-" + crypto.randomUUID(), title: query(), [list]: true, date: "" });
};

function openMovie(movie) {
  draft = { feeling: "", rating: 0, favorite: false, watched: false, watchLater: false, ...movie };
  const manual = draft.id.startsWith("manual-");
  movieDialog.setAttribute("aria-labelledby", manual ? "manual-title" : "movie-title");
  $("#manual-fields").hidden = !manual;
  $("#new-title").disabled = $("#new-year").disabled = !manual;
  $("#new-title").value = draft.title;
  $("#new-year").value = year(draft);
  $("#manual-title").textContent = draft.updatedAt ? "Edit movie" : "Add a movie";
  $("#movie-summary").hidden = manual;
  $("#movie-summary").innerHTML = manual ? "" : `
    <div class="movie-header">
      ${poster(draft)}
      <div><h2 id="movie-title">${esc(draft.title)}</h2>
        <p class="detail-line">${[year(draft), draft.runtime, draft.language].filter(Boolean).map(esc).join(" · ")} ${score(draft)}</p>
        <p class="detail-line">${esc(draft.genres?.join(", "))}</p>
        ${draft.director ? `<p class="detail-line">Directed by ${esc(draft.director)}</p>` : ""}
      </div>
    </div>
    ${draft.overview ? `<p class="overview collapsed" id="plot">${esc(draft.overview)}</p>
      <button type="button" id="overview-toggle" class="text-button" aria-controls="plot" aria-expanded="false">Read more</button>` : ""}`;
  journal.value = draft.journal || "";
  tags.value = draft.tags || "";
  $("#delete-movie").hidden = !draft.updatedAt;
  $("#save").textContent = draft.updatedAt ? "Save changes" : "Save movie";
  feedback(movieDialog);
  $(".list-buttons").innerHTML = Object.values(lists).slice(0, 3).map(([key, glyph, label]) =>
    `<button type="button" data-list="${key}">${icon(glyph)}${label}</button>`).join("");
  $("#rating").innerHTML = [1,2,3,4,5].map(n =>
    `<button type="button" data-stars="${n}" title="${n}/5 · tap again to clear" aria-label="${n} out of 5">${icon("star")}</button>`).join("");
  $("#feelings").innerHTML = feelings.map(name =>
    `<button type="button" data-feeling="${name}">${name}</button>`).join("");
  updateDraft();
  initialDraft = JSON.stringify(draft);
  movieDialog.showModal();
  const plot = $("#plot");
  if (plot) {
    const toggle = $("#overview-toggle");
    toggle.hidden = plot.scrollHeight <= plot.clientHeight;
    toggle.onclick = () => {
      const collapsed = plot.classList.toggle("collapsed");
      toggle.textContent = collapsed ? "Read more" : "Show less";
      toggle.setAttribute("aria-expanded", !collapsed);
    };
  }
  movieDialog.scrollTop = 0;
  if (manual) $("#new-title").focus();
}

function updateDraft() {
  draft.journal = journal.value.trim();
  draft.tags = tags.value.trim();
  if (!$("#manual-fields").hidden) {
    draft.title = $("#new-title").value.trim();
    draft.date = $("#new-year").value;
  }
  $$("[data-list]").forEach(btn => btn.setAttribute("aria-pressed", draft[btn.dataset.list]));
  $$("[data-stars]").forEach(btn => {
    btn.classList.toggle("lit", +btn.dataset.stars <= draft.rating);
    btn.setAttribute("aria-pressed", +btn.dataset.stars === draft.rating);
  });
  $$("[data-feeling]").forEach(btn => btn.setAttribute("aria-pressed", draft.feeling === btn.dataset.feeling));
  $("#share").disabled = !draft.title || !hasJournal(draft);
  $("#save").disabled = !draft.title || (!draft.updatedAt && !hasEntry(draft));
}

movieForm.oninput = updateDraft;
movieForm.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { list, feeling, stars } = button.dataset;
  if (list) {
    draft[list] = !draft[list];
    if (list === "watched" && draft.watched) draft.watchLater = false;
  } else if (feeling) draft.feeling = draft.feeling === feeling ? "" : feeling;
  else if (stars) draft.rating = draft.rating === Number(stars) ? 0 : Number(stars);
  else return;
  updateDraft();
});

async function closeMovie() {
  if (writing) return;
  if (JSON.stringify(draft) !== initialDraft &&
      !await confirmAction("Discard changes?", "Your latest edits haven’t been saved.", "Discard")) return;
  movieDialog.close();
}
movieDialog.oncancel = event => {
  event.preventDefault();
  closeMovie();
};
movieForm.onsubmit = async event => {
  event.preventDefault();
  updateDraft();
  if (!hasEntry(draft)) return removeMovie();
  try {
    $("#save").disabled = true;
    await persist(draft);
    movieDialog.close();
    toast(hasJournal(draft) ? "Movie and journal saved" : "Movie saved");
  } catch (error) {
    $("#save").disabled = false;
    feedback(movieDialog, error.message);
  }
};

async function removeMovie() {
  if (!await confirmAction("Remove movie?", `Remove “${draft.title}” from all lists and delete its journal entry?`, "Remove")) return;
  try {
    await persist(draft, true);
    movieDialog.close();
    toast("Movie removed");
  } catch (error) {
    feedback(movieDialog, error.message);
  }
}
$("#delete-movie").onclick = removeMovie;

const shareDialog = $("#share-dialog");
const shareText = $("#share-dialog textarea");
function shareReview(movie) {
  shareText.value = [
    movie.title + (year(movie) ? " (" + year(movie) + ")" : ""),
    [movie.rating ? movie.rating + "/5 ★" : "", movie.feeling].filter(Boolean).join(" · "),
    movie.journal, movie.tags,
  ].filter(Boolean).join("\n\n");
  $("#native-share").hidden = !navigator.share;
  feedback(shareDialog);
  shareDialog.showModal();
}
$("#share").onclick = () => shareReview(draft);
$("#copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(shareText.value);
    feedback(shareDialog, "Copied to clipboard.");
  } catch {
    shareText.select();
    feedback(shareDialog, "Text selected. Use your device’s Copy command.");
  }
};
$("#native-share").onclick = async () => {
  try {
    await navigator.share({ text: shareText.value });
    shareDialog.close();
  } catch (error) {
    if (error.name !== "AbortError") feedback(shareDialog, "Could not share. Try copying the text.");
  }
};

const lightMode = matchMedia("(prefers-color-scheme: light)");
function applyPrefs(values) {
  prefs = values;
  document.documentElement.classList.toggle("system-light", lightMode.matches);
  document.documentElement.dataset.theme = prefs.theme;
  document.documentElement.dataset.accent = prefs.accent;
  grid.classList.toggle("compact", prefs.compact);
  $("#compact").checked = prefs.compact;
  $$("#settings [data-theme]").forEach(btn => btn.setAttribute("aria-pressed", btn.dataset.theme === prefs.theme));
  $$("#settings [data-accent]").forEach(btn => {
    btn.setAttribute("aria-pressed", btn.dataset.accent === prefs.accent);
    btn.innerHTML = btn.dataset.accent === prefs.accent ? icon("check") : "";
  });
  $('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor;
}
lightMode.addEventListener("change", () => {
  if (prefs?.theme === "system") applyPrefs(prefs);
});

async function customize(values) {
  const previous = prefs;
  applyPrefs({ ...prefs, ...values });
  if (!connected) return feedback(settings, "Preview only. Reconnect your local library to keep these preferences.");
  try {
    await api("settings", "PUT", prefs);
    feedback(settings);
  } catch (error) {
    applyPrefs(previous);
    feedback(settings, error.message);
  }
}

function libraryInfo() {
  $("#library-info").textContent = connected
    ? `${saved.size} ${saved.size === 1 ? "movie" : "movies"} · SQLite on this computer. Export a copy before moving devices.`
    : "Local library disconnected. Your original browser data hasn’t been changed.";
  $("#export").disabled = $("#import").disabled = !connected;
  $("#provider").textContent = !connected ? "" : tmdb ? "Search powered by TMDB." : "Online title search by Cinemeta.";
  $("#legacy").hidden = !legacy.length;
  $("#legacy").textContent = connected ? "Import original browser library" : "Export original browser library";
}

$("#settings-open").onclick = () => {
  feedback(settings);
  libraryInfo();
  settings.showModal();
};
$$("button[data-theme]").forEach(btn => btn.onclick = () => customize({ theme: btn.dataset.theme }));
$$("button[data-accent]").forEach(btn => btn.onclick = () => customize({ accent: btn.dataset.accent }));
$("#compact").onchange = event => customize({ compact: event.target.checked });
$("#export").onclick = async () => {
  try {
    const data = await api("library");
    downloadBackup(data.movies);
    feedback(settings, "Backup ready.");
  } catch (error) {
    feedback(settings, error.message);
  }
};

async function importBackup(data) {
  const { imported, skipped } = await api("import", "POST", data);
  await connect();
  libraryInfo();
  const text = `Imported ${imported}. Skipped ${skipped} already in your library.`;
  if (settings.open) feedback(settings, text);
  else toast(text);
}

$("#import").onclick = () => $("#backup-file").click();
$("#backup-file").onchange = async event => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error("Choose a backup smaller than 32 MB.");
    await importBackup(JSON.parse(await file.text()));
  } catch (error) {
    feedback(settings, error instanceof SyntaxError ? "Choose a valid My Cinema JSON backup." : error.message);
  } finally {
    event.target.value = "";
  }
};

function hideMigration() {
  $("#migration").hidden = true;
  // Only a dismissed notice is remembered here, never the library or reviews.
  try { localStorage.setItem("cinema-migration-dismissed", "1"); } catch {}
}
$("#dismiss").onclick = hideMigration;
$("#legacy").onclick = $("#migrate").onclick = async () => {
  if (!connected) return downloadBackup(legacy);
  try {
    await importBackup({ movies: legacy });
    hideMigration();
  } catch (error) {
    if (settings.open) feedback(settings, error.message);
    else toast(error.message);
  }
};

async function connect({ checkForChanges = false } = {}) {
  if (!localHost) {
    $("#connection").hidden = false;
    $("#connection span").textContent = "Catalog preview. " + localMessage;
    $("#reconnect").outerHTML = '<a class="soft" href="http://127.0.0.1:8000/">Open local app</a>';
    $("#migrate").textContent = "Export JSON";
    return;
  }
  try {
    const data = await api("library");
    if (checkForChanges && (writing || $("dialog[open]"))) return;
    if (checkForChanges && connected && data.tmdb === tmdb &&
        data.movies.length === saved.size &&
        data.movies.every(movie => saved.get(movie.id)?.updatedAt === movie.updatedAt)) {
      applyPrefs(data.settings);
      return;
    }
    saved.clear();
    for (const movie of data.movies) saved.set(movie.id, withMetadata(movie));
    applyPrefs(data.settings);
    connected = true;
    tmdb = data.tmdb;
  } catch {
    connected = false;
  }
  $("#connection").hidden = connected;
  $("#migrate").textContent = connected ? "Import movies" : "Export JSON";
  refresh();
}
$("#reconnect").onclick = () => connect();
if (localHost) {
  window.addEventListener("online", () => connect());
  // Another tab or browser can have changed the same SQLite library.
  window.addEventListener("focus", () => {
    if (!writing && !$("dialog[open]")) connect({ checkForChanges: true });
  });
}

async function start() {
  applyPrefs(prefs);
  try {
    const films = await (await fetch("/catalog.json")).json();
    films.forEach(movie => catalog.set(movie.id, movie));
  } catch {
    toast("Could not load movie suggestions. You can still search and open your lists.");
  }
  navigate();
  await connect();
  try {
    legacy = await readLegacy();
    if (legacy.length && !localStorage.getItem("cinema-migration-dismissed")) {
      $("#migration-message").textContent = `Found ${legacy.length} movies in your original browser library.`;
      $("#migration").hidden = false;
    }
  } catch {
    // The original IndexedDB may be disabled; SQLite does not depend on it.
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}
start();
