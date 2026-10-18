// Read explicit YouTube broadcast metadata. Titles containing "live" are not evidence.
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export function embeddedJson(html, variable) {
  const source = String(html || "");
  const marker = new RegExp(`(?:var\\s+)?${variable}\\s*=\\s*|["']${variable}["']\\s*:\\s*`, "g");
  for (const match of source.matchAll(marker)) {
    const start = source.indexOf("{", match.index + match[0].length);
    if (start < 0 || start > match.index + match[0].length + 10) continue;
    let depth = 0,
      quoted = false,
      escaped = false;
    for (let i = start; i < Math.min(source.length, start + 5000000); i++) {
      const c = source[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  return null;
}

function iso(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? new Date(time).toISOString() : "";
}

export function parseBroadcastStatus(html, expectedVideoId, channelId, now = Date.now()) {
  const player = embeddedJson(html, "ytInitialPlayerResponse");
  const video = player?.videoDetails;
  if (!video || video.videoId !== expectedVideoId || video.channelId !== channelId)
    return { broadcastStatus: "unknown" };
  const micro = player?.microformat?.playerMicroformatRenderer || {};
  const broadcast = micro.liveBroadcastDetails || {};
  const ended = iso(broadcast.endTimestamp);
  const started = iso(broadcast.startTimestamp);
  let status = "unknown";
  if (ended && Date.parse(ended) <= now) status = "ended";
  else if (
    video.isUpcoming === true ||
    player.playabilityStatus?.liveStreamability?.liveStreamabilityRenderer?.offlineSlate
      ?.liveStreamOfflineSlateRenderer?.scheduledStartTime
  )
    status = "upcoming";
  else if (!ended && (broadcast.isLiveNow === true || video.isLive === true)) status = "live";
  else if (
    video.isLiveContent === true &&
    broadcast.isLiveNow === false &&
    started &&
    Date.parse(started) <= now &&
    Number(video.lengthSeconds) > 0 &&
    player.playabilityStatus?.status === "OK"
  )
    status = "ended";
  else if (video.isLiveContent === false && !micro.liveBroadcastDetails) status = "none";
  // isLiveContent=true is also true on replays. It must never imply "live now".
  return {
    broadcastStatus: status,
    ...(status !== "unknown" ? { liveCheckedAt: new Date(now).toISOString() } : {}),
    ...(started ? { liveStartedAt: started } : {}),
    ...(ended ? { liveEndedAt: ended } : {}),
    title: String(video.title || ""),
    date: iso(micro.publishDate || micro.uploadDate) || started,
  };
}

// /streams supplements RSS (which can omit a stream after 15 newer uploads).
// Only walk its primary channel contents, not suggested videos from the sidebar.
export function discoverStreamEntries(html, limit = 12) {
  const initial = embeddedJson(html, "ytInitialData");
  const root =
    initial?.contents?.twoColumnBrowseResultsRenderer ||
    initial?.contents?.singleColumnBrowseResultsRenderer;
  const found = new Map();
  function walk(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 35 || found.size >= limit) return;
    const renderer = value.videoRenderer || value.gridVideoRenderer;
    if (renderer && VIDEO_ID.test(renderer.videoId || "")) {
      const title =
        renderer.title?.simpleText || renderer.title?.runs?.map((run) => run.text || "").join("");
      if (title)
        found.set(renderer.videoId, {
          sourceId: renderer.videoId,
          title,
          url: `https://www.youtube.com/watch?v=${renderer.videoId}`,
          thumbnail: `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`,
          date: "",
          broadcastCandidate: true,
        });
    }
    for (const child of Object.values(value)) walk(child, depth + 1);
  }
  walk(root);
  return [...found.values()];
}

export async function checkBroadcasts(
  entries,
  previousItems,
  channelId,
  fetchImpl = fetch,
  now = Date.now()
) {
  const candidates = new Map();
  // Revisit every unresolved broadcast, including records that have left RSS.
  for (const item of previousItems || []) {
    if (
      ["live", "upcoming", "unknown"].includes(item.broadcastStatus) &&
      item.source === "youtube" &&
      VIDEO_ID.test(item.sourceId || "")
    )
      candidates.set(item.sourceId, item);
  }
  for (const entry of entries || [])
    if (VIDEO_ID.test(entry.sourceId || "")) candidates.set(entry.sourceId, entry);
  const statuses = new Map();
  const list = [...candidates.values()].slice(0, 60);
  for (let i = 0; i < list.length; i += 4) {
    await Promise.all(
      list.slice(i, i + 4).map(async (item) => {
        try {
          const response = await fetchImpl(`https://www.youtube.com/watch?v=${item.sourceId}`, {
            signal: AbortSignal.timeout(12000),
            headers: {
              "user-agent": "Mozilla/5.0 (compatible; SGUVideoSync/2.0)",
              accept: "text/html",
            },
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          statuses.set(
            item.sourceId,
            parseBroadcastStatus(await response.text(), item.sourceId, channelId, now)
          );
        } catch (error) {
          console.warn(`Live status unavailable for ${item.sourceId}: ${error.message}`);
          statuses.set(item.sourceId, { broadcastStatus: "unknown" });
        }
      })
    );
  }
  return statuses;
}

export function applyBroadcastStatuses(items, statuses) {
  return items.map((item) => {
    const status = statuses.get(item.sourceId);
    if (!status || status.broadcastStatus === "unknown") return item; // no fake "ended" on failure; no renewed timestamp
    const { title, date, ...broadcast } = status;
    if (
      broadcast.broadcastStatus === "none" &&
      ["live", "upcoming", "ended"].includes(item.broadcastStatus)
    )
      return item;
    const wasStream = ["live", "upcoming", "ended"].includes(broadcast.broadcastStatus);
    return {
      ...item,
      ...broadcast,
      ...(wasStream
        ? { type: "long", url: `https://www.youtube.com/watch?v=${item.sourceId}` }
        : {}),
      ...(!item.date && date ? { date } : {}),
    };
  });
}
