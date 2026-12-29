import { api, downloadBackup, readLegacy, localHost } from "./db.js";
import { setupSync } from "./sync.mjs";
import { icon } from "./icons.js";
import { recommend, viewOrder } from "./recommendations.mjs";
import { summarizeYear } from "./year.mjs";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const normalize = text => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const year = movie => movie.date?.slice(0, 4) || "";
const hasJournal = movie => !!(movie.journal || movie.rating || movie.feeling || movie.tags);
const hasEntry = movie => movie.kept || movie.collectionIds?.length || movie.watchLater || movie.favorite || movie.watched || hasJournal(movie);
const grid = $("#grid");
const search = $("#movie-search");
const sort = $("#sort-by");
const filterForm = $("#filter-form");
const movieDialog = $("#movie-dialog");
const movieForm = $("#movie-form");
const settings = $("#settings");
const hero = $("#hero");
const localMessage = "Library unavailable. Check storage permissions and reconnect.";
const lists = {
  "watch-later": ["watchLater", "bookmark", "Watch Later"],
  favorites: ["favorite", "heart", "Favorites"],
  watched: ["watched", "watched", "Watched"],
  journal: ["journal", "journal", "Journal"],
  collections: ["collectionIds", "folder", "Collections"],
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
let collections = [], activeCollection = "";
const displayDay = day => day ? new Date(day + "T12:00:00").toLocaleDateString(undefined,
  { month: "short", day: "numeric", year: "numeric" }) : "Date unknown";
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
  const date = movie.entryId ? displayDay(movie.watchedOn) : "Movie notes";
  return `<article class="journal-card">
    <button data-open="${movie.id}" data-entry="${movie.entryId}">${poster(movie)}
      <span class="entry">
        <small>${date}${movie.entryId && !movie.watchedOn ? ' · <span class="date-link">Add date</span>' : ""}</small>
        <strong>${esc(movie.title)} ${year(movie) ? `<small>(${year(movie)})</small>` : ""}</strong>
        <span class="review-meta"><span>${"★".repeat(movie.rating)}</span>${esc(movie.feeling)}</span>
        <span class="thoughts">${esc(movie.journal)}</span>
        <small>${esc(movie.tags)}</small>
      </span>
    </button>
    <button class="circle" data-share="${movie.id}" data-entry="${movie.entryId}" aria-label="Share thoughts on ${esc(movie.title)}">${icon("share")}</button>
  </article>`;
}

function libraryEntries() {
  if (discovery()) return [...saved.values()];
  if (tab === "journal") {
    return [...saved.values()].flatMap(movie => [
      ...movie.viewings.map(v => ({ ...movie, ...v, id: movie.id, entryId: v.id })),
      ...(hasJournal(movie) ? [{ ...movie, watchedOn: "", entryId: "" }] : []),
    ]).sort((a, b) => b.watchedOn.localeCompare(a.watchedOn) || b.updatedAt - a.updatedAt);
  }
  return [...saved.values()].filter(movie => tab === "collections"
    ? !activeCollection || movie.collectionIds.includes(activeCollection) : movie[lists[tab][0]])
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

let watchYear = String(new Date().getFullYear());
let breakdown = "all";
let choices = [];

function yearTimeline(entries) {
  const current = new Date().getFullYear();
  const years = new Set([watchYear, ...Array.from({length: 5}, (_, n) => String(current - n))]);
  for (const entry of entries) if (entry.watchedOn) years.add(entry.watchedOn.slice(0, 4));
  $("#watch-year").replaceChildren(...[...years].sort().reverse().map(y => new Option(y, y)));
  $("#watch-year").value = watchYear;
  const stats = summarizeYear(entries, watchYear);
  const total = stats.dated.length;
  choices = [];
  function choice(key, label, rows, content) {
    const index = choices.push({ key, label, rows }) - 1;
    return `<button data-summary="${index}" aria-pressed="${breakdown === key}" ${rows.length ? "" : "disabled"}>${content}</button>`;
  }
  function metric(key, label, rows, value = rows.length, detail = "") {
    return choice(key, label, rows, `<span>${label}</span><strong>${value}</strong><small>${detail}</small>`);
  }
  function chart(title, groups) {
    return `<div><h3>${title}</h3>${groups.slice(0, 4).map(([name, rows]) =>
      choice(title + ":" + name, name, rows, `<span>${esc(name)}</span>
        <meter aria-label="${esc(name)}" min="0" max="${total}" value="${rows.length}"></meter>
        <b>${rows.length}</b>`)).join("") || '<small>None recorded</small>'}</div>`;
  }
  const time = stats.minutes;
  $("#year-summary").innerHTML = total ? `
    <div class="year-stats">
      ${metric("dated", "Viewings", stats.dated)}
      ${metric("first", "Unique films", stats.first, stats.first.length, "First watch this year")}
      ${metric("repeats", "Rewatches", stats.repeats)}
      ${metric("rated", "Avg. rating", stats.rated, stats.average ? stats.average.toFixed(1) + " / 5" : "—", stats.rated.length + " rated")}
      ${metric("timed", "Watch time", stats.timed, time ? Math.floor(time / 60) + "h " + time % 60 + "m" : "—", stats.timed.length + " known runtimes")}
    </div>
    <div class="year-charts">${chart("Top feelings", stats.feelings)}${chart("Top genres", stats.genres)}</div>
    <p class="hint">Counts by viewing. Select a total or bar to see its entries below.</p>`
    : `<p class="hint">No viewings dated ${watchYear}. Log a viewing or add a date to a past watch.</p>`;
  const tabs = [
    choice("all", "All entries", entries, "All entries"),
    choice("dated", "Viewings", stats.dated, watchYear + " · " + total),
    choice("undated", "Undated", stats.undated, "Undated · " + stats.undated.length),
    choice("notes", "Movie notes", stats.notes, "Movie notes · " + stats.notes.length),
  ];
  const selected = choices.find(c => c.key === breakdown);
  if (!selected || (!selected.rows.length && !["all", "dated"].includes(breakdown))) {
    breakdown = "all";
    return yearTimeline(entries);
  }
  const detail = ["all","dated","undated","notes"].includes(breakdown) ? "" :
    `<strong>${watchYear} · ${esc(selected.label)} (${selected.rows.length})</strong>`;
  $("#timeline-controls").innerHTML = tabs.join("") + detail;
  const included = new Set(selected.rows);
  return entries.filter(entry => included.has(entry));
}

function expandYear(expanded) {
  $("#year-summary").hidden = !expanded;
  $("#toggle-year").setAttribute("aria-expanded", expanded);
}
$("#toggle-year").onclick = () => expandYear($("#year-summary").hidden);

function selectSummary(key) {
  breakdown = key;
  limit = 24;
  filters = {};
  search.value = "";
  renderGrid();
}
$("#watch-year").onchange = event => {
  watchYear = event.target.value;
  expandYear(true);
  selectSummary("dated");
};
for (const section of [$("#year-summary"), $("#timeline-controls")]) {
  section.onclick = event => {
    const button = event.target.closest("[data-summary]");
    if (!button) return;
    selectSummary(choices[button.dataset.summary].key);
    $("#timeline-controls").scrollIntoView({ block: "start" });
    section.querySelector(`[data-summary="${button.dataset.summary}"]`)?.focus({ preventScroll: true });
  };
}

function filteredMovies() {
  const q = normalize(query());
  let local = discovery() ? [...catalog.values()] : libraryEntries();
  if (tab === "journal") local = yearTimeline(local);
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
    if (tab === "journal") unique.set(movie.id + ":" + movie.entryId, movie);
    else unique.set(movie.id, saved.get(movie.id) || catalog.get(movie.id) || movie);
  }
  const movies = [...unique.values()].filter(matches);
  const by = {
    rating: (a,b) => (b.score || 0) - (a.score || 0),
    personal: (a,b) => personalRating(b) - personalRating(a),
    newest: (a,b) => b.date.localeCompare(a.date),
    oldest: (a,b) => (a.date || "9999").localeCompare(b.date || "9999"),
    title: (a,b) => a.title.localeCompare(b.title),
  };
  if (by[sort.value]) movies.sort(by[sort.value]);
  else if (q && discovery()) movies.sort((a,b) => Number(normalize(b.title) === q) - Number(normalize(a.title) === q));
  return movies;
}

function personalRating(movie) {
  if (tab === "journal") return movie.rating;
  return movie.viewings?.find(v => v.rating)?.rating || movie.rating || 0;
}

function emptyView() {
  if (loading) return "";
  if (query() || Object.keys(filters).length || (discovery() && mood !== "All moods")) {
    return `<div class="empty">${icon("search")}<h2>No matches</h2><p>Try another title or clear your filters.</p>
      <button class="soft" data-reset>Clear search &amp; filters</button></div>`;
  }
  if (tab === "journal" && breakdown === "dated") return "";
  const texts = {
    "watch-later": ["What’s next?", "Tap the bookmark on any movie to save it here."],
    favorites: ["Keep your favorites close", "Tap the heart on a movie you love to add it here."],
    watched: ["Your watch history", "Open a movie and mark it as watched to keep track."],
    journal: ["Your movie journal", "Open a movie to rate it, capture a feeling or write your thoughts."],
    collections: ["Your collection is empty", "Open a movie, expand Collections and choose where to keep it."],
  };
  if (discovery()) return "";
  const [title, description] = texts[tab];
  return `<div class="empty">${icon(lists[tab][1])}<h2>${title}</h2><p>${description}</p>
    <a class="primary" href="#discover">${icon("compass")}Discover movies</a></div>`;
}

function renderPicks(browsing) {
  $("#for-you").hidden = !browsing;
  const show = browsing && $("#for-you").getAttribute("aria-expanded") === "true";
  $("#picks").hidden = !show;
  if (!show) return new Set();
  const picks = recommend([...catalog.values()].filter(matches), saved.values(), mood);
  $("#pick-heading").textContent = picks.some(p => p.rank) ? "For you" : "Mood picks";
  $("#pick-row").innerHTML = picks.length ? picks.map(({ movie, reason }) => `
    <button class="pick" data-open="${movie.id}">${poster(movie)}
      <span><strong>${esc(movie.title)}</strong><small>${esc(reason)}</small></span>
    </button>`).join("") : '<p class="hint">No unwatched catalog picks match. Try another mood or change your filters.</p>';
  return new Set(picks.map(p => p.movie.id));
}

$("#for-you").onclick = event => {
  const button = event.currentTarget;
  button.setAttribute("aria-expanded", button.getAttribute("aria-expanded") !== "true");
  renderGrid();
};

function renderGrid() {
  $("#year-panel").hidden = $("#timeline-controls").hidden = tab !== "journal";
  const browsing = discovery() && !query();
  const picks = renderPicks(browsing);
  const movies = filteredMovies().filter(m => !picks.has(m.id));
  results.clear();
  for (const movie of movies) results.set(movie.id, movie);
  $("#heading").textContent = discovery() ? (browsing ? "Explore by mood" : "Search results") : lists[tab][2];
  $("#moods").hidden = !browsing;
  $("#collection-controls").hidden = tab !== "collections";
  if (tab === "collections") {
    $("#collection-select").replaceChildren(new Option("All saved movies", ""),
      ...collections.map(c => new Option(c.name, c.id)));
    $("#collection-select").value = activeCollection;
    $("#edit-collection").hidden = !activeCollection;
  }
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
  grid.innerHTML = movies.length ? movies.slice(0, limit).map(tab === "journal" ? journalCard : card).join("") : picks.size ? "" : emptyView();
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
  breakdown = "all";
  const target = location.hash.slice(1);
  tab = Object.hasOwn(lists, target) ? target : "discover";
  for (const link of $$("nav a")) {
    if (link.hash === "#" + tab) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = (discovery() ? "Discover" : lists[tab][2]) + " · My Cinema";
  sort.options[0].textContent = discovery() ? "Recommended" : tab === "journal" ? "Viewing date" : "Recently updated";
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
  if (tab === "journal" && query()) expandYear(false);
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
  return { ...movie, ...film, viewings: (movie.viewings || []).slice().sort(viewOrder),
    collectionIds: movie.collectionIds || [] };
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
  else if (open) {
    openMovie(saved.get(open) || results.get(open) || catalog.get(open), button.dataset.entry);
    if (event.target.closest(".date-link")) $("#watched-on").focus();
  }
  else if (share) {
    const movie = saved.get(share);
    shareReview({ ...movie, ...movie.viewings.find(v => v.id === button.dataset.entry) });
  }
});

let touchX;
hero.addEventListener("touchstart", e => touchX = e.touches[0].clientX, { passive: true });
hero.addEventListener("touchend", e => {
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) < 60) return;
  slide = (slide + (dx < 0 ? 1 : -1) + spotlight.length) % spotlight.length;
  renderHero();
});

let draft, initialDraft, editing;
const collectionDialog = $("#collection-dialog");
let managedId;

function renderMembership() {
  $("#membership-count").textContent = draft.collectionIds.length || "";
  $("#membership-options").innerHTML = collections.map(c => `
    <div><label><input type="checkbox" value="${c.id}" ${draft.collectionIds.includes(c.id) ? "checked" : ""}>
    ${esc(c.name)}</label><button type="button" data-manage="${c.id}" class="text-button">Manage</button></div>`).join("");
}

$("#membership-options").onchange = () => {
  draft.collectionIds = $$("#membership-options :checked").map(el => el.value).sort();
  $("#membership-count").textContent = draft.collectionIds.length || "";
  updateDraft();
};
$("#membership-options").onclick = event => {
  if (event.target.dataset.manage) manageCollection(event.target.dataset.manage);
};
$("#collection-select").onchange = event => {
  activeCollection = event.target.value;
  resetView();
};
$("#edit-collection").onclick = () => manageCollection(activeCollection);
$$("[data-new-collection]").forEach(btn => btn.onclick = () => manageCollection());
function manageCollection(id) {
  managedId = id;
  $("#collection-title").textContent = id ? "Manage collection" : "New collection";
  $("#collection-name").value = collections.find(c => c.id === id)?.name || "";
  $("#save-collection").textContent = id ? "Rename" : "Create";
  $("#delete-collection").hidden = !id;
  feedback(collectionDialog);
  collectionDialog.showModal();
}
async function changeCollection(remove) {
  if (!connected) return feedback(collectionDialog, localMessage);
  if (remove && !await confirmAction("Delete collection?", "The movies and their journal entries will stay in your library.", "Delete")) return;
  const id = managedId;
  const name = $("#collection-name").value.trim();
  try {
    $("#collection-form").inert = true;
    const group = await api("collections", remove ? "DELETE" : id ? "PUT" : "POST", { id, name });
    collections = collections.filter(c => c.id !== group.id);
    if (!remove) collections.push(group);
    collections.sort((a,b) => a.name.localeCompare(b.name));
    if (remove) {
      for (const movie of saved.values()) movie.collectionIds = movie.collectionIds.filter(key => key !== id);
      if (activeCollection === id) activeCollection = "";
    }
    if (movieDialog.open) {
      if (!id) draft.collectionIds.push(group.id);
      if (remove) draft.collectionIds = draft.collectionIds.filter(key => key !== id);
      renderMembership();
      updateDraft();
    } else if (!remove) activeCollection = group.id;
    collectionDialog.close();
    renderGrid();
  } catch (error) {
    feedback(collectionDialog, error.message);
  } finally {
    $("#collection-form").inert = false;
  }
}
$("#collection-form").onsubmit = event => {
  event.preventDefault();
  changeCollection(false);
};
$("#delete-collection").onclick = () => changeCollection(true);
const feelings = ["Happy", "Moved", "Inspired", "Excited", "In love", "Sad", "Amazed", "Thoughtful", "Amused", "Disappointed", "Confused"];
const journal = $("#journal-text");
const tags = $("#movie-tags");
$("#manual").onclick = () => {
  const movie = { id: "manual-" + crypto.randomUUID(), title: query(), date: "" };
  if (tab === "collections" && activeCollection) movie.collectionIds = [activeCollection];
  else if (tab === "favorites") movie.favorite = true;
  else if (tab !== "watched" && tab !== "journal") movie.watchLater = true;
  openMovie(movie);
  if (tab === "watched" || tab === "journal") logViewing();
};

function openMovie(movie, entryId) {
  draft = { feeling: "", rating: 0, favorite: false, watched: false, watchLater: false,
    ...structuredClone(withMetadata(movie)) };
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
  $("#membership").open = false;
  renderMembership();
  $("#delete-movie").hidden = !draft.updatedAt;
  $("#save").textContent = draft.updatedAt ? "Save changes" : "Save movie";
  feedback(movieDialog);
  $(".list-buttons").innerHTML = Object.values(lists).slice(0, 3).map(([key, glyph, label]) =>
    `<button type="button" data-list="${key}">${icon(glyph)}${label}</button>`).join("");
  $("#rating").innerHTML = [1,2,3,4,5].map(n =>
    `<button type="button" data-stars="${n}" title="${n}/5 · tap again to clear" aria-label="${n} out of 5">${icon("star")}</button>`).join("");
  $("#feelings").innerHTML = feelings.map(name =>
    `<button type="button" data-feeling="${name}">${name}</button>`).join("");
  selectEntry(entryId ?? draft.viewings[0]?.id);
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

function today() {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function selectEntry(id) {
  editing = draft.viewings.find(v => v.id === id) || draft;
  journal.value = editing.journal || "";
  tags.value = editing.tags || "";
  $("#history-fields").hidden = !draft.viewings.length;
  $("#viewing-fields").hidden = editing === draft;
  $("#log-viewing").textContent = draft.viewings.length ? "Watch again" : "Log a viewing";
  $("#entry-select").replaceChildren(...draft.viewings.map((v, i) =>
    new Option(`Viewing ${draft.viewings.length - i} · ${displayDay(v.watchedOn)}`, v.id)),
    new Option("Movie notes", ""));
  $("#entry-select").value = editing === draft ? "" : id;
  $("#watched-on").max = today();
  $("#watched-on").value = editing.watchedOn || "";
  updateDraft();
}

function logViewing() {
  const entry = { id: Date.now() + "-" + crypto.randomUUID(), watchedOn: today(),
    rating: 0, feeling: "", journal: "", tags: "" };
  if (!draft.viewings.length && !hasJournal(saved.get(draft.id) || {})) {
    for (const key of ["rating", "feeling", "journal", "tags"]) {
      entry[key] = draft[key];
      draft[key] = key === "rating" ? 0 : "";
    }
  }
  draft.viewings.unshift(entry);
  draft.watched = true;
  draft.watchLater = false;
  selectEntry(entry.id);
}
$("#log-viewing").onclick = logViewing;
$("#entry-select").onchange = event => selectEntry(event.target.value);
$("#watched-on").onchange = () => {
  if ($("#watched-on").validity.valid) selectEntry(editing.id);
};
$("#remove-viewing").onclick = async () => {
  if (!await confirmAction("Remove viewing?", "Remove this date and its review when you save the movie?", "Remove")) return;
  draft.viewings = draft.viewings.filter(v => v !== editing);
  draft.watched = !!draft.viewings.length;
  if (draft.updatedAt) draft.kept = true;
  selectEntry(draft.viewings[0]?.id);
};

function updateDraft() {
  editing.journal = journal.value.trim();
  editing.tags = tags.value.trim();
  if (editing !== draft) editing.watchedOn = $("#watched-on").value;
  if (!$("#manual-fields").hidden) {
    draft.title = $("#new-title").value.trim();
    draft.date = $("#new-year").value;
  }
  $$("[data-list]").forEach(btn => btn.setAttribute("aria-pressed", draft[btn.dataset.list]));
  $$("[data-stars]").forEach(btn => {
    btn.classList.toggle("lit", +btn.dataset.stars <= editing.rating);
    btn.setAttribute("aria-pressed", +btn.dataset.stars === editing.rating);
  });
  $$("[data-feeling]").forEach(btn => btn.setAttribute("aria-pressed", editing.feeling === btn.dataset.feeling));
  $("#share").disabled = !draft.title || !hasJournal(editing);
  $("#save").disabled = !draft.title || (!draft.updatedAt && !hasEntry(draft));
}

movieForm.oninput = updateDraft;
movieForm.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { list, feeling, stars } = button.dataset;
  if (list === "watched") {
    if (!draft.watched) logViewing();
    else if (draft.viewings.length === 1 && editing !== draft) $("#remove-viewing").click();
    else {
      selectEntry(draft.viewings[0].id);
      $("#entry-select").focus();
      feedback(movieDialog, "Select the viewing you want to edit or remove.");
    }
    return;
  } else if (list) draft[list] = !draft[list];
  else if (feeling) editing.feeling = editing.feeling === feeling ? "" : feeling;
  else if (stars) editing.rating = editing.rating === Number(stars) ? 0 : Number(stars);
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
    toast(draft.watched || hasJournal(draft) ? "Movie and journal saved" : "Movie saved");
  } catch (error) {
    $("#save").disabled = false;
    feedback(movieDialog, error.message);
  }
};

async function removeMovie() {
  if (!await confirmAction("Remove movie?", `Remove “${draft.title}” from all lists and delete all its viewings and notes?`, "Remove")) return;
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
$("#share").onclick = () => shareReview({ ...draft, ...editing });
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
    loadBackups();
  } catch (error) {
    applyPrefs(previous);
    feedback(settings, error.message);
  }
}

function libraryInfo() {
  $("#library-info").textContent = connected
    ? `${movieCount(saved.size)} · ${localHost ? "SQLite on this computer." : "Stored in this browser. Enable sync or export before clearing site data."}`
    : "Local library disconnected. Your original browser data hasn’t been changed.";
  $("#export").disabled = $("#import").disabled = !connected;
  $("#snapshots").hidden = !connected;
  $("#provider").textContent = !connected ? "" : !localHost ? "Online search: TMDB or Cinemeta." : tmdb ? "Search powered by TMDB." : "Online title search by Cinemeta.";
  $("#legacy").hidden = !legacy.length;
  $("#legacy").textContent = connected ? "Import original browser library" : "Export original browser library";
}

const backups = $("#backups");
const backupKinds = { daily: "Daily", manual: "Manual", safety: "Before restore", upgrade: "Before upgrade" };
const movieCount = count => count + (count === 1 ? " movie" : " movies");
const backupDate = item => new Date(item.createdAt).toLocaleString(undefined,
  { dateStyle: "medium", timeStyle: "medium" });
let backupRequest = 0;

async function loadBackups() {
  if (!connected) return;
  const request = ++backupRequest;
  $("#backup-now").disabled = $("#backup-history").disabled = true;
  $("#backup-list").replaceChildren();
  $("#backup-status").textContent = "Checking backups…";
  $("#backup-warning").textContent = "";
  try {
    const { items, error, revision, count } = await api("backups");
    if (request !== backupRequest) return;
    const latest = items.find(item => item.count !== null);
    $("#backup-status").textContent = latest
      ? `Last backup: ${backupDate(latest)} · ${movieCount(latest.count)}`
      : items.length ? "No valid backups." : "No backups yet. Your first change will create one.";
    $("#backup-warning").textContent = error ||
      (items.some(item => item.count === null) ? "Some copies failed verification and cannot be restored." : "");
    $("#backup-history").disabled = !items.length;
    for (const item of items) {
      const row = document.createElement("li");
      const info = document.createElement("div");
      const date = document.createElement("small");
      const button = document.createElement("button");
      date.textContent = backupDate(item);
      const valid = item.count !== null;
      info.textContent = backupKinds[item.kind] + " · " + (valid ? movieCount(item.count) : "Invalid copy");
      info.append(date);
      button.className = "soft";
      button.textContent = "Restore";
      button.disabled = !valid;
      button.setAttribute("aria-label", "Restore backup from " + date.textContent);
      button.onclick = () => restoreBackup(item, revision, count);
      row.append(info, button);
      $("#backup-list").append(row);
    }
  } catch (error) {
    if (request !== backupRequest) return;
    $("#backup-status").textContent = "Backup status unavailable.";
    $("#backup-warning").textContent = error.status === 404 ? "Restart the local server to enable backups." : error.message;
    if (backups.open) feedback(backups, $("#backup-warning").textContent);
  } finally {
    if (request === backupRequest) $("#backup-now").disabled = false;
  }
}

$("#backup-now").onclick = async () => {
  $("#backup-now").disabled = $("#backup-history").disabled = true;
  $("#backup-status").textContent = "Creating and checking your backup…";
  try {
    await api("backups", "POST", {});
  } catch (error) {
    await loadBackups();
    $("#backup-warning").textContent = error.message;
    return;
  }
  await loadBackups();
  if (!$("#backup-warning").textContent) $("#backup-status").textContent = "Backup verified. " + $("#backup-status").textContent;
};
$("#backup-history").onclick = () => {
  feedback(backups);
  backups.showModal();
  backups.scrollTop = 0;
};

async function restoreBackup(item, revision, count) {
  const message = `Replace your current library (${movieCount(count)}) and settings with the copy from ${backupDate(item)} (${movieCount(item.count)})? Changes since then will only be in the safety copy we make first.`;
  if (!await confirmAction("Restore this backup?", message, "Restore")) return;
  $("#backup-list").inert = true;
  feedback(backups, "Saving a safety copy and restoring…");
  backups.scrollTop = 0;
  try {
    await api("backups/restore", "POST", { id: item.id, revision, confirm: true });
    if (backups.open) backups.close();
    await connect();
    libraryInfo();
    const result = connected ? "Library restored. Your previous library is saved under Before restore."
      : "Restore finished. Reconnect to refresh the library.";
    if (settings.open) {
      feedback(settings, result);
      $("#settings .feedback").scrollIntoView({ block: "nearest" });
    }
    else toast(result);
  } catch (error) {
    if (backups.open) feedback(backups, error.message);
    else toast(error.message);
  } finally {
    $("#backup-list").inert = false;
    await loadBackups();
  }
}

$("#settings-open").onclick = () => {
  feedback(settings);
  libraryInfo();
  settings.showModal();
  settings.scrollTop = 0;
  loadBackups();
};
$$("button[data-theme]").forEach(btn => btn.onclick = () => customize({ theme: btn.dataset.theme }));
$$("button[data-accent]").forEach(btn => btn.onclick = () => customize({ accent: btn.dataset.accent }));
$("#compact").onchange = event => customize({ compact: event.target.checked });
$("#export").onclick = async () => {
  try {
    const data = await api("library");
    downloadBackup(data.movies, data.collections);
    feedback(settings, "Backup ready.");
  } catch (error) {
    feedback(settings, error.message);
  }
};

async function importBackup(data) {
  const { imported, skipped, related } = await api("import", "POST", data);
  await connect();
  libraryInfo();
  loadBackups();
  const text = `Imported ${imported} movies. Kept ${skipped} existing movies.` +
    (related ? ` Added ${related} related records.` : "");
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
  if (!localHost) $("#connection span").textContent = localMessage;
  try {
    const data = await api("library");
    if (data.version !== 2) {
      $("#connection span").textContent = "Restart the local server to enable viewing history and collections.";
      throw new Error("Restart required");
    }
    if (checkForChanges && (writing || $("dialog[open]"))) return;
    if (checkForChanges && connected && data.tmdb === tmdb &&
        JSON.stringify(collections) === JSON.stringify(data.collections) &&
        data.movies.length === saved.size &&
        data.movies.every(movie => saved.get(movie.id)?.updatedAt === movie.updatedAt)) {
      applyPrefs(data.settings);
      return;
    }
    saved.clear();
    collections = data.collections;
    if (!collections.some(c => c.id === activeCollection)) activeCollection = "";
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
{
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
  setupSync(async () => {
    await connect();
    if (settings.open) { libraryInfo(); loadBackups(); }
  }, confirmAction);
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
