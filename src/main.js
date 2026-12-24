// src/main.js
//
// Electron main process.
// Responsibilities:
//   1. Create and manage the main BrowserWindow that hosts the softphone UI.
//   2. Persist the device token in the OS keychain via safeStorage so it
//      survives app restarts without being readable in plaintext on disk.
//   3. Expose a handful of IPC methods to the renderer (see preload.js).
//   4. Provide a system-tray icon so closing the window doesn't close the
//      app — a phone should always be reachable even when minimized.
//   5. Request microphone permission for the embedded WebRTC voice SDK.
//   6. Messages: the shop's web Messages in a view of their own beside the
//      phone (src/messages/controller.js), the notice of a new text, and the
//      unread count on the taskbar and the tray.

const { app, BrowserWindow, ipcMain, safeStorage, Tray, Menu, nativeImage, session, powerMonitor, clipboard, globalShortcut, screen, Notification } = require("electron");
const { createMessages, textMenu, openOutside } = require("./messages/controller");

// The name Windows files our notices and our taskbar button under: the one the
// installer gives the shortcut (package.json build.appId).
if (process.platform === "win32" && app.isPackaged) app.setAppUserModelId("com.jobcount.phone");
// Auto-updater pulls new versions from GitHub Releases. Loaded lazily
// so a missing dep (when running from source during dev) doesn't crash
// the app on startup — we only need it in packaged builds.
let autoUpdater = null;
try { autoUpdater = require("electron-updater").autoUpdater; } catch (e) {
  console.warn("[updater] electron-updater not installed — auto-update disabled");
}
const path = require("path");
const fs = require("fs");
const os = require("os");
const https = require("https");
const http = require("http");
const { URL } = require("url");

// --- Low-level config file (device token + server URL + label). ---
// We store the token ENCRYPTED using safeStorage when available. Falls back
// to a scary warning if the OS can't provide encryption (rare — Keychain on
// Mac, DPAPI on Windows, libsecret on Linux).
const configDir = app.getPath("userData");
const configPath = path.join(configDir, "phone-config.json");

function loadConfig() {
  try {
    if (!fs.existsSync(configPath)) return {};
    const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));

    // Decrypt the token if it was stored encrypted.
    if (raw.deviceTokenEncrypted && safeStorage.isEncryptionAvailable()) {
      try {
        const buf = Buffer.from(raw.deviceTokenEncrypted, "base64");
        raw.deviceToken = safeStorage.decryptString(buf);
      } catch (e) {
        console.warn("[config] token decrypt failed:", e.message);
        raw.deviceToken = "";
      }
    }
    return raw;
  } catch (e) {
    console.warn("[config] load failed:", e.message);
    return {};
  }
}

function saveConfig(cfg) {
  const out = { ...cfg };
  if (out.deviceToken) {
    if (safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(out.deviceToken);
      out.deviceTokenEncrypted = enc.toString("base64");
      delete out.deviceToken;
    } else {
      // Last-resort plaintext — user will see a one-time warning in the UI.
      console.warn("[config] safeStorage NOT available; storing token plaintext");
    }
  }
  try {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(out, null, 2), "utf8");
    return true;
  } catch (e) {
    console.error("[config] save failed:", e.message);
    return false;
  }
}

function clearConfig() {
  try {
    if (fs.existsSync(configPath)) fs.unlinkSync(configPath);
  } catch (e) {
    console.warn("[config] clear failed:", e.message);
  }
}

// --- Window + tray state ---
let mainWindow = null;
let groupWindow = null;   // Only one group conference window at a time.
let transcriptWindow = null;   // Only one live-transcript window at a time.
let tray = null;
let isQuitting = false;

// Where the window opens: as it was left. A PC that comes from a version that
// was a phone alone (420 px, only a position saved) gets the wide window, phone
// and Messages side by side, starting from where its phone stood. Always inside
// a screen that is really there: a second monitor may have been unplugged.
const WIDE = { width: 1280, height: 840 };
const PHONE_ONLY = 420;
function firstBounds() {
  const cfg = loadConfig();
  const saved = cfg.windowBounds || { ...(cfg.windowPos || { x: 0, y: 0 }), ...WIDE };
  const n = (v, d) => (Number.isFinite(v) ? Math.round(v) : d);
  const want = { x: n(saved.x, 0), y: n(saved.y, 0), width: n(saved.width, WIDE.width), height: n(saved.height, WIDE.height) };
  return { bounds: insideScreen(want), maximized: !!cfg.windowMaximized };
}
function insideScreen(b) {
  const { workArea: a } = screen.getDisplayMatching(b);
  const width = Math.min(Math.max(b.width, 380), a.width);
  const height = Math.min(Math.max(b.height, 600), a.height);
  // Windows gives a window an unseen 7-8 px edge: up to that much outside is "at the edge".
  const x = Math.min(Math.max(b.x, a.x - 8), a.x + a.width - width + 8);
  const y = Math.min(Math.max(b.y, a.y), a.y + a.height - height + 8);
  return { x, y, width, height };
}

// ── Messages ──────────────────────────────────────────────────────────
const messages = createMessages({
  getWindow: () => mainWindow,
  getConfig: loadConfig,
  remember: (person) => {
    const cfg = loadConfig();
    cfg.messagesPerson = person;
    saveConfig(cfg);
  },
  keep: (key, value) => {
    const cfg = loadConfig();
    cfg.prefs = { ...(cfg.prefs || {}), [key]: value };
    saveConfig(cfg);
  },
  tellShell: (event) => {
    if (event.type === "state" || event.type === "unread") showUnread(event.count ?? event.unread ?? 0);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("messages:event", event);
  },
});

// Unread texts on the tray icon and in its words; the number on the taskbar
// button is drawn by the window's page (messages:badge).
let _unreadShown = 0;
function showUnread(count) {
  if (count === _unreadShown) return;
  _unreadShown = count;
  if (tray && !tray.isDestroyed()) {
    const picture = trayImage(count > 0);
    if (picture) tray.setImage(picture);
    tray.setToolTip(count ? `JobCount Phone: ${count} unread` : "JobCount Phone");
  }
  if (!count) setBadge(null);
}
function setBadge(dataUrl, words = "") {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== "win32") return;
  const ok = typeof dataUrl === "string" && dataUrl.length < 40000 && dataUrl.startsWith("data:image/png;base64,");
  mainWindow.setOverlayIcon(ok ? nativeImage.createFromDataURL(dataUrl) : null, words);
}

function trayImage(unread) {
  // Drawn by scripts/build-icons.js, with a second size beside each for a screen at 200%.
  for (const f of [unread ? "tray-unread.png" : "tray.png", process.platform === "win32" ? "icon.ico" : "icon.png"]) {
    const file = path.join(__dirname, "..", "assets", f);
    if (fs.existsSync(file)) return nativeImage.createFromPath(file);
  }
  return null;
}

function createMainWindow() {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const { bounds, maximized } = firstBounds();

  // Pick the platform-appropriate icon. On Windows electron-builder
  // bakes the .ico into the .exe and BrowserWindow gets it implicitly,
  // but we set it explicitly here so dev runs (electron .) also have
  // the branded icon in the taskbar.
  const iconPath = path.join(__dirname, "..", "assets",
    process.platform === "win32" ? "icon.ico" : "icon.png");
  const windowIcon = (() => {
    try { return fs.existsSync(iconPath) ? iconPath : undefined; } catch { return undefined; }
  })();

  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: "#EFEAF2",
    title: "JobCount Phone",
    autoHideMenuBar: true,
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (maximized) mainWindow.maximize();

  // Persist where the window is and how big, so the next launch opens the
  // same. Debounced to avoid hammering disk during drags.
  let _moveTimer = null;
  const persistBounds = () => {
    clearTimeout(_moveTimer);
    _moveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
      const cfg = loadConfig();
      cfg.windowBounds = mainWindow.getNormalBounds();
      cfg.windowMaximized = mainWindow.isMaximized();
      saveConfig(cfg);
    }, 400);
  };
  for (const ev of ["move", "resize", "maximize", "unmaximize"]) mainWindow.on(ev, persistBounds);

  // Whether someone is looking at Messages changes with every one of these.
  for (const ev of ["focus", "blur", "show", "hide", "minimize", "restore"]) mainWindow.on(ev, () => messages.look());

  mainWindow.webContents.on("context-menu", (_e, p) => { if (p.isEditable || p.selectionText) textMenu(mainWindow.webContents, p); });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  // Auto-allow mic permission so WebRTC can connect without a prompt
  // (only for our own origin — Twilio's media layer runs inside the page).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === "media" || permission === "microphone") return callback(true);
    callback(false);
  });

  // Open external links in the user's browser, not a new Electron window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      return false;
    }
  });
}

function createTray() {
  const image = trayImage(false) || nativeImage.createEmpty();

  tray = new Tray(image);
  tray.setToolTip("JobCount Phone");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show JobCount Phone", click: () => createMainWindow() },
    { type: "separator" },
    { label: "Quit", click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on("click", () => createMainWindow());
}

// ── IPC bridge ───────────────────────────────────────────────────────
// Since Messages came in, a page of the web lives in this app too. Everything
// below hands out the device key, the settings or the window itself, so it
// answers our own windows only (their pages are files of this app).
function handle(channel, fn) {
  ipcMain.handle(channel, (evt, ...args) => {
    if (!/^file:/i.test(evt.senderFrame?.url || "")) throw new Error("Not available here");
    return fn(evt, ...args);
  });
}

// Keep the surface area small and typed. Renderer never touches disk or
// the OS keychain directly.

handle("config:get", () => {
  const cfg = loadConfig();
  return {
    serverUrl: cfg.serverUrl || "",
    shopId: cfg.shopId || "",
    shopName: cfg.shopName || "",
    deviceId: cfg.deviceId || "",
    label: cfg.label || "",
    hasToken: !!(cfg.deviceToken),
  };
});

// Returns the plaintext device token so the renderer can assemble
// Authorization headers and fetch via Chromium's network stack — which
// reliably reaches ngrok when Node's https is blocked by AV/proxy layers.
// Safe to expose within our own process tree; the token only grants
// access to this shop and can be revoked from JobCount at any time.
handle("config:device-token", () => {
  const cfg = loadConfig();
  return cfg.deviceToken || "";
});

handle("config:save-pairing", (_evt, payload) => {
  const cfg = loadConfig();
  const next = {
    ...cfg,
    serverUrl: payload.serverUrl,
    shopId: payload.shopId,
    shopName: payload.shopName,
    deviceId: payload.deviceId,
    label: payload.label || cfg.label || "",
    deviceToken: payload.deviceToken,
  };
  return saveConfig(next);
});

handle("config:set-label", (_evt, label) => {
  const cfg = loadConfig();
  cfg.label = String(label || "").slice(0, 60);
  return saveConfig(cfg);
});

// User audio prefs (ringtone choice, ringer output device, mic gain, etc).
// Stored under cfg.prefs so we never collide with the pairing payload.
// Renderer merges by calling save-prefs with only the keys it wants to
// change; existing keys survive.
handle("config:get-prefs", () => {
  const cfg = loadConfig();
  return cfg.prefs || {};
});
handle("config:save-prefs", (_evt, partial) => {
  const cfg = loadConfig();
  cfg.prefs = { ...(cfg.prefs || {}), ...(partial || {}) };
  const saved = saveConfig(cfg);
  if (partial && "askFirst" in partial) messages.askFirst();
  return saved;
});

handle("config:clear", async () => {
  // The window keeps its place; everything of the shop goes, its Messages too.
  const { windowBounds, windowMaximized } = loadConfig();
  clearConfig();
  if (windowBounds) saveConfig({ windowBounds, windowMaximized });
  await messages.forget();
  return true;
});

// ─── Messages ────────────────────────────────────────────────────────
handle("messages:start", () => { messages.start(); });
handle("messages:area", (_evt, area) => messages.setArea(area || {}, mainWindow ? mainWindow.webContents.getZoomFactor() : 1));
handle("messages:go", (_evt, hash) => messages.go(String(hash || "")));
handle("messages:reload", () => messages.reload());
handle("messages:sign-in", () => { messages.throughBrowser(); });
handle("messages:sign-out", () => messages.signOut());
handle("messages:badge", (_evt, { picture, words } = {}) => setBadge(picture, String(words || "")));

// A customer wrote. Said in the corner of the screen unless their conversation
// is what the person is looking at, and only on a PC where somebody is signed
// in to Messages: the words of a text are not for a phone alone.
let _notice = null;
handle("messages:notice", (_evt, { title, body, hash, phone } = {}) => {
  const { phase, thread } = messages.state();
  if (phase !== "ready" || !Notification.isSupported()) return false;
  const last10 = (v) => String(v || "").replace(/\D/g, "").slice(-10);
  const inFront = mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused();
  if (inFront && thread && phone && last10(thread.phone) === last10(phone)) return false;
  _notice = new Notification({ title: String(title || "New text").slice(0, 80), body: String(body || "").slice(0, 200), silent: !!(_callActive) });
  _notice.on("click", () => {
    createMainWindow();
    if (mainWindow.isMinimized()) mainWindow.restore();
    messages.go(String(hash || "#messages"));
    mainWindow.webContents.send("messages:event", { type: "show", view: "messages" });
  });
  _notice.show();
  return true;
});

// The phone alone (a narrow window), or phone and Messages side by side.
handle("window:phone-only", (_evt, on) => {
  if (!mainWindow) return;
  const cfg = loadConfig();
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  const now = mainWindow.getBounds();
  if (on) {
    cfg.wideWidth = now.width;
    saveConfig(cfg);
    mainWindow.setBounds({ ...now, width: PHONE_ONLY });
  } else {
    mainWindow.setBounds(insideScreen({ ...now, width: Math.max(980, Number(cfg.wideWidth) || WIDE.width) }));
  }
});

// Fetch raw bytes from a URL via Node's https/http stack and hand them
// back to the renderer. Used by the ringtone player to load mp3 files
// from the paired server WITHOUT going through the renderer's
// file://-origin CORS layer (which intermittently rejects audio fetches
// from ngrok endpoints in some Chromium builds). Returns a Uint8Array
// — Electron's IPC transports Buffers natively, no base64 dance.
function httpFetchBytes(url, { timeoutMs = 30000, headers = {} } = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); }
    catch (e) { return resolve({ ok: false, status: 0, error: `Invalid URL: ${e.message}` }); }
    const lib = u.protocol === "https:" ? https : http;
    const opts = {
      method: "GET",
      hostname: u.hostname,
      port: u.port || (u.protocol === "https:" ? 443 : 80),
      path: u.pathname + u.search,
      headers: {
        "User-Agent": `JobCountPhone/${app.getVersion()} (${process.platform})`,
        "ngrok-skip-browser-warning": "1",
        ...headers,
      },
    };
    const req = lib.request(opts, (res) => {
      // Follow one level of redirects (express.static can issue 301 if
      // a path is requested without trailing slash, etc.).
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return resolve(httpFetchBytes(next, { timeoutMs, headers }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return resolve({ ok: false, status: res.statusCode, error: `HTTP ${res.statusCode}` });
      }
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({
        ok: true,
        status: 200,
        bytes: Buffer.concat(chunks),
        contentType: res.headers["content-type"] || "",
      }));
    });
    req.on("error", (err) => {
      resolve({ ok: false, status: 0, error: [err.code, err.message].filter(Boolean).join(": ") });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Request timeout (${Math.round(timeoutMs/1000)}s)`)));
    req.end();
  });
}

handle("api:fetch-bytes", async (_evt, { url } = {}) => {
  return httpFetchBytes(String(url || ""));
});

// JSON-over-HTTP helper built on Node's native `https`/`http` modules.
// We intentionally avoid Electron's net.fetch and Node's undici-fetch:
//   - net.fetch uses Chromium's network stack which on some Windows setups
//     fails ngrok TLS with net::ERR_SSL_PROTOCOL_ERROR (proxy/MITM AV).
//   - Undici's "fetch failed" error swallows the real cause.
// node:https uses OpenSSL directly, same stack every tested Node library
// has relied on for years. Error codes (ECONNREFUSED, ENOTFOUND, etc.)
// come through cleanly so we can show them in the UI.
function httpJson(url, { method = "GET", body, headers = {}, timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); }
    catch (e) {
      return resolve({ ok: false, status: 0, data: { error: `Invalid URL: ${e.message}` } });
    }
    const lib = u.protocol === "https:" ? https : http;
    const payload = body == null ? null : (typeof body === "string" ? body : JSON.stringify(body));

    const opts = {
      method,
      hostname: u.hostname,
      port: u.port || (u.protocol === "https:" ? 443 : 80),
      path: u.pathname + u.search,
      headers: {
        "Accept": "application/json",
        "User-Agent": `JobCountPhone/${app.getVersion()} (${process.platform})`,
        // Bypass ngrok's "you are visiting a free tunnel" interstitial — a
        // no-op for prod URLs, required for some ngrok free-tier setups.
        "ngrok-skip-browser-warning": "1",
        ...headers,
      },
    };
    if (payload) {
      opts.headers["Content-Type"] = opts.headers["Content-Type"] || "application/json";
      opts.headers["Content-Length"] = Buffer.byteLength(payload);
    }

    const req = lib.request(opts, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => {
        let data = null;
        if (text) {
          try { data = JSON.parse(text); }
          catch { data = { error: text.slice(0, 500) }; }
        }
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          data,
        });
      });
    });

    req.on("error", (err) => {
      const msg = [err.code, err.message].filter(Boolean).join(": ");
      console.error("[httpJson] error:", method, url, msg);
      resolve({ ok: false, status: 0, data: { error: msg || "Network error" } });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timeout (${Math.round(timeoutMs / 1000)}s)`));
    });

    if (payload) req.write(payload);
    req.end();
  });
}

handle("api:request", async (_evt, { method, path: urlPath, body, authenticated }) => {
  const cfg = loadConfig();
  const baseUrl = (cfg.serverUrl || "").replace(/\/+$/, "");
  if (!baseUrl) throw new Error("Server URL not configured");

  const headers = {};
  if (authenticated && cfg.deviceToken) headers["Authorization"] = `Bearer ${cfg.deviceToken}`;

  return httpJson(baseUrl + urlPath, { method: method || "GET", body, headers });
});

handle("api:voice-token", async () => {
  const cfg = loadConfig();
  const baseUrl = (cfg.serverUrl || "").replace(/\/+$/, "");
  if (!baseUrl || !cfg.deviceToken) throw new Error("Not paired");

  const res = await httpJson(`${baseUrl}/phone-device/voice-token`, {
    method: "GET",
    headers: { "Authorization": `Bearer ${cfg.deviceToken}` },
  });
  if (!res.ok) throw new Error(`voice-token ${res.status}: ${res.data?.error || "request failed"}`);
  return res.data;
});

// Pairing redeem — runs from the MAIN process so it's not subject to
// CORS from the file:// renderer origin. Uses Electron's net.fetch so
// ngrok-style HTTPS endpoints work reliably.
handle("api:pair-redeem", async (_evt, { serverUrl, body } = {}) => {
  const base = String(serverUrl || "").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) {
    return { ok: false, status: 0, data: { error: "Invalid server URL" } };
  }
  return httpJson(`${base}/phone-pair/redeem`, { method: "POST", body: body || {} });
});

handle("system:info", () => ({
  hostname: os.hostname(),
  platform: process.platform,
  appVersion: app.getVersion(),
  arch: process.arch,
  nodeEnv: process.env.NODE_ENV || "production",
  // Explicit env flag the launcher passes so the UI can show a dev ribbon.
  // "prod" (default) or "dev" — the server URL itself still comes from the
  // pairing, this only controls the visual indicator.
  jobcountEnv: (process.env.JOBCOUNT_ENV || "prod").toLowerCase(),
}));

// ─── Volume-key capture for ring/answer/decline/hangup ─────────────
//
// When the renderer reports a call is active (ringing / dialing / in-call),
// we register Electron globalShortcut for VolumeUp / VolumeDown. That
// captures the keys system-wide AND suppresses the OS-level volume change
// (Electron's globalShortcut consumes the keypress before Windows shell
// reacts). Each press is forwarded to the renderer over IPC; the renderer
// owns the policy: VolumeUp answers a ring, VolumeDown declines, and a
// double-tap of VolumeDown during a live call hangs up.
//
// As soon as the call ends we unregister, so the user's hardware volume
// keys go back to controlling Windows volume. Without this dynamic
// register/unregister, the volume keys would be hijacked all the time —
// users want their normal volume control when nothing is happening.
let _volumeKeysRegistered = false;
function setVolumeKeysActive(active) {
  if (active && !_volumeKeysRegistered) {
    try {
      const sendKey = (key) => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        try { mainWindow.webContents.send("phone:volume-key", { key, ts: Date.now() }); }
        catch (e) { console.warn("[volume-key] send failed:", e.message); }
      };
      const okUp   = globalShortcut.register("VolumeUp",   () => sendKey("VolumeUp"));
      const okDown = globalShortcut.register("VolumeDown", () => sendKey("VolumeDown"));
      _volumeKeysRegistered = okUp || okDown;
      if (!okUp)   console.warn("[volume-key] failed to register VolumeUp");
      if (!okDown) console.warn("[volume-key] failed to register VolumeDown");
    } catch (e) {
      console.warn("[volume-key] register error:", e.message);
    }
  } else if (!active && _volumeKeysRegistered) {
    try { globalShortcut.unregister("VolumeUp"); } catch {}
    try { globalShortcut.unregister("VolumeDown"); } catch {}
    _volumeKeysRegistered = false;
  }
}
let _callActive = false;
handle("phone:set-call-active", (_evt, active) => {
  _callActive = !!active;
  setVolumeKeysActive(!!active);
  return { ok: true };
});
// Belt-and-braces: any registered shortcuts must be released on quit so
// they don't outlive the app and steal the user's volume keys.
app.on("will-quit", () => {
  try { globalShortcut.unregisterAll(); } catch {}
});

handle("window:minimize-to-tray", () => {
  if (mainWindow) mainWindow.hide();
});

// Open the Group-conference window. Closely mirrors createMainWindow but
// loads a different HTML entry (src/group/index.html) and is dismissible —
// closing it ends the agent's participation in the group (the renderer
// calls the /leave endpoint first and only then window.close()s).
handle("window:group-open", (_evt, payload) => {
  const { groupName } = payload || {};
  if (!groupName) throw new Error("groupName required");

  if (groupWindow && !groupWindow.isDestroyed()) {
    groupWindow.show();
    groupWindow.focus();
    return { ok: true, reused: true };
  }

  groupWindow = new BrowserWindow({
    width: 460,
    height: 760,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: "#EFEAF2",
    title: "JobCount Phone — Group",
    autoHideMenuBar: true,
    parent: mainWindow || undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Additional arg passed through to the renderer via initial URL hash.
    },
  });

  // Encode groupName in the URL hash so the renderer can read it from
  // location.hash without needing a separate IPC round-trip.
  const hash = `#group=${encodeURIComponent(groupName)}`;
  groupWindow.loadFile(path.join(__dirname, "group", "index.html"), { hash });

  groupWindow.on("closed", () => { groupWindow = null; });
  return { ok: true };
});

handle("window:group-close", () => {
  if (groupWindow && !groupWindow.isDestroyed()) {
    groupWindow.close();
  }
});

// Live-transcription window — small floating dialog with two scrolling
// lanes (You / Caller) showing the live transcript and translation. Same
// shape as the group window (separate BrowserWindow, own /phone-live
// socket subscription) so it works while the main softphone window is
// minimized to the tray.
handle("window:transcript-open", (_evt, payload = {}) => {
  if (transcriptWindow && !transcriptWindow.isDestroyed()) {
    transcriptWindow.show();
    transcriptWindow.focus();
    return { ok: true, reused: true };
  }

  transcriptWindow = new BrowserWindow({
    width: 520,
    height: 640,
    minWidth: 380,
    minHeight: 420,
    backgroundColor: "#EFEAF2",
    title: "JobCount Phone — Transcript",
    autoHideMenuBar: true,
    parent: mainWindow || undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Initial target language ("en" | "ru") + optional callSid passed in
  // via URL hash so the transcript window can label the call header.
  const params = new URLSearchParams();
  if (payload.target) params.set("target", payload.target);
  if (payload.callSid) params.set("callSid", payload.callSid);
  if (payload.peerLabel) params.set("peerLabel", payload.peerLabel);
  const hash = params.toString() ? `#${params.toString()}` : "";
  transcriptWindow.loadFile(path.join(__dirname, "transcript", "index.html"), { hash });

  // When the user closes the transcript window manually, tell the main
  // softphone window so it can tear down the audio streaming pipeline —
  // otherwise we'd keep paying OpenAI to transcribe into nothing.
  transcriptWindow.on("closed", () => {
    transcriptWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("transcript:host-event", { kind: "window-closed" });
    }
  });
  return { ok: true };
});

handle("window:transcript-close", () => {
  if (transcriptWindow && !transcriptWindow.isDestroyed()) {
    transcriptWindow.close();
  }
});

// Lets the main renderer notify the transcript window of call-level
// state changes (call ended → window auto-closes).
handle("window:transcript-notify", (_evt, payload = {}) => {
  if (transcriptWindow && !transcriptWindow.isDestroyed()) {
    transcriptWindow.webContents.send("transcript:host-event", payload);
  }
});

// Grab the user's attention on an incoming call. Flashes the taskbar
// icon and shows the window if it was hidden. Doesn't steal focus —
// that would be hostile — just makes sure they notice.
handle("window:alert-incoming", () => {
  if (!mainWindow) return;
  try {
    if (!mainWindow.isVisible()) mainWindow.show();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.flashFrame(true);
    // Stop flashing once the user focuses (or after 15s).
    const stop = () => {
      try { mainWindow.flashFrame(false); } catch {}
      mainWindow.removeListener("focus", stop);
      clearTimeout(killTimer);
    };
    const killTimer = setTimeout(stop, 15000);
    mainWindow.once("focus", stop);
  } catch (e) {
    console.warn("[window] alert-incoming failed:", e.message);
  }
});

handle("app:quit", () => {
  isQuitting = true;
  app.quit();
});

// ── App lifecycle ────────────────────────────────────────────────────

// ── Auto-update plumbing ──────────────────────────────────────────
// electron-updater polls the GitHub Releases feed for this repo. When
// a newer version is published, it downloads the installer in the
// background (resumable, differential), pings the renderer so the UI
// can show an update badge, and installs on quit (or immediately if
// the user clicks "Install now"). Skipped entirely in dev runs.

let _updaterLastEvent = null; // { state, version?, progress?, error? }

function broadcastUpdateState(payload) {
  _updaterLastEvent = payload;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send("app:update-state", payload); } catch {}
  }
}

function initAutoUpdater() {
  if (!autoUpdater) return;

  // Update behavior is MANUAL-ONLY. We never check for updates on our
  // own — the user has to click "Check for updates" in Settings.
  // Rationale: surprise updates during business hours (mid-call) are
  // unacceptable for a phone system. Dispatchers want to decide when
  // to take the app down for a restart.
  //
  //   autoDownload = true            → once the user clicks Check and
  //                                    a newer version is found, start
  //                                    downloading it right away so the
  //                                    "Install & Restart" button is
  //                                    ready by the time they look back.
  //   autoInstallOnAppQuit = false   → closing the app never silently
  //                                    installs. The user must
  //                                    explicitly click Install &
  //                                    Restart to apply the update.
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on("checking-for-update", () =>
    broadcastUpdateState({ state: "checking" }));
  autoUpdater.on("update-available", (info) =>
    broadcastUpdateState({ state: "available", version: info?.version }));
  autoUpdater.on("update-not-available", (info) =>
    broadcastUpdateState({ state: "up-to-date", version: info?.version }));
  autoUpdater.on("download-progress", (progress) =>
    broadcastUpdateState({
      state: "downloading",
      percent: Math.round(progress.percent || 0),
      bytesPerSecond: progress.bytesPerSecond,
    }));
  autoUpdater.on("update-downloaded", (info) =>
    broadcastUpdateState({ state: "ready", version: info?.version }));
  autoUpdater.on("error", (err) =>
    broadcastUpdateState({ state: "error", error: String(err?.message || err) }));

  // No startup check, no interval. Updates happen only when the user
  // presses Check for updates in Settings (which routes through the
  // app:check-for-updates IPC handler below).
}

handle("app:check-for-updates", async () => {
  if (!autoUpdater) return { ok: false, error: "Updater unavailable in dev" };
  try {
    const result = await autoUpdater.checkForUpdates();
    return {
      ok: true,
      currentVersion: app.getVersion(),
      latestVersion: result?.updateInfo?.version || null,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// One press: the app closes, a small window of the installer shows how far it
// is, and the new version opens where this one was left (the window's place is
// always kept; the tab, the conversation and a text not sent yet are kept for
// this one start, see takeResume).
handle("app:install-update-now", async (_evt, { view } = {}) => {
  if (!autoUpdater) return { ok: false, error: "Updater unavailable" };
  if (_callActive || (groupWindow && !groupWindow.isDestroyed())) {
    return { ok: false, error: "Somebody is on the line. Update when the call is over." };
  }
  try {
    const where = await messages.where();
    const cfg = loadConfig();
    cfg.resume = { at: Date.now(), from: app.getVersion(), view: String(view || ""), ...where };
    saveConfig(cfg);
    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

const RESUME_FOR_MS = 10 * 60 * 1000;
let _resumed = null;
function takeResume() {
  const cfg = loadConfig();
  const r = cfg.resume;
  if (!r) return;
  delete cfg.resume;
  saveConfig(cfg);
  if (!(Date.now() - r.at < RESUME_FOR_MS)) return;
  _resumed = { view: r.view, updatedTo: r.from !== app.getVersion() ? app.getVersion() : "" };
  messages.resume(r);
}
handle("app:resumed", () => {
  const r = _resumed;
  _resumed = null;
  return r;
});

handle("app:get-update-state", () => ({
  version: app.getVersion(),
  last: _updaterLastEvent,
}));

// Clipboard write via main. The sandboxed renderer's
// navigator.clipboard.writeText() throws "permission denied" unless a
// Clipboard API permission request is granted — main-process
// clipboard.writeText() works unconditionally and is the recommended
// path in Electron for user-initiated copies.
handle("app:clipboard-write", (_evt, text) => {
  try {
    clipboard.writeText(String(text || ""));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Dev-only: Publish Update flow ──────────────────────────────────
//
// When running from source (npm run dev / JOBCOUNT_ENV=dev), the
// settings tab exposes a "Publish Update" panel. Pressing it bumps
// the version, commits the change, creates a v<version> tag, and
// pushes to origin — which fires the GitHub Actions release workflow
// and ultimately makes the new installer + auto-update payload
// available to every installed Phone App on the network.
//
// We stream every git/npm command's stdout+stderr back to the
// renderer so the user sees real progress. Only enabled when
// JOBCOUNT_ENV=dev to avoid shipping git operations in production
// installer builds.

const _publishStreams = new Map(); // jobId → { proc, listeners: Set<sender> }

function _isDevMode() {
  return (process.env.JOBCOUNT_ENV || "").toLowerCase() === "dev";
}

function _streamLine(jobId, kind, line) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send("app:publish-log", { jobId, kind, line });
  } catch {}
}

// Run a single child-process step, piping stdout/stderr to the
// renderer in real time. Resolves with exit code.
//
// Shell handling on Windows is a minefield:
//   - `git.exe` is a normal binary on PATH — spawn can find it, NO
//     shell needed. With `shell:true`, cmd.exe re-parses the arg
//     array and strips quotes, breaking args with spaces like a
//     commit message `Release v1.0.2`.
//   - `npm.cmd` IS a cmd batch file — spawn without shell fails on
//     Windows with ENOENT. We set shell:true for npm specifically
//     and pass the args as a single pre-quoted string to dodge the
//     re-parsing bug.
function _runStep(jobId, label, command, args, opts = {}) {
  return new Promise((resolve) => {
    _streamLine(jobId, "step", `\n$ ${label}`);
    const { spawn } = require("child_process");

    const isWin = process.platform === "win32";
    const needsShell = opts.shell === true ||
      (isWin && /^(npm|npx|yarn)$/i.test(command));

    let spawnCmd = command;
    let spawnArgs = args;
    let spawnShell = needsShell;

    if (needsShell && isWin) {
      // Hand-quote each arg to survive cmd.exe re-parsing.
      const quoteIfNeeded = (a) => {
        const s = String(a);
        return /[\s"&|<>^()%]/.test(s)
          ? `"${s.replace(/"/g, '\\"')}"`
          : s;
      };
      spawnCmd = [command, ...args.map(quoteIfNeeded)].join(" ");
      spawnArgs = [];
    }

    const proc = spawn(spawnCmd, spawnArgs, {
      cwd: path.resolve(__dirname, ".."),
      env: process.env,
      shell: spawnShell,
      ...opts,
    });
    proc.stdout.on("data", (b) =>
      String(b).split(/\r?\n/).filter(Boolean).forEach((l) => _streamLine(jobId, "out", l))
    );
    proc.stderr.on("data", (b) =>
      String(b).split(/\r?\n/).filter(Boolean).forEach((l) => _streamLine(jobId, "err", l))
    );
    proc.on("close", (code) => {
      _streamLine(jobId, code === 0 ? "ok" : "fail", `[exit ${code}]`);
      resolve(code);
    });
    proc.on("error", (e) => {
      _streamLine(jobId, "fail", `spawn error: ${e.message}`);
      resolve(-1);
    });
  });
}

handle("app:publish-update", async (_evt, payload) => {
  if (!_isDevMode()) {
    return { ok: false, error: "Publish Update is only available in dev mode" };
  }
  const bump = String(payload?.bump || "patch").toLowerCase();
  if (!["patch", "minor", "major"].includes(bump)) {
    return { ok: false, error: "Invalid bump type — expected patch / minor / major" };
  }

  const jobId = `pub_${Date.now()}`;
  _streamLine(jobId, "step", `Publishing update — ${bump} bump`);

  // 1. Bump version in package.json (no auto git tag — we do that by hand
  //    so we control the commit message).
  const npmBumpOk = await _runStep(jobId, `npm version ${bump} --no-git-tag-version`,
    "npm", ["version", bump, "--no-git-tag-version"]);
  if (npmBumpOk !== 0) return { ok: false, jobId, error: "Version bump failed" };

  // 2. Read the new version that was just written.
  const pkg = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, "..", "package.json"), "utf8"));
  const newVersion = pkg.version;
  const tagName = `v${newVersion}`;
  _streamLine(jobId, "step", `New version: ${newVersion}`);

  // 3. Git: commit the package.json/lock change, tag, push branch + tag.
  const steps = [
    ["git add package.json package-lock.json",
      "git", ["add", "package.json", "package-lock.json"]],
    [`git commit -m "Release ${tagName}"`,
      "git", ["commit", "-m", `Release ${tagName}`]],
    [`git tag ${tagName}`,
      "git", ["tag", tagName]],
    ["git push origin HEAD",
      "git", ["push", "origin", "HEAD"]],
    [`git push origin ${tagName}`,
      "git", ["push", "origin", tagName]],
  ];
  for (const [label, cmd, args] of steps) {
    const code = await _runStep(jobId, label, cmd, args);
    if (code !== 0) {
      return { ok: false, jobId, version: newVersion, tagName,
        error: `Step failed: ${label}` };
    }
  }

  _streamLine(jobId, "ok", `\n✓ Tag ${tagName} pushed. GitHub Actions is now building.`);
  _streamLine(jobId, "ok",
    `Watch progress: https://github.com/CryptoBot-Bot/jobcount-phone-desktop/actions`);
  _streamLine(jobId, "ok",
    `Release will appear at: https://github.com/CryptoBot-Bot/jobcount-phone-desktop/releases/tag/${tagName}`);
  return { ok: true, jobId, version: newVersion, tagName };
});

// Quick check whether the dev environment is in a state where a
// publish would even succeed (clean working tree, has git remote,
// etc.). Renderer hits this on tab open to show readiness/blockers.
handle("app:publish-readiness", async () => {
  if (!_isDevMode()) {
    return { ready: false, isDev: false, reasons: ["Not in dev mode"] };
  }
  const { execSync } = require("child_process");
  const cwd = path.resolve(__dirname, "..");
  const reasons = [];

  try {
    const status = execSync("git status --porcelain", { cwd, encoding: "utf8" }).trim();
    if (status) reasons.push(`Working tree has uncommitted changes:\n${status}`);
  } catch (e) {
    reasons.push("Not a git repo (or git not on PATH)");
  }
  try {
    const remote = execSync("git remote get-url origin", { cwd, encoding: "utf8" }).trim();
    if (!remote) reasons.push("No 'origin' remote configured");
  } catch {
    reasons.push("Could not read 'origin' remote");
  }

  let currentVersion = "?";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8"));
    currentVersion = pkg.version;
  } catch {}

  return { ready: reasons.length === 0, isDev: true, currentVersion, reasons };
});

// ── The menu ───────────────────────────────────────────────────────
// Hidden, as before; its keys work. The ready-made one had Ctrl+R reload the
// WINDOW, which is the phone: a habit from the browser would drop a live call.
// Here Ctrl+R and F5 reload Messages, and the phone goes on.
function createMenu() {
  let zoom = Math.min(1.6, Math.max(0.8, Number((loadConfig().prefs || {}).zoom) || 1));
  const setZoom = (z) => {
    zoom = Math.min(1.6, Math.max(0.8, Math.round(z * 10) / 10));
    if (mainWindow) mainWindow.webContents.setZoomFactor(zoom);
    messages.setZoom(zoom);
    const cfg = loadConfig();
    cfg.prefs = { ...(cfg.prefs || {}), zoom };
    saveConfig(cfg);
  };
  const reload = () => messages.reload();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Reload Messages or the calendar", accelerator: "CmdOrCtrl+R", click: reload },
        { label: "Reload Messages or the calendar", accelerator: "F5", visible: false, acceleratorWorksWhenHidden: true, click: reload },
        { type: "separator" },
        { label: "Bigger", accelerator: "CmdOrCtrl+=", click: () => setZoom(zoom + 0.1) },
        { label: "Bigger", accelerator: "CmdOrCtrl+Plus", visible: false, acceleratorWorksWhenHidden: true, click: () => setZoom(zoom + 0.1) },
        { label: "Smaller", accelerator: "CmdOrCtrl+-", click: () => setZoom(zoom - 0.1) },
        { label: "Actual size", accelerator: "CmdOrCtrl+0", click: () => setZoom(1) },
        { type: "separator" },
        { label: "Developer tools: phone", accelerator: "CmdOrCtrl+Shift+I", click: () => mainWindow && mainWindow.webContents.openDevTools({ mode: "detach" }) },
        { label: "Developer tools: Messages", accelerator: "CmdOrCtrl+Shift+M", click: () => messages.openDevTools() },
      ],
    },
  ]));
  return { zoom: () => zoom };
}

app.whenReady().then(() => {
  const menu = createMenu();
  takeResume();
  createTray();
  createMainWindow();
  mainWindow.webContents.on("did-finish-load", () => {
    if (menu.zoom() !== 1) mainWindow.webContents.setZoomFactor(menu.zoom());
  });
  initAutoUpdater();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    else if (mainWindow) mainWindow.show();
  });

  // Wake / unlock hooks — if the OS was asleep or the session was
  // locked for a long time, our Twilio token is probably expired and
  // the refresh timer didn't fire. Nudge the renderer to verify and
  // reconnect as needed.
  const pokeRenderer = (reason) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.webContents.send("system:wake", { reason, ts: Date.now() });
    } catch (e) {
      console.warn("[powerMonitor] send failed:", e.message);
    }
  };
  try { powerMonitor.on("resume",       () => pokeRenderer("resume")); } catch {}
  try { powerMonitor.on("unlock-screen",() => pokeRenderer("unlock")); } catch {}
  try { powerMonitor.on("user-did-become-active", () => pokeRenderer("active")); } catch {}
});

app.on("window-all-closed", () => {
  // Intentionally DON'T quit on last window close — the app lives in the
  // tray. Explicit Quit menu item stops it.
});

app.on("before-quit", () => { isQuitting = true; });

// Single-instance lock so running the installer twice doesn't leave two
// softphones racing to answer the same inbound call.
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}
