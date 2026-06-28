# Key Decisions

## Architecture
- **Type**: Chrome browser extension (Manifest V3)
- **Why**: Simplest distribution for a YouTube-specific plugin; no server needed; works offline
- **Considered**: Firefox extension, userscript (Tampermonkey) — Chrome MV3 chosen for broadest user base and modern API support

## Tracking Method
- **Approach**: `content_script` runs on YouTube pages and sends heartbeat messages every 30 seconds to a `service_worker` background script, which persists time to `chrome.storage.local`
- **Why**: MV3 prohibits persistent background pages; heartbeats are resilient to tab suspend/unsuspend
- **Considered**: `tabs.onActivated` events only — too coarse; misses partial tab focus and doesn't handle multiple YouTube tabs

## Data Window
- **Rolling 24-hour window**: store an array of timestamps (heartbeat ticks), prune entries older than 24h on each read
- **Why**: Simple, accurate; no need for daily resets that could miscount near midnight

## Display
- **UI**: Floating badge injected into the YouTube DOM by the content script, top-right corner
- **Format**: "YouTube today: Xh Ym" updated every 30s
- **Why**: Non-intrusive; no popup needed; always visible while on YouTube

## Storage
- **`chrome.storage.local`**: persists across browser restarts; no quota issue for timestamp arrays

---

## Corrections from research (2026-06-27)

### Removed `"alarms"` permission
- Was declared in manifest but never called anywhere — dead permission removed
- If future work needs SW-side scheduling, add it back then

### Removed `displayTimer` dead variable
- Was declared and passed to `clearInterval` but never assigned; `clearInterval(null)` is harmless but misleading — removed

### Guard `start()` against double-invocation
- `visibilitychange` can fire in quick succession; without a guard, each call stacked a new `setInterval` on top of the previous one, sending multiple heartbeats per tick
- Fix: early-return in `start()` if `heartbeatTimer !== null`

### Badge re-insertion for YouTube SPA
- YouTube is a single-page app that can replace `<body>` children during navigation; the `badge` JS reference would point to a detached DOM node (invisible) while the check `if (!badge)` passed
- Fix: `ensureBadge()` now calls `document.contains(badge)` to detect detachment and re-appends the element if needed; also checks for an existing `#yt-time-tracker-badge` by ID to avoid duplicates

### Sub-30s partial time persistence (2026-06-27)
- **Bug**: navigating away before the 30s heartbeat fired reset the counter because partial elapsed was never written to storage
- **Fix**: `stop()` sends `SAVE_PARTIAL {ms: elapsed}` to background; background appends `{ms, savedAt}` to a `yt_partials` array in storage; `GET_TOTAL` sums heartbeats + unexpired partials
- Partials and heartbeats don't double-count: `sessionStart` resets after every heartbeat sync, so the partial saved on `stop()` is always only the tail since the last sync (never overlaps a completed heartbeat window)
- Partials are pruned identically to heartbeats (24h rolling window via `savedAt`)

### Ticking clock: rAF + second-boundary check (2026-06-27)
- Display now updates every second using `requestAnimationFrame` instead of a 1s `setInterval`
- rAF auto-pauses when tab is hidden (aligns with our visibility tracking for free), syncs to browser paint cycle, and is battery-efficient
- Raw rAF fires at ~60fps; we only write to the DOM when `Math.floor(totalMs/1000)` changes — one DOM write/sec, one integer comparison per frame otherwise
- Local accumulator pattern: on `start()` we fetch the stored total once and record `sessionStart = Date.now()`. The rAF tick computes `storedMs + (Date.now() - sessionStart)` — no background messaging per second
- Every 30s heartbeat re-anchors `storedMs` + `sessionStart` from background storage so drift never accumulates
- Both `storedMs` and `sessionStart` assignments are synchronous; JS is single-threaded so no rAF tick can interleave between them — accumulator sync is race-free
- Always store the rAF ID; call `cancelAnimationFrame(id)` and reset to `null` on stop (per MDN best practice)

### Service worker `setInterval` — confirmed not an issue
- Research confirms `setInterval` in a service worker is unreliable (SW can be killed mid-interval)
- Our SW never uses `setInterval` — it is purely message-driven (wakes on `chrome.runtime.onMessage`, does storage work, goes back to sleep). This is the correct MV3 pattern.
- The `setInterval` in `content.js` runs in the tab process (not the SW), so it is reliable
