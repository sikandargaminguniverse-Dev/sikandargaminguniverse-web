#!/usr/bin/env node
/* =========================================================================
   SGU Voice — tiny, dependency-free room server.

   What it does (and only this):
     • hands out a LiveKit access token after checking a room password
     • lets the admin change a room password from any device
     • serves the public room list (never the password hashes)

   It never carries audio or video — media goes browser → LiveKit SFU.
   Run it on the same VM as LiveKit (Oracle free tier is plenty).

   Env:
     LIVEKIT_API_KEY, LIVEKIT_API_SECRET   from livekit.yaml
     LIVEKIT_URL                           wss://voice.yourdomain.com
     VOICE_ADMIN_KEY                       required for /api/admin/*
     VOICE_ALLOWED_ORIGINS                 comma list, e.g. https://yoursite.com
     VOICE_PORT                            default 8787
     VOICE_TOKEN_TTL                       seconds, default 3600 (1 hour)
   ========================================================================= */

import { createServer } from "node:http";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = resolve(HERE, "data/rooms.json");

/* The seven rooms: six open, one behind a password the admin can change. */
export const DEFAULT_ROOMS = [
  { id: "general", name: "General", emoji: "🎧", locked: false, capacity: 25 },
  { id: "bgmi", name: "BGMI Squad", emoji: "🎯", locked: false, capacity: 25 },
  { id: "roblox", name: "Roblox", emoji: "🟥", locked: false, capacity: 25 },
  { id: "gta", name: "GTA V", emoji: "🚗", locked: false, capacity: 25 },
  { id: "fps", name: "FPS Night", emoji: "🔫", locked: false, capacity: 25 },
  { id: "chill", name: "Chill & Chat", emoji: "☕", locked: false, capacity: 25 },
  // The one room behind a key. Everything else — and the site itself — is open.
  { id: "og-corner", name: "OG Corner", emoji: "👑", locked: true, capacity: 12 }
];

const ROOM_ID_PATTERN = /^[a-z0-9-]{1,32}$/;

/* ---------------------------------------------------------------- passwords */
export function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(String(password), salt, 32).toString("hex") };
}

export function verifyPassword(password, salt, hash) {
  if (!salt || !hash) return false;
  const candidate = scryptSync(String(password), String(salt), 32);
  const expected = Buffer.from(String(hash), "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

/* -------------------------------------------------------------------- config */
export function normaliseConfig(raw) {
  const rooms = Array.isArray(raw && raw.rooms) && raw.rooms.length ? raw.rooms : DEFAULT_ROOMS;
  return {
    updatedAt: (raw && raw.updatedAt) || "",
    rooms: rooms.map((room) => ({
      id: String(room.id || "").trim(),
      name: String(room.name || room.id || "Room").trim(),
      emoji: String(room.emoji || "🎧"),
      locked: room.locked === true,
      capacity: Math.max(2, Math.min(50, Number(room.capacity) || 25)),
      // secrets stay server-side only
      salt: room.salt || "",
      hash: room.hash || ""
    })).filter((room) => ROOM_ID_PATTERN.test(room.id))
  };
}

export async function loadConfig() {
  try {
    return normaliseConfig(JSON.parse(await readFile(DATA_FILE, "utf8")));
  } catch {
    return normaliseConfig(null);
  }
}

export async function saveConfig(config) {
  await mkdir(dirname(DATA_FILE), { recursive: true });
  await writeFile(DATA_FILE, `${JSON.stringify(config, null, 2)}\n`);
  return config;
}

/* Rooms are safe to publish: ids, names, no salts or hashes. */
export function publicRooms(config) {
  return config.rooms.map((room) => ({
    id: room.id,
    name: room.name,
    emoji: room.emoji,
    locked: room.locked,
    capacity: room.capacity
  }));
}

export function findRoom(config, roomId) {
  return config.rooms.find((room) => room.id === String(roomId || "").trim()) || null;
}

/* Join rules: known room, in capacity, right password for locked rooms. */
export function validateJoin(config, { room, password }, participantCount = 0) {
  const found = findRoom(config, room);
  if (!found) return { ok: false, code: "unknown_room", error: "That room does not exist." };
  if (participantCount >= found.capacity) {
    return { ok: false, code: "full", error: `${found.name} is full (${found.capacity} people). Try another room.` };
  }
  if (found.locked) {
    if (!verifyPassword(password, found.salt, found.hash)) {
      return { ok: false, code: "bad_password", error: "Wrong password for this room." };
    }
  }
  return { ok: true, room: found };
}

/* ------------------------------------------------------------- LiveKit token */
function base64url(input) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function createAccessToken({ apiKey, apiSecret, room, identity, name, ttlSeconds = 3600, now = Date.now() }) {
  if (!apiKey || !apiSecret) throw new Error("LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set");
  const issued = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({
    exp: issued + Number(ttlSeconds),
    iss: apiKey,
    nbf: issued - 10,
    sub: String(identity),
    name: String(name || identity),
    metadata: JSON.stringify({ name: String(name || identity) }),
    video: {
      room: String(room),
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: true
    }
  }));
  const signature = createHmac("sha256", apiSecret).update(`${header}.${payload}`).digest();
  return `${header}.${payload}.${base64url(signature)}`;
}

export function decodeAccessToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------- helpers */
function safeName(value, fallback = "Guest") {
  const name = String(value || "").replace(/\s+/g, " ").trim().slice(0, 32);
  return name || fallback;
}

function randomIdentity() {
  return `guest-${randomBytes(6).toString("hex")}`;
}

function adminAuthorised(request, adminKey) {
  if (!adminKey) return false;
  const header = String(request.headers["x-admin-key"] || "");
  const provided = Buffer.from(header);
  const expected = Buffer.from(adminKey);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function readBody(request) {
  return new Promise((done, fail) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 8192) { request.destroy(); fail(new Error("body too large")); }
    });
    request.on("end", () => {
      try { done(raw ? JSON.parse(raw) : {}); } catch { done({}); }
    });
    request.on("error", fail);
  });
}

/* Cheap in-memory throttle: enough to blunt password guessing. */
const hits = new Map();
function throttled(key, limit, windowMs = 60000) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) { hits.set(key, recent); return true; }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

function clientIp(request) {
  return String(request.headers["x-forwarded-for"] || request.socket.remoteAddress || "unknown");
}

function applyCors(request, response, allowedOrigins) {
  const origin = String(request.headers.origin || "");
  const allowed = allowedOrigins.filter(Boolean);
  response.setHeader("vary", "origin");
  if (!origin) return;
  if (!allowed.length || allowed.includes("*") || allowed.includes(origin)) {
    response.setHeader("access-control-allow-origin", origin);
    response.setHeader("access-control-allow-credentials", "true");
  }
  response.setHeader("access-control-allow-headers", "content-type, x-admin-key");
  response.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
}

function send(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(text)
  });
  response.end(text);
}

/* ---------------------------------------------------------------- the server */
export function createVoiceServer(options = {}) {
  const env = options.env || process.env;
  const apiKey = options.apiKey ?? env.LIVEKIT_API_KEY ?? "";
  const apiSecret = options.apiSecret ?? env.LIVEKIT_API_SECRET ?? "";
  const livekitUrl = options.livekitUrl ?? env.LIVEKIT_URL ?? "";
  const adminKey = options.adminKey ?? env.VOICE_ADMIN_KEY ?? "";
  const allowedOrigins = String(options.allowedOrigins ?? env.VOICE_ALLOWED_ORIGINS ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  const ttlSeconds = Number(options.ttlSeconds ?? env.VOICE_TOKEN_TTL ?? 3600);
  // Tests (and dry runs) pass persist:false so nothing is written to disk.
  const persist = options.persist !== false;
  let config = options.config || null;

  /* Production always re-reads the file before answering or writing, so a
     hand-edited rooms.json (or an admin change from another device) takes
     effect immediately and a stale in-memory copy can never clobber it.
     Test mode (persist:false) keeps its injected config in memory. */
  async function getConfig() {
    if (!config || persist) config = await loadConfig();
    return config;
  }

  return createServer(async (request, response) => {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    applyCors(request, response, allowedOrigins);

    if (request.method === "OPTIONS") return send(response, 204, {});

    try {
      if (url.pathname === "/api/health") {
        const current = await getConfig();
        return send(response, 200, {
          ok: true,
          rooms: current.rooms.length,
          livekit: Boolean(livekitUrl),
          updatedAt: current.updatedAt
        });
      }

      if (url.pathname === "/api/rooms" && request.method === "GET") {
        const current = await getConfig();
        return send(response, 200, { rooms: publicRooms(current), livekitUrl });
      }

      if (url.pathname === "/api/token" && request.method === "POST") {
        if (throttled(`token:${clientIp(request)}`, 40)) {
          return send(response, 429, { error: "Too many join attempts. Wait a minute and try again." });
        }
        const body = await readBody(request);
        const current = await getConfig();
        const roomId = String(body.room || "").trim();
        const count = Number(body.participants) || 0;
        const check = validateJoin(current, { room: roomId, password: body.password }, count);
        if (!check.ok) return send(response, check.code === "bad_password" ? 401 : 400, { error: check.error, code: check.code });

        const identity = randomIdentity();
        const token = createAccessToken({
          apiKey,
          apiSecret,
          room: roomId,
          identity,
          name: safeName(body.name, "Guest"),
          ttlSeconds
        });
        return send(response, 200, {
          token,
          url: livekitUrl,
          room: { id: check.room.id, name: check.room.name, emoji: check.room.emoji },
          identity
        });
      }

      if (url.pathname === "/api/admin/rooms" && request.method === "GET") {
        if (!adminAuthorised(request, adminKey)) return send(response, 401, { error: "Wrong admin key." });
        const current = await getConfig();
        return send(response, 200, { rooms: publicRooms(current), updatedAt: current.updatedAt });
      }

      if (url.pathname === "/api/admin/password" && request.method === "POST") {
        if (throttled(`admin:${clientIp(request)}`, 20)) {
          return send(response, 429, { error: "Too many admin attempts. Wait a minute." });
        }
        if (!adminAuthorised(request, adminKey)) return send(response, 401, { error: "Wrong admin key." });
        const body = await readBody(request);
        const current = await getConfig();
        const room = findRoom(current, body.room);
        if (!room) return send(response, 404, { error: "That room does not exist." });
        const password = String(body.password || "");
        if (password.length < 4) return send(response, 400, { error: "Use at least 4 characters." });

        if (body.locked === false) {
          room.locked = false;
          room.salt = "";
          room.hash = "";
        } else {
          const stored = hashPassword(password);
          room.locked = true;
          room.salt = stored.salt;
          room.hash = stored.hash;
        }
        current.updatedAt = new Date().toISOString();
        if (persist) await saveConfig(current);
        return send(response, 200, { ok: true, room: { id: room.id, name: room.name, locked: room.locked }, updatedAt: current.updatedAt });
      }

      return send(response, 404, { error: "Not found" });
    } catch (error) {
      return send(response, 500, { error: error.message || "Server error" });
    }
  });
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.VOICE_PORT || 8787);
  if (!process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
    console.warn("⚠  LIVEKIT_API_KEY / LIVEKIT_API_SECRET are not set — /api/token will fail until they are.");
  }
  if (!process.env.LIVEKIT_URL) console.warn("⚠  LIVEKIT_URL is not set — clients will not know where to connect.");
  if (!process.env.VOICE_ADMIN_KEY) console.warn("⚠  VOICE_ADMIN_KEY is not set — the admin endpoints are disabled.");
  if (!process.env.VOICE_ALLOWED_ORIGINS) console.warn("⚠  VOICE_ALLOWED_ORIGINS is not set — any website may request tokens. Lock this down in production.");
  createVoiceServer().listen(port, "0.0.0.0", () => {
    console.log(`SGU Voice server listening on http://0.0.0.0:${port}`);
  });
}
