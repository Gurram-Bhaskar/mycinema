(function () {
  const DB_NAME = "MidnightCinemaDB";
  const DB_VERSION = 2;
  const STORE_NAME = "movies";

  let databasePromise;

  const openDatabase = () => {
    if (databasePromise) {
      return databasePromise;
    }

    databasePromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB is not supported in this browser."));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (db.objectStoreNames.contains(STORE_NAME)) {
          db.deleteObjectStore(STORE_NAME);
        }

        const store = db.createObjectStore(STORE_NAME, { keyPath: "tmdbId" });
        store.createIndex("listType", "listType", { unique: false });
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Failed to open IndexedDB."));
    });

    return databasePromise;
  };

  const addMovie = async (movie) => {
    const db = await openDatabase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.add(movie);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Failed to add movie."));
    });
  };

  const getAllMovies = async () => {
    const db = await openDatabase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("Failed to read movies."));
    });
  };

  const updateMovie = async (movie) => {
    const db = await openDatabase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(movie);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Failed to update movie."));
    });
  };

  const requestPersistentStorage = async () => {
    if (!navigator.storage || typeof navigator.storage.persist !== "function") {
      return false;
    }

    const granted = await navigator.storage.persist();
    if (granted) {
      console.log("Storage is persistent");
    }

    return granted;
  };

  window.addMovie = addMovie;
  window.getAllMovies = getAllMovies;
  window.updateMovie = updateMovie;
  window.requestPersistentStorage = requestPersistentStorage;
})();
