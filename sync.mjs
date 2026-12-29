import { api, localHost } from "./db.js";
import { sessionStore } from "./browser-library.mjs";
import { emptyLibrary, equal, libraryOnly, reconcile, validate } from "./sync-core.mjs";

const $ = (selector) => document.querySelector(selector);
const newOperation = () => (crypto.randomUUID() + crypto.randomUUID()).replaceAll("-", "");
const describe = (value) =>
  value === undefined
    ? "Deleted"
    : typeof value === "object"
      ? JSON.stringify(value, null, 2)
      : String(value) || "(empty)";

async function request(session, action, fields = {}) {
  const headers = { "Content-Type": "application/json" };
  if (session.token) headers.Authorization = "Bearer " + session.token;
  const response = await fetch(session.origin + "/.netlify/functions/sync", {
    method: "POST",
    headers,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ action, id: session.id, ...fields }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw Object.assign(new Error(result?.error || "Cloud service unavailable."), {
      status: response.status,
    });
  return result;
}

export function setupSync(refresh, confirm) {
  let timer,
    busy = false,
    review = null;
  const panel = $("#cloud");
  const status = (label, message) => {
    $("#sync-badge").textContent = label;
    $("#sync-status").textContent = message;
  };
  const showSession = (active) => {
    $("#sync-setup").hidden = active;
    $("#sync-manage").hidden = !active;
    if (!active) {
      $("#devices").replaceChildren();
      $("#conflicts").replaceChildren();
      $("#recovery-key").value = "";
      $("#key-box").hidden = true;
      $("#consent").checked = false;
      $("#sync-enable").disabled = true;
      review = null;
    }
  };
  async function run(work) {
    if (busy) return;
    busy = true;
    try {
      const perform = async () => work(await sessionStore());
      if (navigator.locks) await navigator.locks.request("cinema-sync", perform);
      else await perform();
    } catch (error) {
      if (error.status === 401) {
        await sessionStore(null);
        showSession(false);
        status("Off", error.message + " Local library kept.");
      } else status("Pending", error.message + " Your local changes are safe.");
    } finally {
      busy = false;
    }
  }
  function schedule(delay = 800) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (busy) schedule();
      else run(synchronize);
    }, delay);
  }
  function devices(list, session) {
    $("#devices").replaceChildren(
      ...list.map((device) => {
        const row = document.createElement("div");
        row.textContent = device.name;
        if (device.id === session.deviceId) row.append(" · This device");
        else {
          const button = document.createElement("button");
          button.textContent = "Revoke";
          button.className = "text-button";
          button.onclick = async () => {
            if (await confirm("Revoke device?", device.name + " will stop syncing.", "Revoke")) {
              run(async (current) => {
                await request(current, "revoke", { deviceId: device.id });
                await synchronize(current);
              });
            }
          };
          row.append(button);
        }
        return row;
      }),
    );
  }
  function displayConflicts(conflicts) {
    $("#conflicts").replaceChildren(
      ...conflicts.map((c) => {
        const box = document.createElement("div");
        box.className = "conflict";
        const label = document.createElement("strong");
        label.textContent = c.label + " · " + c.field;
        box.append(label);
        for (const [name, value] of [
          ["This device", c.local],
          ["Cloud", c.remote],
        ]) {
          const p = document.createElement("p");
          p.textContent = name + ": " + describe(value);
          box.append(p);
        }
        const select = document.createElement("select");
        select.setAttribute("aria-label", "Resolve " + c.field);
        select.add(new Option("Choose a version", ""));
        select.add(new Option("Keep this device", "local"));
        select.add(new Option("Keep cloud", "remote"));
        if (c.field === "journal") select.add(new Option("Keep both reviews", "both"));
        box.append(select);
        return box;
      }),
    );
  }

  async function synchronize(session, resolve = false) {
    if (!session) {
      showSession(false);
      status("Off", "Sync is off. Changes stay on this device.");
      return;
    }
    showSession(true);
    if (!navigator.onLine) {
      status("Pending", "Offline. Changes will sync when you reconnect.");
      return;
    }
    status("Syncing", "Checking for changes…");
    const local = libraryOnly(await api("library"));
    const remote = await request(session, "pull");
    validate(remote.library);
    devices(remote.devices, session);
    const answers = {};
    if (resolve && review && review.revision === remote.revision && equal(local, review.local)) {
      const selects = $("#conflicts").querySelectorAll("select");
      if ([...selects].some((select) => !select.value)) {
        status("Action needed", "Choose a version for every conflict before syncing.");
        return;
      }
      review.conflicts.forEach((c, i) => (answers[c.key] = selects[i].value));
    }
    const { result, conflicts } = reconcile(session.base, local, remote.library, answers);
    if (conflicts.length) {
      review = { local, revision: remote.revision, conflicts };
      displayConflicts(conflicts);
      status("Action needed", "Choose which changes to keep, then sync again.");
      return;
    }
    review = null;
    $("#conflicts").replaceChildren();
    validate(result);
    // The durable working library minus base is the pending change set.
    // Save the operation ID before the network call; replay is idempotent.
    if (!equal(remote.library, result)) {
      if (
        !session.pending ||
        !equal(session.pending.library, result) ||
        session.pending.revision !== remote.revision
      ) {
        session.pending = { revision: remote.revision, library: result, operation: newOperation() };
        await sessionStore(session);
      }
      await request(session, "push", session.pending);
    }
    if (!equal(local, result)) {
      await api("sync-apply", "POST", { base: local, library: result });
      await refresh();
    }
    session.base = result;
    delete session.pending;
    await sessionStore(session);
    status("Synced", "Synced · " + new Date().toLocaleTimeString());
  }
  $("#sync-site-label").hidden = !localHost;
  if (localHost) $("#sync-site").value = "https://benevolent-cascaron-c4e5fb.netlify.app/";
  $("#sync-open").onclick = () => {
    panel.showModal();
    if (!review) run(synchronize);
  };
  $("#consent").onchange = (e) => ($("#sync-enable").disabled = !e.target.checked);
  $("#join-key").oninput = (e) =>
    ($("#sync-enable").textContent = e.target.value.trim() ? "Connect device" : "Create sync account");
  $("#sync-enable").onclick = () =>
    run(async (existing) => {
      if (existing || !$("#consent").checked) return;
      const origin = localHost ? new URL($("#sync-site").value.trim()).origin : location.origin;
      if (localHost && !origin.startsWith("https://"))
        throw new Error("Use your trusted HTTPS site address.");
      const key = $("#join-key").value.trim();
      if (key && !/^[a-f0-9]{64}$/.test(key)) throw new Error("Enter the full 64-character recovery key.");
      const name = $("#device-name").value.trim() || "My browser";
      if (
        !(await confirm(
          "Enable cloud sync?",
          "Merge this device’s entire library and private journal with " +
            origin +
            "? Only use a site you trust.",
          "Enable",
        ))
      )
        return;
      const auth = await request({ origin }, key ? "join" : "create", { key, name });
      const session = {
        origin,
        token: auth.token,
        id: auth.id,
        deviceId: auth.deviceId,
        base: emptyLibrary(),
      };
      await sessionStore(session);
      $("#join-key").value = "";
      $("#sync-enable").textContent = "Create sync account";
      if (auth.key) {
        $("#key-box").hidden = false;
        $("#recovery-key").value = auth.key;
      }
      await synchronize(session);
    });
  $("#key-saved").onclick = () => {
    $("#key-box").hidden = true;
    $("#recovery-key").value = "";
  };
  $("#sync-now").onclick = () => run((s) => synchronize(s, true));
  $("#sign-out").onclick = () =>
    run(async (session) => {
      if (
        !(await confirm(
          "Stop syncing?",
          "Unsynced edits and the library remain on this device. You need your recovery key to reconnect.",
          "Sign out",
        ))
      )
        return;
      let revoked = true;
      try {
        await request(session, "logout");
      } catch {
        revoked = false;
      }
      await sessionStore(null);
      showSession(false);
      status(
        "Off",
        revoked
          ? "Signed out. Local library kept."
          : "Signed out locally. Revoke this device from another device.",
      );
    });
  $("#cloud-delete").onclick = () =>
    run(async (session) => {
      if (
        !(await confirm(
          "Delete cloud library?",
          "All devices will be disconnected. Local copies will remain.",
          "Delete cloud copy",
        ))
      )
        return;
      const key = $("#delete-key").value.trim();
      $("#delete-key").value = "";
      await request(session, "delete", { key });
      await sessionStore(null);
      showSession(false);
      status("Off", "Cloud library deleted. Local library kept.");
    });
  window.addEventListener("cinema-write", () => {
    if (!$("#sync-manage").hidden) status("Pending", "Changes saved on this device.");
    schedule();
  });
  window.addEventListener("online", () => schedule(100));
  window.addEventListener("focus", () => {
    if (!panel.open) schedule();
  });
  setInterval(() => {
    if (!document.hidden && !document.querySelector("dialog[open]") && !review) schedule();
  }, 60000);
  schedule(0);
}
