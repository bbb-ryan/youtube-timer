const HEARTBEAT_INTERVAL_MS = 30_000;

let badge = null;
let rafId = null;
let heartbeatTimer = null;
let storedMs = 0;
let sessionStart = null;
let lastHeartbeatAt = null; // when the last HEARTBEAT was successfully recorded
let lastDisplayedSec = -1;

function formatTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function ensureBadge() {
  if (badge && document.contains(badge)) return badge;
  const existing = document.getElementById("yt-time-tracker-badge");
  if (existing) { badge = existing; return badge; }

  const el = document.createElement("div");
  el.id = "yt-time-tracker-badge";
  el.style.cssText = `
    position: fixed;
    top: 60px;
    right: 16px;
    z-index: 9999;
    background: rgba(15, 15, 15, 0.85);
    color: #fff;
    font-family: 'Roboto', sans-serif;
    font-size: 13px;
    font-weight: 500;
    padding: 6px 12px;
    border-radius: 20px;
    backdrop-filter: blur(6px);
    border: 1px solid rgba(255,255,255,0.12);
    pointer-events: none;
    user-select: none;
  `;
  el.textContent = "YouTube today: 0s";
  document.body.appendChild(el);
  badge = el;
  return badge;
}

function tick() {
  const totalMs = storedMs + (Date.now() - sessionStart);
  const totalSec = Math.floor(totalMs / 1000);

  // Only touch the DOM when the second boundary changes (~1 write/sec vs 60/sec)
  if (totalSec !== lastDisplayedSec) {
    lastDisplayedSec = totalSec;
    ensureBadge().textContent = `YouTube today: ${formatTime(totalMs)}`;
  }

  rafId = requestAnimationFrame(tick);
}

async function syncFromBackground() {
  try {
    const { ms } = await chrome.runtime.sendMessage({ type: "GET_TOTAL" });
    // Both assignments are synchronous — no rAF tick can interleave between them
    storedMs = ms;
    sessionStart = Date.now();
  } catch {
    // Service worker temporarily unavailable; keep local accumulator running
  }
}

async function start() {
  if (rafId !== null) return; // guard against stacked rAF loops

  await syncFromBackground();
  lastHeartbeatAt = sessionStart; // no heartbeat yet this session; anchor to sync time

  ensureBadge();
  rafId = requestAnimationFrame(tick);

  heartbeatTimer = setInterval(async () => {
    try {
      await chrome.runtime.sendMessage({ type: "HEARTBEAT" });
      lastHeartbeatAt = Date.now(); // update only when tick is confirmed recorded
    } catch { /* SW unavailable */ }
    await syncFromBackground();
  }, HEARTBEAT_INTERVAL_MS);
}

function stop() {
  // Anchor to lastHeartbeatAt so partial never overlaps a recorded heartbeat tick
  const anchor = lastHeartbeatAt ?? sessionStart;
  if (anchor !== null) {
    const elapsed = Date.now() - anchor;
    if (elapsed > 0) {
      chrome.runtime.sendMessage({ type: "SAVE_PARTIAL", ms: elapsed }).catch(() => {});
    }
  }
  sessionStart = null;
  lastHeartbeatAt = null;

  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
  else start();
});

if (!document.hidden) start();
