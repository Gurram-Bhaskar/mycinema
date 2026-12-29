// Exercise the actual Netlify request handler and SDK without a live project.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext } from "@netlify/blobs";
import sync from "./netlify/functions/sync.mjs";
import { emptyLibrary } from "./sync-core.mjs";

test("hosted API: pairing, conditional updates, retry, CORS and account deletion", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cinema-test-"));
  const token = randomUUID();
  const service = new BlobsServer({ directory, token });
  try {
    const { port } = await service.start();
    setEnvironmentContext({ siteID: "test", token, apiURL: "http://127.0.0.1:" + port });
    async function send(body, session, status = 200) {
      const response = await sync(
        new Request("https://example.org/.netlify/functions/sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://127.0.0.1:8000",
            Authorization: "Bearer " + (session?.token || ""),
          },
          body: JSON.stringify({ id: session?.id, ...body }),
        }),
      );
      assert.equal(response.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:8000");
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      assert.equal(response.status, status);
      return response.json();
    }
    const a = await send({ action: "create", name: "Desktop" });
    const b = await send({ action: "join", name: "Phone", key: a.key });
    const data = emptyLibrary();
    data.collections.push({ id: "123", name: "Favorites" });
    const write = { action: "push", revision: 0, operation: "a".repeat(64), library: data };
    assert.equal((await send(write, a)).revision, 1);
    assert.equal((await send(write, a)).revision, 1);
    await send(write, b, 409);
    const read = await send({ action: "pull" }, b);
    assert.deepEqual(read.library, data);
    assert.equal(read.devices.length, 2);
    assert.ok(!JSON.stringify(read).includes(a.token));
    await send({ action: "delete", key: a.key }, a);
    await send({ action: "pull" }, b, 401);
  } finally {
    await service.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
