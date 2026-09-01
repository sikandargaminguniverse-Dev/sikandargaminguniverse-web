/* =========================================================================
   SGU Voice — Discord-style rooms on your own server.

   • 6 open rooms + 1 password room, passwords live on the server
   • everyone can run mic + camera + screen share at the same time
   • built to be light: adaptive bitrate, low-data mode, audio-only mode,
     push-to-talk, and a tile cap so old phones do not choke

   LiveKit is loaded from a CDN only when you actually join a room, so the
   page stays a few kilobytes until then.
   ========================================================================= */

const CONFIG_URL = "content/voice.json";
const LIVEKIT_SOURCES = [
  "https://cdn.jsdelivr.net/npm/livekit-client@2/+esm",
  "https://esm.sh/livekit-client@2"
];
const SETTINGS_KEY = "sgu-voice-settings-v1";
const NAME_KEY = "sgu-voice-name";

const DEFAULTS = {
  name: "",
  joinWithMic: true,
  joinWithCamera: false,
  pushToTalk: false,
  noiseSuppression: true,
  echoCancellation: true,
  lowData: false,
  audioOnly: false,
  screenFps: 30,
  screenResolution: "1280x720",
  maxTiles: 9,
  devices: { mic: "", camera: "", speaker: "" }
};

const state = {
  config: { serverUrl: "", rooms: [] },
  rooms: [],
  livekit: null,
  room: null,
  joined: null,
  shares: new Map(),
  activeShare: null,
  tiles: new Map(),
  members: new Map(),
  chat: [],
  demo: false,
  localDemo: { camera: null, screen: null, mic: null },
  speaking: new Set(),
  settings: loadSettings()
};

const el = (id) => document.getElementById(id);

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch { /* private mode */ }
}

function status(text, tone = "") {
  const node = el("voiceStatus");
  if (!node) return;
  node.textContent = text || "";
  node.className = `voice-status ${tone}`;
}

/* --------------------------------------------------------------- LiveKit CDN */
async function loadLiveKit() {
  if (state.livekit) return state.livekit;
  let lastError;
  for (const source of LIVEKIT_SOURCES) {
    try {
      state.livekit = await import(/* @vite-ignore */ source);
      return state.livekit;
    } catch (error) {
      lastError = error;
      console.warn(`LiveKit CDN failed (${source})`, error);
    }
  }
  throw new Error(`Could not load the calling library. Check your connection and reload. (${lastError?.message || "offline"})`);
}

/* ------------------------------------------------------------------ startup */
async function init() {
  try {
    const response = await fetch(CONFIG_URL, { cache: "no-cache" });
    state.config = await response.json();
  } catch {
    state.config = { serverUrl: "", rooms: [] };
  }
  state.rooms = state.config.rooms || [];

  const savedName = localStorage.getItem(NAME_KEY);
  if (savedName) el("voiceName").value = savedName;

  wireUi();
  renderRooms();
  renderKeyBoxes();
  renderSettingsPanel();
  await refreshRoomsFromServer();
  paintEmpty("Pick a room on the left — mic, camera and screen share all work at once.");
}

async function refreshRoomsFromServer() {
  const node = el("voiceServerState");
  if (!state.config.serverUrl) {
    state.demo = true;
    if (node) node.textContent = "Preview mode — no server configured yet";
    status("Preview mode: your own camera and screen share work, calls need a server.", "warn");
    return;
  }
  try {
    const response = await fetch(`${state.config.serverUrl.replace(/\/$/, "")}/api/rooms`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (Array.isArray(data.rooms) && data.rooms.length) {
      state.rooms = data.rooms;
      state.config.livekitUrl = data.livekitUrl || state.config.livekitUrl;
      renderRooms();
      renderKeyBoxes();
    }
    if (node) node.textContent = "Server online";
    status("Ready — pick a room.");
  } catch (error) {
    if (node) node.textContent = "Server unreachable";
    status(`Server unreachable (${error.message}). Rooms below are placeholders.`, "warn");
  }
}

function wireUi() {
  el("voiceName").addEventListener("change", (event) => {
    localStorage.setItem(NAME_KEY, event.target.value.trim().slice(0, 24));
  });

  el("voiceRooms").addEventListener("click", (event) => {
    const button = event.target.closest("[data-room]");
    if (button) joinRoom(button.getAttribute("data-room"));
  });

  el("voiceLeave").addEventListener("click", leaveRoom);
  el("voiceMic").addEventListener("click", toggleMic);
  el("voiceCam").addEventListener("click", toggleCamera);
  el("voiceScreen").addEventListener("click", toggleScreen);
  el("voiceLowData").addEventListener("click", () => {
    state.settings.lowData = !state.settings.lowData;
    saveSettings();
    applyQualityMode();
    syncControls();
  });
  el("voiceAudioOnly").addEventListener("click", () => {
    state.settings.audioOnly = !state.settings.audioOnly;
    saveSettings();
    applyQualityMode();
    syncControls();
  });

  el("voiceSidebarToggle").addEventListener("click", () => {
    document.querySelector(".voice-shell").classList.toggle("sidebar-open");
  });
  el("voiceSidebarClose").addEventListener("click", () => {
    document.querySelector(".voice-shell").classList.remove("sidebar-open");
  });

  document.querySelectorAll(".voice-right-tabs button").forEach((button) => {
    button.addEventListener("click", () => showPanel(button.getAttribute("data-panel")));
  });

  el("voiceChatForm").addEventListener("submit", (event) => {
    event.preventDefault();
    sendChat(el("voiceChatInput").value);
    el("voiceChatInput").value = "";
  });

  ["voiceKeyTop", "voiceKeySide"].forEach((formId) => {
    const form = el(formId);
    if (!form) return;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = form.querySelector("input");
      const key = (input?.value || "").trim();
      if (!key) return status("Type the room key first.", "warn");
      const locked = state.rooms.find((room) => room.locked);
      if (!locked) return status("No locked room on this server.", "warn");
      state.unlockSource = "keybox";
      joinRoom(locked.id, key);
    });
  });

  el("voicePasswordForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const roomId = el("voicePasswordRoom").value;
    closePasswordModal();
    joinRoom(roomId, el("voicePasswordInput").value);
  });
  el("voicePasswordCancel").addEventListener("click", closePasswordModal);

  // Hold V for push-to-talk (works even while typing in chat? no — only outside inputs)
  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "v" || event.repeat) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (!state.settings.pushToTalk || !state.room) return;
    setMicEnabled(true);
  });
  document.addEventListener("keyup", (event) => {
    if (event.key.toLowerCase() !== "v") return;
    if (!state.settings.pushToTalk || !state.room) return;
    setMicEnabled(false);
  });

  window.addEventListener("beforeunload", () => { if (state.room) state.room.disconnect(); });
}

function showPanel(name) {
  document.querySelectorAll(".voice-right-tabs button").forEach((button) => {
    button.classList.toggle("active", button.getAttribute("data-panel") === name);
  });
  el("voicePanelPeople").hidden = name !== "people";
  el("voicePanelChat").hidden = name !== "chat";
  el("voicePanelSettings").hidden = name !== "settings";
}

/* ------------------------------------------------------------------- rooms UI */
/* The locked room gets its own key box in the sidebar and in the top bar.
   Everything else on the site stays open. */
function renderKeyBoxes() {
  const locked = state.rooms.filter((room) => room.locked);
  const box = locked[0];
  ["voiceKeyTop", "voiceKeySide"].forEach((id) => { if (el(id)) el(id).hidden = !box; });
  if (!box) return;
  document.querySelectorAll(".voice-keybox-label").forEach((node) => {
    node.textContent = `${box.emoji || "👑"} ${box.name} key`;
  });
  ["voiceKeyTopInput", "voiceKeySideInput"].forEach((id) => {
    const input = el(id);
    if (input) input.placeholder = `${box.name} key`;
  });
  const note = el("voiceKeySideNote");
  if (note) {
    note.textContent = `Only ${box.name} is locked — the site and the other ${Math.max(0, state.rooms.length - 1)} rooms need no key.`;
  }
}

function renderRooms() {
  const list = el("voiceRooms");
  list.textContent = "";
  state.rooms.forEach((room) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "voice-room";
    button.setAttribute("data-room", room.id);
    if (state.joined && state.joined.id === room.id) button.classList.add("active");

    const emoji = document.createElement("span");
    emoji.className = "voice-room-emoji";
    emoji.textContent = room.emoji || "🎧";
    const name = document.createElement("span");
    name.className = "voice-room-name";
    name.textContent = room.name || room.id;
    button.appendChild(emoji);
    button.appendChild(name);

    if (room.locked) {
      const lock = document.createElement("span");
      lock.className = "voice-room-lock";
      lock.textContent = "🔒";
      lock.title = "Password protected";
      button.appendChild(lock);
    }
    list.appendChild(button);
  });
}

function flagKeyBoxes(message) {
  ["voiceKeyTop", "voiceKeySide"].forEach((id) => { if (el(id)) el(id).classList.add("bad"); });
  const note = el("voiceKeySideNote");
  if (note) note.textContent = message || "Wrong key.";
  setTimeout(() => {
    ["voiceKeyTop", "voiceKeySide"].forEach((id) => { if (el(id)) el(id).classList.remove("bad"); });
    renderKeyBoxes();
  }, 2600);
}

function clearKeyBoxes() {
  ["voiceKeyTop", "voiceKeySide"].forEach((id) => {
    const node = el(id);
    if (!node) return;
    node.classList.remove("bad");
    const input = node.querySelector("input");
    if (input) input.value = "";
  });
}

function paintEmpty(text) {
  const node = el("voiceEmpty");
  if (!node) return;
  node.hidden = false;
  node.textContent = text;
}

function hideEmpty() {
  const node = el("voiceEmpty");
  if (node) node.hidden = true;
}

/* ---------------------------------------------------------------- joining */
async function joinRoom(roomId, password) {
  const room = state.rooms.find((item) => item.id === roomId);
  if (!room) return;
  if (state.joined?.id === roomId) return;

  const name = el("voiceName").value.trim() || `Guest ${Math.floor(Math.random() * 900 + 100)}`;
  el("voiceName").value = name;
  localStorage.setItem(NAME_KEY, name);

  if (room.locked && !password) return openPasswordModal(room);

  try {
    if (state.room) await leaveRoom();
    hideEmpty();
    setRoomTitle(room);

    if (state.demo) return startDemo(room, name);

    status(`Connecting to ${room.name}…`);
    const response = await fetch(`${state.config.serverUrl.replace(/\/$/, "")}/api/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: roomId, name, password: password || "" })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Server said ${response.status}`);

    const LiveKit = await loadLiveKit();
    state.joined = { id: roomId, name: room.name, emoji: room.emoji, identity: data.identity, displayName: name };

    const livekitRoom = new LiveKit.Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: state.settings.lowData ? LiveKit.VideoPresets.qvga.resolution : LiveKit.VideoPresets.h360.resolution },
      audioCaptureDefaults: {
        echoCancellation: state.settings.echoCancellation,
        noiseSuppression: state.settings.noiseSuppression,
        autoGainControl: true
      },
      publishDefaults: { simulcast: true, videoSimulcastLayers: [LiveKit.VideoPresets.h180, LiveKit.VideoPresets.h360] }
    });
    state.room = livekitRoom;
    wireRoomEvents(livekitRoom, LiveKit);
    await livekitRoom.connect(data.url || state.config.livekitUrl, data.token);

    el("voiceLeave").hidden = false;
    status(`Live in ${room.name}`, "ok");
    clearKeyBoxes();
    renderRooms();
    addChatMessage({ name: "system", text: `You joined ${room.name}. Hold V to talk if push-to-talk is on.`, at: Date.now() });

    if (state.settings.joinWithMic) await setMicEnabled(true);
    if (state.settings.joinWithCamera) await setCameraEnabled(true);
    applyQualityMode();
    renderMembers();
  } catch (error) {
    console.warn(error);
    const fromKeyBox = state.unlockSource === "keybox";
    state.unlockSource = null;
    status(error.message || "Could not join.", "bad");
    if (state.joined?.id === roomId) state.joined = null;
    paintEmpty(error.message || "Could not join that room.");
    if (/password/i.test(error.message || "")) {
      if (fromKeyBox) {
        flagKeyBoxes(error.message);
        return;
      }
      openPasswordModal(room, error.message);
    }
  }
}

async function leaveRoom() {
  const room = state.room;
  state.room = null;
  if (room) { try { room.disconnect(); } catch { /* already gone */ } }
  stopDemo();
  state.joined = null;
  state.shares.clear();
  state.activeShare = null;
  state.tiles.clear();
  state.members.clear();
  el("voiceGrid").textContent = "";
  el("voiceScreens").hidden = true;
  el("voiceScreenTabs").textContent = "";
  el("voiceScreenFrame").textContent = "";
  el("voiceMembers").textContent = "";
  el("voiceLeave").hidden = true;
  setRoomTitle(null);
  renderRooms();
  syncControls();
  status("Left the room.");
  paintEmpty("Pick a room on the left — mic, camera and screen share all work at once.");
}

function setRoomTitle(room) {
  el("voiceRoomTitle").textContent = room ? `${room.emoji || "🎧"} ${room.name}` : "Pick a room";
}

/* ------------------------------------------------------------ room events */
function wireRoomEvents(room, LiveKit) {
  const events = LiveKit.RoomEvent;

  room.on(events.TrackSubscribed, (track, publication, participant) => attachTrack(track, publication, participant));
  room.on(events.TrackUnsubscribed, (track, publication, participant) => detachTrack(track, publication, participant));
  room.on(events.TrackMuted, () => { renderMembers(); syncTiles(); });
  room.on(events.TrackUnmuted, () => { renderMembers(); syncTiles(); });
  room.on(events.ParticipantConnected, () => renderMembers());
  room.on(events.ParticipantDisconnected, (participant) => {
    state.shares.delete(participant.sid);
    state.members.delete(participant.sid);
    renderMembers();
    renderShares();
    syncTiles();
  });
  room.on(events.ActiveSpeakersChanged, (speakers) => {
    state.speaking = new Set(speakers.map((participant) => participant.sid));
    syncTiles();
    renderMembers();
  });
  room.on(events.LocalTrackPublished, () => { renderMembers(); syncControls(); });
  room.on(events.LocalTrackUnpublished, () => { renderMembers(); syncControls(); });
  room.on(events.ConnectionQualityChanged, () => renderMembers());
  room.on(events.DataReceived, (payload, participant) => {
    try {
      const message = JSON.parse(new TextDecoder().decode(payload));
      if (message.type === "chat") {
        addChatMessage({ name: message.name || participant?.name || "Guest", text: message.text, at: message.at || Date.now() });
      }
    } catch { /* not our message */ }
  });
  room.on(events.Disconnected, () => {
    if (state.room === room) leaveRoom();
  });
  room.on(events.Reconnecting, () => status("Connection dropped — reconnecting…", "warn"));
  room.on(events.Reconnected, () => status("Back online.", "ok"));
}

/* ------------------------------------------------------------------ tiles */
function tileFor(participant) {
  const key = participant?.sid || "local";
  let tile = state.tiles.get(key);
  if (tile) return tile;

  tile = document.createElement("div");
  tile.className = "voice-tile";
  tile.dataset.sid = key;

  const video = document.createElement("video");
  video.className = "voice-tile-video";
  video.autoplay = true;
  video.playsInline = true;
  if (participant?.isLocal) { video.muted = true; video.classList.add("mirrored"); }
  tile.appendChild(video);

  const label = document.createElement("div");
  label.className = "voice-tile-label";
  const name = document.createElement("span");
  name.className = "voice-tile-name";
  const icons = document.createElement("span");
  icons.className = "voice-tile-icons";
  label.appendChild(icons);
  label.appendChild(name);
  tile.appendChild(label);

  const avatar = document.createElement("div");
  avatar.className = "voice-tile-avatar";
  tile.appendChild(avatar);

  state.tiles.set(key, { root: tile, video, name, icons, avatar, participant });
  el("voiceGrid").appendChild(tile);
  return tile;
}

function participantMeta(participant) {
  let name = participant?.name || "Guest";
  try {
    const meta = JSON.parse(participant?.metadata || "{}");
    if (meta.name) name = meta.name;
  } catch { /* plain name */ }
  return name;
}

function syncTiles() {
  if (!state.room) return;
  const participants = [state.room.localParticipant, ...Array.from(state.room.remoteParticipants.values())];
  const visible = participants.slice(0, Math.max(1, Number(state.settings.maxTiles) || 9));

  participants.forEach((participant) => {
    const tile = tileFor(participant);
    const shouldShow = visible.includes(participant);
    tile.root.hidden = !shouldShow;
    tile.name.textContent = `${participantMeta(participant)}${participant.isLocal ? " (you)" : ""}`;
    tile.avatar.textContent = (participantMeta(participant) || "?").trim().charAt(0).toUpperCase();

    const micOn = participant.isLocal
      ? Boolean(participant.getTrackPublication(window.__LKTrackSource?.Microphone || "microphone")?.track && !participant.getTrackPublication("microphone")?.isMuted)
      : Boolean(participant.getTrackPublication("microphone")?.track && !participant.getTrackPublication("microphone")?.isMuted);
    const camOn = Boolean(participant.getTrackPublication("camera")?.track && !participant.getTrackPublication("camera")?.isMuted);
    tile.avatar.hidden = Boolean(camOn);
    tile.icons.textContent = `${micOn ? "🎙" : "🔇"}${participant.getTrackPublication("screen_share")?.track ? " 🖥" : ""}`;
    tile.root.classList.toggle("speaking", state.speaking.has(participant.sid));
    tile.root.classList.toggle("cam-on", Boolean(camOn));
  });

  const overflow = participants.length - visible.length;
  let more = el("voiceGridMore");
  if (overflow > 0) {
    if (!more) {
      more = document.createElement("div");
      more.id = "voiceGridMore";
      more.className = "voice-tile voice-tile-more";
      el("voiceGrid").appendChild(more);
    }
    more.hidden = false;
    more.textContent = `+${overflow} more`;
  } else if (more) {
    more.hidden = true;
  }
  el("voicePeopleCount").textContent = String(participants.length);
}

function attachTrack(track, publication, participant) {
  if (publication.source === "screen_share" || publication.source === "screen_share_audio") {
    state.shares.set(`${participant.sid}:${publication.source}`, { track, publication, participant });
    if (!state.activeShare) state.activeShare = `${participant.sid}:${publication.source}`;
    renderShares();
    renderMembers();
    return;
  }
  const tile = tileFor(participant);
  if (track.kind === "video") {
    track.attach(tile.video);
    tile.avatar.hidden = true;
  } else if (!participant.isLocal) {
    track.attach(tile.video); // audio element is created internally by LiveKit
  }
  syncTiles();
}

function detachTrack(track, publication, participant) {
  if (publication.source === "screen_share") {
    state.shares.delete(`${participant.sid}:${publication.source}`);
    if (state.activeShare === `${participant.sid}:${publication.source}`) state.activeShare = null;
    renderShares();
    renderMembers();
    return;
  }
  try { track.detach(); } catch { /* already detached */ }
  syncTiles();
}

/* Several people can share at once — tabs across the top of the stage. */
function renderShares() {
  const tabs = el("voiceScreenTabs");
  const frame = el("voiceScreenFrame");
  const wrapper = el("voiceScreens");
  tabs.textContent = "";
  frame.textContent = "";

  const shares = Array.from(state.shares.entries()).filter(([, share]) => share.publication.source === "screen_share");
  wrapper.hidden = shares.length === 0;
  if (!shares.length) { state.activeShare = null; return; }

  if (!shares.some(([key]) => key === state.activeShare)) state.activeShare = shares[0][0];

  shares.forEach(([key, share]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "voice-screen-tab";
    if (key === state.activeShare) button.classList.add("active");
    button.textContent = `🖥 ${participantMeta(share.participant)}`;
    button.addEventListener("click", () => { state.activeShare = key; renderShares(); });
    tabs.appendChild(button);
  });

  const active = shares.find(([key]) => key === state.activeShare);
  if (!active) return;
  const video = document.createElement("video");
  video.autoplay = true;
  video.playsInline = true;
  video.className = "voice-screen-video";
  active[1].track.attach(video);
  frame.appendChild(video);
}

/* ---------------------------------------------------------------- members */
function renderMembers() {
  const list = el("voiceMembers");
  if (!list) return;
  list.textContent = "";
  if (!state.room) return;

  const participants = [state.room.localParticipant, ...Array.from(state.room.remoteParticipants.values())];
  participants.forEach((participant) => {
    const item = document.createElement("li");
    item.className = "voice-member";
    if (state.speaking.has(participant.sid)) item.classList.add("speaking");

    const name = document.createElement("span");
    name.className = "voice-member-name";
    name.textContent = `${participantMeta(participant)}${participant.isLocal ? " (you)" : ""}`;

    const stateIcons = document.createElement("span");
    stateIcons.className = "voice-member-state";
    const mic = participant.getTrackPublication("microphone");
    const cam = participant.getTrackPublication("camera");
    const screen = participant.getTrackPublication("screen_share");
    stateIcons.textContent = `${mic && !mic.isMuted ? "🎙" : "🔇"}${cam && !cam.isMuted ? "📹" : ""}${screen ? "🖥" : ""}`;

    item.appendChild(name);
    item.appendChild(stateIcons);
    list.appendChild(item);
  });
  el("voicePeopleCount").textContent = String(participants.length);
}

/* ------------------------------------------------------------------- chat */
function addChatMessage({ name, text }) {
  if (!text) return;
  const log = el("voiceChatLog");
  const line = document.createElement("div");
  line.className = "voice-chat-line";
  if (name === "system") line.classList.add("system");
  const who = document.createElement("span");
  who.className = "voice-chat-name";
  who.textContent = name === "system" ? "" : `${name}:`;
  const body = document.createElement("span");
  body.className = "voice-chat-text";
  body.textContent = text;
  line.appendChild(who);
  line.appendChild(body);
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}

function sendChat(text) {
  const value = String(text || "").trim().slice(0, 500);
  if (!value) return;
  const name = el("voiceName").value.trim() || "Guest";
  addChatMessage({ name, text: value });
  if (!state.room) {
    addChatMessage({ name: "system", text: "Chat needs a live room — join one first." });
    return;
  }
  try {
    state.room.localParticipant.publishData(
      new TextEncoder().encode(JSON.stringify({ type: "chat", name, text: value, at: Date.now() })),
      { reliable: true }
    );
  } catch (error) {
    addChatMessage({ name: "system", text: `Could not send: ${error.message}` });
  }
}

/* ---------------------------------------------------------------- controls */
async function setMicEnabled(enabled) {
  if (!state.room) return;
  try {
    await state.room.localParticipant.setMicrophoneEnabled(enabled, {
      echoCancellation: state.settings.echoCancellation,
      noiseSuppression: state.settings.noiseSuppression,
      autoGainControl: true,
      deviceId: state.settings.devices.mic || undefined
    });
  } catch (error) {
    status(`Microphone problem: ${error.message}`, "bad");
  }
  syncControls();
  renderMembers();
}

async function setCameraEnabled(enabled) {
  if (!state.room) return;
  try {
    await state.room.localParticipant.setCameraEnabled(enabled, {
      resolution: state.settings.lowData ? { width: 320, height: 180, frameRate: 15 } : { width: 640, height: 360, frameRate: 24 },
      deviceId: state.settings.devices.camera || undefined
    });
  } catch (error) {
    status(`Camera problem: ${error.message}`, "bad");
  }
  syncControls();
  renderMembers();
}

function micIsOn() {
  const mic = state.room?.localParticipant.getTrackPublication("microphone");
  return Boolean(mic && !mic.isMuted && mic.track);
}

function cameraIsOn() {
  const cam = state.room?.localParticipant.getTrackPublication("camera");
  return Boolean(cam && !cam.isMuted && cam.track);
}

function screenIsOn() {
  return Boolean(state.room?.localParticipant.getTrackPublication("screen_share"));
}

function toggleMic() {
  if (!state.room) return status("Join a room first.", "warn");
  setMicEnabled(!micIsOn());
}

function toggleCamera() {
  if (!state.room) return status("Join a room first.", "warn");
  setCameraEnabled(!cameraIsOn());
}

async function toggleScreen() {
  if (!state.room) return status("Join a room first.", "warn");
  try {
    const [width, height] = String(state.settings.screenResolution || "1280x720").split("x").map(Number);
    await state.room.localParticipant.setScreenShareEnabled(!screenIsOn(), {
      resolution: { width: width || 1280, height: height || 720, frameRate: Number(state.settings.screenFps) || 30 },
      audio: true,
      contentHint: "detail"
    });
    renderMembers();
  } catch (error) {
    status(`Screen share failed: ${error.message}`, "bad");
  }
  syncControls();
}

/* Low-data / audio-only: drop what the network cannot carry. */
function applyQualityMode() {
  if (!state.room) return;
  const LiveKit = state.livekit;
  state.room.remoteParticipants.forEach((participant) => {
    participant.trackPublications.forEach((publication) => {
      if (publication.kind !== "video") return;
      try {
        if (state.settings.audioOnly) {
          publication.setSubscribed(false);
        } else {
          publication.setSubscribed(true);
          if (state.settings.lowData && LiveKit?.VideoQuality) publication.setVideoQuality(LiveKit.VideoQuality.LOW);
        }
      } catch { /* older client */ }
    });
  });
  if (state.settings.audioOnly && cameraIsOn()) setCameraEnabled(false);
  syncControls();
}

function syncControls() {
  const mic = state.room ? micIsOn() : Boolean(state.localDemo.mic);
  const cam = state.room ? cameraIsOn() : Boolean(state.localDemo.camera);
  const screen = state.room ? screenIsOn() : Boolean(state.localDemo.screen);

  el("voiceMic").classList.toggle("off", !mic);
  el("voiceMic").textContent = mic ? "🎙 Mic" : "🔇 Mic";
  el("voiceCam").classList.toggle("off", !cam);
  el("voiceCam").textContent = cam ? "📹 Camera" : "📷 Camera";
  el("voiceScreen").classList.toggle("off", !screen);
  el("voiceScreen").textContent = screen ? "🖥 Stop share" : "🖥 Share screen";
  el("voiceLowData").classList.toggle("on", state.settings.lowData);
  el("voiceAudioOnly").classList.toggle("on", state.settings.audioOnly);
  el("voicePttHint").hidden = !state.settings.pushToTalk || !state.room;

  // settings panel reflects state
  ["lowData", "audioOnly", "pushToTalk", "noiseSuppression", "echoCancellation", "joinWithMic", "joinWithCamera"].forEach((key) => {
    const input = document.querySelector(`[data-setting="${key}"]`);
    if (input) input.checked = Boolean(state.settings[key]);
  });
}

/* --------------------------------------------------------- settings panel */
function renderSettingsPanel() {
  document.querySelectorAll("[data-setting]").forEach((input) => {
    const key = input.getAttribute("data-setting");
    if (input.type === "checkbox") input.checked = Boolean(state.settings[key]);
    else input.value = state.settings[key];

    input.addEventListener("change", () => {
      state.settings[key] = input.type === "checkbox" ? input.checked : input.value;
      saveSettings();
      if (key === "pushToTalk" && input.checked && state.room) setMicEnabled(false);
      if (key === "lowData" || key === "audioOnly") applyQualityMode();
      if (String(key).startsWith("device")) refreshDevices();
      syncControls();
    });
  });

  document.querySelectorAll("[data-device]").forEach((select) => {
    select.addEventListener("change", () => {
      state.settings.devices[select.getAttribute("data-device")] = select.value;
      saveSettings();
      if (state.room) {
        if (select.getAttribute("data-device") === "mic" && micIsOn()) setMicEnabled(false).then(() => setMicEnabled(true));
        if (select.getAttribute("data-device") === "camera" && cameraIsOn()) setCameraEnabled(false).then(() => setCameraEnabled(true));
        if (select.getAttribute("data-device") === "speaker") {
          document.querySelectorAll("video, audio").forEach((media) => {
            if (typeof media.setSinkId === "function") media.setSinkId(select.value).catch(() => {});
          });
        }
      }
    });
  });

  refreshDevices();
}

async function refreshDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const fill = (kind, select) => {
      if (!select) return;
      const options = devices.filter((device) => device.kind === kind);
      select.textContent = "";
      options.forEach((device, index) => {
        const option = document.createElement("option");
        option.value = device.deviceId;
        option.textContent = device.label || `${kind === "audioinput" ? "Microphone" : kind === "audiooutput" ? "Speaker" : "Camera"} ${index + 1}`;
        select.appendChild(option);
      });
      const saved = state.settings.devices[select.getAttribute("data-device")];
      if (saved && options.some((device) => device.deviceId === saved)) select.value = saved;
    };
    fill("audioinput", document.querySelector('[data-device="mic"]'));
    fill("videoinput", document.querySelector('[data-device="camera"]'));
    fill("audiooutput", document.querySelector('[data-device="speaker"]'));
  } catch { /* permissions not granted yet */ }
}

/* ------------------------------------------------------- password + modal */
function openPasswordModal(room, error) {
  el("voicePasswordRoom").value = room.id;
  el("voicePasswordTitle").textContent = `🔒 ${room.name}`;
  el("voicePasswordError").textContent = error || "";
  el("voicePasswordInput").value = "";
  el("voicePasswordModal").hidden = false;
  el("voicePasswordInput").focus();
}

function closePasswordModal() {
  el("voicePasswordModal").hidden = true;
}

/* -------------------------------------------------------------- demo mode */
/* No server yet? You can still check your camera, mic and screen share
   locally, so the page is never a dead end. */
async function startDemo(room, name) {
  state.joined = { id: room.id, name: room.name, emoji: room.emoji, identity: "demo", displayName: name };
  el("voiceLeave").hidden = false;
  renderRooms();
  hideEmpty();
  status("Preview mode — this is only your own camera and screen. Connect a server for real calls.", "warn");
  addChatMessage({ name: "system", text: `Preview of ${room.name}. Add serverUrl to content/voice.json to go live with friends.` });

  const tile = tileFor({ sid: "demo", isLocal: true, name });
  tile.name.textContent = `${name} (you)`;
  tile.avatar.textContent = (name || "?").charAt(0).toUpperCase();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: true });
    state.localDemo.mic = stream.getAudioTracks()[0] || null;
    state.localDemo.camera = stream.getVideoTracks()[0] || null;
    tile.video.srcObject = stream;
    tile.video.muted = true;
    tile.avatar.hidden = true;
  } catch (error) {
    addChatMessage({ name: "system", text: `Camera/mic blocked: ${error.message}` });
  }
  el("voicePeopleCount").textContent = "1";
  syncControls();
}

function stopDemo() {
  ["mic", "camera", "screen"].forEach((key) => {
    const track = state.localDemo[key];
    if (track) { try { track.stop(); } catch { /* already stopped */ } }
    state.localDemo[key] = null;
  });
  el("voiceGrid").textContent = "";
  state.tiles.clear();
}

/* Demo screen share uses the same button path, just locally. */
const originalToggleScreen = toggleScreen;
toggleScreen = async function demoToggleScreen() {
  if (!state.room) {
    if (!state.localDemo.screen) {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: Number(state.settings.screenFps) || 30 }, audio: false });
        state.localDemo.screen = stream.getVideoTracks()[0];
        el("voiceScreens").hidden = false;
        el("voiceScreenTabs").textContent = "";
        el("voiceScreenFrame").textContent = "";
        const video = document.createElement("video");
        video.className = "voice-screen-video";
        video.autoplay = true;
        video.playsInline = true;
        video.srcObject = stream;
        el("voiceScreenFrame").appendChild(video);
        state.localDemo.screen.addEventListener("ended", () => { state.localDemo.screen = null; syncControls(); });
        addChatMessage({ name: "system", text: "Screen share preview running." });
      } catch (error) {
        addChatMessage({ name: "system", text: `Screen share cancelled: ${error.message}` });
      }
    } else {
      state.localDemo.screen.stop();
      state.localDemo.screen = null;
      el("voiceScreens").hidden = true;
    }
    syncControls();
    return;
  }
  return originalToggleScreen();
};

init().catch((error) => {
  console.error(error);
  status(error.message || "Voice failed to start.", "bad");
});
