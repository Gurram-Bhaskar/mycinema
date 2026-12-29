import { createHash, randomBytes } from "node:crypto";
import { emptyLibrary, validate } from "../sync-core.mjs";

const random = () => randomBytes(32).toString("hex");
const hash = (text) => createHash("sha256").update(text).digest("hex");
const valid = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};

export async function handle(store, body, token) {
  const { action } = body;
  const enrolling = action === "create" || action === "join";
  const key = action === "create" ? random() : body.key;
  if (enrolling && !valid(key)) fail(400, "Check the recovery key.");
  const id = enrolling ? hash("account:" + key) : body.id;
  if (!valid(id)) fail(401, "Invalid session.");
  const current = await store.getWithMetadata(id, { type: "json" });
  let account = current?.data;
  if (action === "create") {
    if (current) fail(409, "Try creating the account again.");
    account = { revision: 0, library: emptyLibrary(), devices: [], deleted: [] };
  }
  if (!account?.devices) fail(401, "Account not found or deleted.");
  const device = valid(token) && account.devices.find((d) => d.hash === hash(token));
  if (!enrolling && !device) fail(401, "Device signed out or revoked.");
  let auth;
  if (enrolling) {
    if (account.devices.length >= 25) fail(400, "Revoke an unused device first.");
    const secret = random(),
      deviceId = random().slice(0, 16);
    account.devices.push({
      id: deviceId,
      hash: hash(secret),
      name: String(body.name || "Browser").slice(0, 60),
    });
    auth = { id, deviceId, token: secret, key: action === "create" ? key : undefined };
  } else if (action === "push") {
    if (!valid(body.operation)) fail(400, "Invalid operation.");
    if (device.operation === body.operation) return { revision: device.revision };
    if (body.revision !== account.revision) fail(409, "Library changed. Retry sync.");
    try {
      validate(body.library);
    } catch {
      fail(400, "Invalid library.");
    }
    const records = (lib) =>
      new Set([
        ...lib.movies.map((m) => "m:" + m.id),
        ...lib.collections.map((c) => "c:" + c.id),
        ...lib.movies.flatMap((m) => m.viewings.map((v) => "v:" + v.id)),
      ]);
    const next = records(body.library);
    account.deleted = [...records(account.library)].filter((k) => !next.has(k));
    account.library = body.library;
    device.operation = body.operation;
    device.revision = ++account.revision;
  } else if (action === "revoke" || action === "logout") {
    account.devices = account.devices.filter(
      (d) => d.id !== (action === "logout" ? device.id : body.deviceId),
    );
  } else if (action === "delete") {
    if (!valid(key) || hash("account:" + key) !== id)
      fail(403, "Enter your recovery key to delete the cloud copy.");
    account = { removed: true };
  } else if (action !== "pull") fail(400, "Unknown action.");
  if (action !== "pull") {
    if (current && !current.etag) fail(503, "Storage unavailable.");
    const write = await store.setJSON(
      id,
      account,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
    );
    if (!write.modified) fail(409, "Another device updated the library. Retry sync.");
  }
  if (action === "pull")
    return {
      revision: account.revision,
      library: account.library,
      deleted: account.deleted,
      devices: account.devices.map(({ id, name }) => ({ id, name })),
    };
  return auth || { revision: account.revision };
}
