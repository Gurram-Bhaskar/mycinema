// Library writes go only to the local SQLite service.
export async function api(path, method = "GET", body, signal) {
  let response;
  try {
    response = await fetch("/api/" + path, {
      method, signal, cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Can't reach the local library. Start My Cinema and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || "The local library is unavailable.");
    error.status = response.status;
    throw error;
  }
  return data;
}

// Open without requesting a new version. Never upgrade, clear or write to the old store.
export function readLegacy() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return resolve([]);
    const request = indexedDB.open("MidnightCinemaDB");
    request.onupgradeneeded = () => {
      request.transaction.abort();
      resolve([]);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (db.objectStoreNames.contains("movies")) {
        const records = db.transaction("movies").objectStore("movies").getAll();
        records.onsuccess = () => resolve(records.result);
        records.onerror = () => reject(records.error);
      } else {
        resolve([]);
      }
      db.close();
    };
  });
}

export function downloadBackup(movies) {
  const content = JSON.stringify({ exportedAt: new Date().toISOString(), movies }, null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  link.download = `my-cinema-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
