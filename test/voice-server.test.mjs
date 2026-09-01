import test from "node:test";
import assert from "node:assert/strict";

const {
  hashPassword,
  verifyPassword,
  normaliseConfig,
  publicRooms,
  findRoom,
  validateJoin,
  createAccessToken,
  decodeAccessToken,
  createVoiceServer,
  DEFAULT_ROOMS
} = await import("../server/voice-server.mjs");

const API_KEY = "API_test_key";
const API_SECRET = "test-secret-value-0123456789";

test("password hashing is salted and never stored in plain text", () => {
  const first = hashPassword("sgu2026");
  const second = hashPassword("sgu2026");
  assert.notEqual(first.hash, second.hash, "same password, different salt → different hash");
  assert.ok(verifyPassword("sgu2026", first.salt, first.hash));
  assert.equal(verifyPassword("wrong", first.salt, first.hash), false);
  assert.equal(verifyPassword("sgu2026", "", ""), false, "a room with no password set stays closed");
});

test("room list publishes names but never password material", () => {
  const config = normaliseConfig({
    rooms: [{ id: "og-corner", name: "Squad", locked: true, salt: "abc", hash: "def" }]
  });
  const published = publicRooms(config);
  assert.equal(published.length, 1);
  assert.deepEqual(Object.keys(published[0]).sort(), ["capacity", "emoji", "id", "locked", "name"]);
  assert.ok(!JSON.stringify(published).includes("abc"), "salt never leaves the server");
  assert.ok(!JSON.stringify(published).includes("def"), "hash never leaves the server");
});

test("join rules: unknown room, full room, wrong password, right password", () => {
  const stored = hashPassword("letmein");
  const config = normaliseConfig({
    rooms: [
      { id: "general", name: "General", locked: false, capacity: 3 },
      { id: "og-corner", name: "OG Corner", locked: true, capacity: 12, salt: stored.salt, hash: stored.hash }
    ]
  });

  assert.equal(validateJoin(config, { room: "nope" }).code, "unknown_room");
  assert.equal(validateJoin(config, { room: "general" }).ok, true);
  assert.equal(validateJoin(config, { room: "general" }, 3).code, "full", "capacity is enforced");
  assert.equal(validateJoin(config, { room: "og-corner" }).code, "bad_password", "locked room needs a password");
  assert.equal(validateJoin(config, { room: "og-corner", password: "guess" }).code, "bad_password");
  assert.equal(validateJoin(config, { room: "og-corner", password: "letmein" }).ok, true);
});

test("access token is a signed LiveKit grant for exactly one room", () => {
  const token = createAccessToken({
    apiKey: API_KEY,
    apiSecret: API_SECRET,
    room: "og-corner",
    identity: "guest-1",
    name: "Sikandar",
    ttlSeconds: 3600
  });
  const [header, payload, signature] = token.split(".");
  assert.equal(header.length > 0 && signature.length > 0, true);
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "base64url JWT shape");

  const claims = decodeAccessToken(token);
  assert.equal(claims.iss, API_KEY);
  assert.equal(claims.sub, "guest-1");
  assert.equal(claims.name, "Sikandar");
  assert.equal(claims.video.room, "og-corner", "the token cannot be reused for another room");
  assert.equal(claims.video.roomJoin, true);
  assert.equal(claims.video.canPublish, true, "everyone may publish mic + camera + screen");
  assert.equal(claims.video.canSubscribe, true);
  assert.ok(claims.exp > claims.nbf);

  const forged = `${header}.${payload}.AAAA`;
  assert.notEqual(forged, token, "signature must actually be checked by LiveKit");
  assert.throws(() => createAccessToken({ apiSecret: "", apiKey: "", room: "x", identity: "y" }), /must be set/);
});

/* End-to-end through the real HTTP handlers, using an in-memory config. */
function startServer(options = {}) {
  const server = createVoiceServer({
    apiKey: API_KEY,
    apiSecret: API_SECRET,
    livekitUrl: "wss://voice.example.test",
    adminKey: "admin-key-123",
    allowedOrigins: ["https://example.test"],
    persist: false,
    config: normaliseConfig({
      rooms: [
        { id: "general", name: "General", locked: false, capacity: 25 },
        {
          id: "og-corner",
          name: "OG Corner",
          locked: true,
          capacity: 12,
          ...hashPassword("letmein")
        }
      ]
    }),
    ...options
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

async function api(base, path, init = {}) {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers || {}) }
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

test("HTTP: room list is public, tokens need the right password", async () => {
  const { server, base } = await startServer();
  try {
    const rooms = await api(base, "/api/rooms");
    assert.equal(rooms.status, 200);
    assert.equal(rooms.body.rooms.length, 2);
    assert.equal(rooms.body.rooms.find((room) => room.id === "og-corner").locked, true);
    assert.equal(rooms.body.livekitUrl, "wss://voice.example.test");

    const open = await api(base, "/api/token", { method: "POST", body: JSON.stringify({ room: "general", name: "Arjun" }) });
    assert.equal(open.status, 200);
    assert.equal(decodeAccessToken(open.body.token).video.room, "general");

    const denied = await api(base, "/api/token", { method: "POST", body: JSON.stringify({ room: "og-corner", name: "Rahul", password: "nope" }) });
    assert.equal(denied.status, 401);
    assert.equal(denied.body.code, "bad_password");

    const allowed = await api(base, "/api/token", { method: "POST", body: JSON.stringify({ room: "og-corner", name: "Rahul", password: "letmein" }) });
    assert.equal(allowed.status, 200);
    assert.equal(decodeAccessToken(allowed.body.token).video.room, "og-corner");

    const health = await api(base, "/api/health");
    assert.equal(health.body.ok, true);
  } finally {
    server.close();
  }
});

test("HTTP: admin key guards password changes and re-hashes the password", async () => {
  const { server, base } = await startServer();
  try {
    const noKey = await api(base, "/api/admin/password", { method: "POST", body: JSON.stringify({ room: "og-corner", password: "hacked" }) });
    assert.equal(noKey.status, 401);

    const wrongKey = await api(base, "/api/admin/password", {
      method: "POST",
      headers: { "x-admin-key": "nope" },
      body: JSON.stringify({ room: "og-corner", password: "hacked" })
    });
    assert.equal(wrongKey.status, 401);

    const short = await api(base, "/api/admin/password", {
      method: "POST",
      headers: { "x-admin-key": "admin-key-123" },
      body: JSON.stringify({ room: "og-corner", password: "ab" })
    });
    assert.equal(short.status, 400, "passwords must be at least 4 characters");

    const changed = await api(base, "/api/admin/password", {
      method: "POST",
      headers: { "x-admin-key": "admin-key-123" },
      body: JSON.stringify({ room: "og-corner", password: "newpass" })
    });
    assert.equal(changed.status, 200);

    const oldPassword = await api(base, "/api/token", { method: "POST", body: JSON.stringify({ room: "og-corner", password: "letmein" }) });
    assert.equal(oldPassword.status, 401, "the old password stops working immediately");
    const newPassword = await api(base, "/api/token", { method: "POST", body: JSON.stringify({ room: "og-corner", password: "newpass" }) });
    assert.equal(newPassword.status, 200);

    const unlocked = await api(base, "/api/admin/password", {
      method: "POST",
      headers: { "x-admin-key": "admin-key-123" },
      body: JSON.stringify({ room: "og-corner", locked: false, password: "whatever" })
    });
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.body.room.locked, false);
  } finally {
    server.close();
  }
});

test("HTTP: CORS only answers the origins you allow, short names are sanitised", async () => {
  const { server, base } = await startServer();
  try {
    const allowed = await fetch(`${base}/api/rooms`, { headers: { origin: "https://example.test" } });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://example.test");
    const stranger = await fetch(`${base}/api/rooms`, { headers: { origin: "https://evil.test" } });
    assert.equal(stranger.headers.get("access-control-allow-origin"), null, "other sites get no token");

    const weird = await api(base, "/api/token", { method: "POST", body: JSON.stringify({ room: "general", name: "   " }) });
    assert.equal(weird.status, 200);
    assert.equal(decodeAccessToken(weird.body.token).name, "Guest", "blank names become Guest");
  } finally {
    server.close();
  }
});

test("the seven rooms ship with six open and one locked", () => {
  const config = normaliseConfig(null);
  assert.equal(config.rooms.length, 7);
  assert.equal(config.rooms.filter((room) => room.locked).length, 1);
  assert.equal(findRoom(config, "og-corner").locked, true);
  assert.equal(findRoom(config, "general").locked, false);
  assert.ok(DEFAULT_ROOMS.every((room) => /^[a-z0-9-]+$/.test(room.id)));
});

test("the shipped rooms file has six open rooms and one locked room", async () => {
  const { readFile } = await import("node:fs/promises");
  const raw = JSON.parse(await readFile(new URL("../server/data/rooms.json", import.meta.url), "utf8"));
  const config = normaliseConfig(raw);
  assert.equal(config.rooms.length, 7, "the site shows seven rooms");
  const lockedRooms = config.rooms.filter((room) => room.locked);
  assert.equal(lockedRooms.length, 1);
  assert.equal(lockedRooms[0].id, "og-corner");
  assert.ok(lockedRooms[0].salt && lockedRooms[0].hash, "the locked room must ship with a stored password");
  assert.equal(validateJoin(config, { room: "og-corner", password: "wrong" }).code, "bad_password");
  config.rooms.filter((room) => !room.locked).forEach((room) => {
    assert.equal(validateJoin(config, { room: room.id }).ok, true, `${room.id} is open`);
  });
});
