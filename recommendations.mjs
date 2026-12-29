// Pure ranking: no remote calls, time, randomness, tags or review text.
const moodByFeeling = new Map([
  ["Happy", "Feel-good"], ["Amused", "Funny"], ["Moved", "Emotional"],
  ["Sad", "Emotional"], ["Inspired", "Inspiring"], ["In love", "Romantic"],
  ["Excited", "Thrilling"], ["Amazed", "Mind-bending"], ["Thoughtful", "Mind-bending"],
]);

const identity = movie => movie.title.trim().toLowerCase() + "|" + (movie.date || "").slice(0, 4);
export const viewOrder = (a, b) => b.watchedOn.localeCompare(a.watchedOn) || b.id.localeCompare(a.id);

export function recommend(candidates, library, mood, limit = 4) {
  const watched = new Set();
  const signals = [];
  for (const movie of library) {
    if (!movie.watched && !movie.viewings?.length) continue;
    const key = identity(movie);
    const duplicate = watched.has(key);
    watched.add(movie.id);
    watched.add(key);
    if (duplicate || !movie.genres?.length) continue;

    // A newer explicit rating takes precedence, even over an older favorite.
    const history = [...(movie.viewings || [])].sort(viewOrder);
    const review = history.find(v => v.rating) || history.find(v => v.feeling) || movie;
    if (review.rating ? review.rating < 4 : !movie.favorite) continue;
    const feeling = review.feeling || movie.feeling;
    const target = moodByFeeling.get(feeling);
    if (!target || (mood !== "All moods" && target !== mood)) continue;
    signals.push({ title: movie.title, genres: movie.genres, feeling, target });
  }

  const picks = [];
  for (const movie of candidates) {
    const key = identity(movie);
    if (watched.has(movie.id) || watched.has(key)) continue;
    if (mood !== "All moods" && !movie.moods?.includes(mood)) continue;
    watched.add(movie.id);
    watched.add(key);
    let rank = 0, best = 0, reason = "";
    for (const source of signals) {
      if (!movie.moods?.includes(source.target)) continue;
      const overlap = source.genres.filter(g => movie.genres?.includes(g)).length;
      rank += overlap;
      if (overlap > best) {
        best = overlap;
        reason = `You felt ${source.feeling.toLowerCase()} after watching ${source.title}.`;
      }
    }
    const label = mood === "All moods" ? movie.moods?.[0] : mood;
    picks.push({ movie, rank, reason: reason || (label ? label + " · Catalog pick" : "Catalog pick") });
  }
  return picks.sort((a, b) => b.rank - a.rank || (b.movie.score || 0) - (a.movie.score || 0)
    || a.movie.id.localeCompare(b.movie.id)).slice(0, limit);
}
