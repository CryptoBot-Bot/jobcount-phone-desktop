// src/preload.js
//
// Secure bridge between the main process (Node, disk, keychain) and the
// renderer (sandboxed browser). Exposes only the methods the UI needs.

const { contextBridge, ipcRenderer } = require("electron");

// Expose env vars synchronously so the renderer can make dev-mode
// decisions at first paint without awaiting any IPC round-trip.
// Preload runs before the page's scripts so this is always set.
const ENV_SYNC = {
  jobcountEnv: String(process.env.JOBCOUNT_ENV || "prod").toLowerCase(),
  nodeEnv:     String(process.env.NODE_ENV || "production").toLowerCase(),
};
contextBridge.exposeInMainWorld("jobcountEnv", ENV_SYNC);

contextBridge.exposeInMainWorld("jobcountPhone", {
  // Config
  getConfig: () => ipcRenderer.invoke("config:get"),
  getDeviceToken: () => ipcRenderer.invoke("config:device-token"),
  savePairing: (payload) => ipcRenderer.invoke("config:save-pairing", payload),
  setLabel: (label) => ipcRenderer.invoke("config:set-label", label),
  clearConfig: () => ipcRenderer.invoke("config:clear"),

  // User audio prefs (ringtone, ringer device, mic gain).
  getPrefs:  () => ipcRenderer.invoke("config:get-prefs"),
  savePrefs: (partial) => ipcRenderer.invoke("config:save-prefs", partial),

  // HTTP
  apiRequest: ({ method, path, body, authenticated } = {}) =>
    ipcRenderer.invoke("api:request", { method, path, body, authenticated }),
  getVoiceToken: () => ipcRenderer.invoke("api:voice-token"),
  pairRedeem: ({ serverUrl, body } = {}) =>
    ipcRenderer.invoke("api:pair-redeem", { serverUrl, body }),

  // Fetch raw bytes via main (bypasses CORS / file:// origin issues).
  // Returns { ok, status, bytes: Uint8Array, contentType, error }.
  fetchBytes: (url) => ipcRenderer.invoke("api:fetch-bytes", { url }),

  // System info for pairing payload
  systemInfo: () => ipcRenderer.invoke("system:info"),

  // Window controls
  minimizeToTray: () => ipcRenderer.invoke("window:minimize-to-tray"),
  alertIncoming:  () => ipcRenderer.invoke("window:alert-incoming"),
  quit: () => ipcRenderer.invoke("app:quit"),

  // Group conference window
  openGroupWindow:  (payload) => ipcRenderer.invoke("window:group-open",  payload),
  closeGroupWindow: () => ipcRenderer.invoke("window:group-close"),

  // Live transcript window — opened from the in-call Transcribe button.
  openTranscriptWindow:   (payload) => ipcRenderer.invoke("window:transcript-open",   payload),
  closeTranscriptWindow:  () => ipcRenderer.invoke("window:transcript-close"),
  notifyTranscriptWindow: (payload) => ipcRenderer.invoke("window:transcript-notify", payload),
  // Subscription used INSIDE the transcript window itself to receive
  // host-side notifications (e.g. "call ended — please close").
  onTranscriptHostEvent: (handler) => {
    const listener = (_evt, payload) => { try { handler(payload); } catch {} };
    ipcRenderer.on("transcript:host-event", listener);
    return () => ipcRenderer.removeListener("transcript:host-event", listener);
  },

  // System wake events (OS resume / session unlock / user-active).
  // Renderer subscribes and can e.g. re-verify its Twilio connection
  // because a long suspend tends to expire the token.
  onSystemWake: (handler) => {
    const listener = (_evt, payload) => { try { handler(payload); } catch {} };
    ipcRenderer.on("system:wake", listener);
    return () => ipcRenderer.removeListener("system:wake", listener);
  },

  // Hardware volume keys → answer / decline / hangup. Renderer toggles
  // capture on/off based on call state so the keys only get hijacked
  // when there's an actual call to control.
  setCallActive: (active) => ipcRenderer.invoke("phone:set-call-active", !!active),
  onVolumeKey: (handler) => {
    const listener = (_evt, payload) => { try { handler(payload); } catch {} };
    ipcRenderer.on("phone:volume-key", listener);
    return () => ipcRenderer.removeListener("phone:volume-key", listener);
  },

  // Auto-update: electron-updater pulls new installers from GitHub
  // Releases. The renderer shows progress + prompts the user to install.
  onUpdateState: (handler) => {
    const listener = (_evt, payload) => { try { handler(payload); } catch {} };
    ipcRenderer.on("app:update-state", listener);
    return () => ipcRenderer.removeListener("app:update-state", listener);
  },
  checkForUpdates:   () => ipcRenderer.invoke("app:check-for-updates"),
  installUpdateNow:  (at) => ipcRenderer.invoke("app:install-update-now", at),
  resumed:           () => ipcRenderer.invoke("app:resumed"),
  getUpdateState:    () => ipcRenderer.invoke("app:get-update-state"),

  // Messages and the calendar: the shop's web pages in views of their own beside
  // the phone (src/messages/controller.js). The window says where they go, which
  // of the two shows and which conversation to open; the controller says what
  // state they are in, what is unread, and "call this customer".
  messages: {
    start:         () => ipcRenderer.invoke("messages:start"),
    area:          (area) => ipcRenderer.invoke("messages:area", area),
    go:            (hash) => ipcRenderer.invoke("messages:go", hash),
    reload:        () => ipcRenderer.invoke("messages:reload"),
    signIn:        () => ipcRenderer.invoke("messages:sign-in"),
    signOut:       () => ipcRenderer.invoke("messages:sign-out"),
    badge:         (badge) => ipcRenderer.invoke("messages:badge", badge),
    notice:        (notice) => ipcRenderer.invoke("messages:notice", notice),
    onEvent: (handler) => {
      const listener = (_evt, payload) => { try { handler(payload); } catch (e) { console.error("[messages]", e); } };
      ipcRenderer.on("messages:event", listener);
      return () => ipcRenderer.removeListener("messages:event", listener);
    },
  },

  // The phone alone (a narrow window), or phone and Messages side by side.
  setPhoneOnly: (on) => ipcRenderer.invoke("window:phone-only", !!on),

  // Clipboard via main — bypasses sandboxed renderer permission errors.
  clipboardWrite:    (text) => ipcRenderer.invoke("app:clipboard-write", text),

  // Dev-only: bump version + commit + tag + push to trigger a release.
  // Returns { ok, jobId, version, tagName } when complete; renderer
  // subscribes to onPublishLog for live progress.
  publishUpdate:     (payload) => ipcRenderer.invoke("app:publish-update", payload),
  publishReadiness:  () => ipcRenderer.invoke("app:publish-readiness"),
  onPublishLog: (handler) => {
    const listener = (_evt, payload) => { try { handler(payload); } catch {} };
    ipcRenderer.on("app:publish-log", listener);
    return () => ipcRenderer.removeListener("app:publish-log", listener);
  },
});
