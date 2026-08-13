#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CHANNEL_HANDLE_URL = process.env.YOUTUBE_CHANNEL_URL || "https://www.youtube.com/@SikandarGamingUniverse";
const VIDEOS_FILE = resolve("content/videos.json");
const USER_AGENT = "Mozilla/5.0 (compatible; SikandarGamingUniverseFeedSync/1.0; +https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web)";
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;

function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .trim();
}

function elementText(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(xml).match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

function attributeValue(xml, tag, attribute) {
  const escapedTag = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedAttribute = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(xml).match(new RegExp(`<${escapedTag}\\b[^>]*\\b${escapedAttribute}=["']([^"']+)["'][^>]*>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

export function extractChannelId(html) {
  const source = String(html || "").replace(/\\u0026/g, "&").replace(/\\\//g, "/");
  const patterns = [
    /["']channelId["']\s*:\s*["'](UC[A-Za-z0-9_-]{22})["']/,
    /["']externalId["']\s*:\s*["'](UC[A-Za-z0-9_-]{22})["']/,
    /(?:youtube\.com)?\/channel\/(UC[A-Za-z0-9_-]{22})(?:[/?"'&<]|$)/
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match && CHANNEL_ID_PATTERN.test(match[1])) return match[1];
  }
  return "";
}

export function parseAtomFeed(xml) {
  const entries = String(xml || "").match(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi) || [];
  return entries.map((entry) => {
    const sourceId = elementText(entry, "yt:videoId");
    return {
      sourceId,
      title: elementText(entry, "title"),
      date: elementText(entry, "published"),
      updated: elementText(entry, "updated"),
      url: attributeValue(entry, "link", "href") || (sourceId ? `https://www.youtube.com/watch?v=${sourceId}` : ""),
      thumbnail: attributeValue(entry, "media:thumbnail", "url") || (sourceId ? `https://i.ytimg.com/vi/${sourceId}/hqdefault.jpg` : "")
    };
  }).filter((entry) => /^[A-Za-z0-9_-]{11}$/.test(entry.sourceId) && entry.title && entry.url);
}

export function videoIdFromUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || "";
    if (["youtube.com", "music.youtube.com"].includes(host)) {
      if (url.pathname === "/watch") return url.searchParams.get("v") || "";
      const parts = url.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live"].includes(parts[0])) return parts[1] || "";
    }
  } catch (error) {
    return "";
  }
  return "";
}

export function mergeVideos(existingData, feedEntries, classifications = new Map(), channelId = "") {
  const existing = Array.isArray(existingData?.items) ? existingData.items : [];
  const existingByVideoId = new Map();
  for (const item of existing) {
    const id = item?.sourceId || videoIdFromUrl(item?.url);
    if (id && !existingByVideoId.has(id)) existingByVideoId.set(id, item);
  }

  const incomingIds = new Set();
  const imported = [];
  for (const entry of feedEntries) {
    const sourceId = String(entry.sourceId);
    if (incomingIds.has(sourceId)) continue;
    incomingIds.add(sourceId);
    const previous = existingByVideoId.get(sourceId);

    // A manually created item for this URL already owns the record. This also
    // prevents the first automation run from duplicating a CMS-added upload.
    if (previous && previous.source !== "youtube") continue;
    if (previous?.manualOverride === true) {
      imported.push({ ...previous, source: "youtube", sourceId });
      continue;
    }

    const detectedType = classifications.get(sourceId) === "short" ? "short" : "long";
    const type = previous?.type === "short" || previous?.type === "long" ? previous.type : detectedType;
    imported.push({
      id: previous?.id || `youtube-${sourceId}`,
      source: "youtube",
      sourceId,
      title: entry.title,
      url: type === "short" ? `https://www.youtube.com/shorts/${sourceId}` : `https://www.youtube.com/watch?v=${sourceId}`,
      type,
      date: entry.date || entry.updated || "",
      order: Number.isFinite(Number(previous?.order)) ? Number(previous.order) : 0,
      thumbnail: previous?.thumbnail || entry.thumbnail || `https://i.ytimg.com/vi/${sourceId}/hqdefault.jpg`,
      hidden: previous?.hidden === true,
      manualOverride: false
    });
  }

  const retained = existing.filter((item) => {
    if (!item) return false;
    const id = item.sourceId || videoIdFromUrl(item.url);
    if (item.source !== "youtube") return true;
    return !incomingIds.has(id);
  });
  const items = retained.concat(imported).filter((item) => item?.title && item?.url);
  items.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime() || Number(b.order || 0) - Number(a.order || 0));
  return {
    channelId: channelId || existingData?.channelId || "",
    lastUpdated: new Date().toISOString(),
    items
  };
}

async function fetchText(url, label, fetchImpl = fetch, options = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        redirect: "follow",
        headers: { "user-agent": USER_AGENT, accept: options.accept || "text/html,application/xhtml+xml" }
      });
      if (!response.ok) throw new Error(`${label} request failed: HTTP ${response.status}`);
      return { text: await response.text(), response };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 1200));
    }
  }
  throw lastError;
}

export async function resolveChannelId(fetchImpl = fetch) {
  const configured = String(process.env.YOUTUBE_CHANNEL_ID || "").trim();
  if (configured) {
    if (!CHANNEL_ID_PATTERN.test(configured)) throw new Error("YOUTUBE_CHANNEL_ID is not a valid YouTube channel ID");
    return configured;
  }
  const { text } = await fetchText(CHANNEL_HANDLE_URL, "YouTube channel page", fetchImpl);
  const channelId = extractChannelId(text);
  if (!channelId) throw new Error(`Could not resolve a channel ID from ${CHANNEL_HANDLE_URL}`);
  return channelId;
}

export async function classifyNewVideos(entries, existingData, fetchImpl = fetch) {
  const known = new Set((existingData?.items || []).map((item) => item?.sourceId || videoIdFromUrl(item?.url)).filter(Boolean));
  const fresh = entries.filter((entry) => !known.has(entry.sourceId)).slice(0, 15);
  const classifications = new Map();
  const batchSize = 4;

  for (let index = 0; index < fresh.length; index += batchSize) {
    const batch = fresh.slice(index, index + batchSize);
    const results = await Promise.all(batch.map(async (entry) => {
      try {
        const { response } = await fetchText(`https://www.youtube.com/shorts/${entry.sourceId}`, `YouTube video ${entry.sourceId}`, fetchImpl);
        const pathname = new URL(response.url).pathname;
        return [entry.sourceId, pathname.startsWith(`/shorts/${entry.sourceId}`) ? "short" : "long"];
      } catch (error) {
        console.warn(`Could not classify ${entry.sourceId}; defaulting to Long Form.`);
        return [entry.sourceId, "long"];
      }
    }));
    results.forEach(([id, type]) => classifications.set(id, type));
  }
  return classifications;
}

export async function main() {
  const existingData = JSON.parse(await readFile(VIDEOS_FILE, "utf8"));
  const channelId = await resolveChannelId();
  const feedUrl = process.env.YOUTUBE_FEED_URL || `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const { text: xml } = await fetchText(feedUrl, "YouTube Atom feed", fetch, { accept: "application/atom+xml,application/xml,text/xml" });
  const entries = parseAtomFeed(xml);
  if (!entries.length) throw new Error("YouTube Atom feed did not contain any valid video entries");
  const classifications = await classifyNewVideos(entries, existingData);
  const merged = mergeVideos(existingData, entries, classifications, channelId);
  await writeFile(VIDEOS_FILE, `${JSON.stringify(merged, null, 2)}\n`);
  console.log(`YouTube sync complete: ${entries.length} feed entries, ${merged.items.length} managed videos.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
