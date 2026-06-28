const HEARTBEAT_INTERVAL_MS = 30_000;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const BEATS_KEY = "yt_heartbeats";
const PARTIALS_KEY = "yt_partials";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "HEARTBEAT") {
    recordHeartbeat().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "GET_TOTAL") {
    getTotal().then((ms) => sendResponse({ ms }));
    return true;
  }
  if (msg.type === "SAVE_PARTIAL") {
    savePartial(msg.ms).then(() => sendResponse({ ok: true }));
    return true;
  }
});

async function recordHeartbeat() {
  const now = Date.now();
  const { [BEATS_KEY]: beats = [] } = await chrome.storage.local.get(BEATS_KEY);
  const pruned = beats.filter((t) => now - t < WINDOW_MS);
  pruned.push(now);
  await chrome.storage.local.set({ [BEATS_KEY]: pruned });
}

async function savePartial(ms) {
  if (!ms || ms <= 0) return;
  const now = Date.now();
  const { [PARTIALS_KEY]: partials = [] } = await chrome.storage.local.get(PARTIALS_KEY);
  const pruned = partials.filter((p) => now - p.savedAt < WINDOW_MS);
  pruned.push({ ms, savedAt: now });
  await chrome.storage.local.set({ [PARTIALS_KEY]: pruned });
}

async function getTotal() {
  const now = Date.now();
  const data = await chrome.storage.local.get([BEATS_KEY, PARTIALS_KEY]);
  const beats = (data[BEATS_KEY] || []).filter((t) => now - t < WINDOW_MS);
  const partials = (data[PARTIALS_KEY] || []).filter((p) => now - p.savedAt < WINDOW_MS);
  const beatsMs = beats.length * HEARTBEAT_INTERVAL_MS;
  const partialsMs = partials.reduce((sum, p) => sum + p.ms, 0);
  return beatsMs + partialsMs;
}
