// src/renderer/sound.js
//
// Everything that is heard: which speaker the customer sounds in and how loud, which microphone they hear us through and
// how loud, what the phone rings with, where and how loud (owner, 2026-12-23: "the most important"). The settings of it
// and the two sliders on a call are wired here; app.js says when a call comes, starts and ends.
//
//   the microphone   Twilio hands us its stream (its AudioProcessor), we make it louder or quieter and hand it back. So
//                    the slider holds whatever microphone is chosen, also when it is changed during a call. Before that
//                    Chromium evens out quiet and loud speakers (autoGainControl) and takes away echo and noise.
//   the customer     Twilio plays them through <audio> players it makes itself and shows nowhere; each is caught when it
//                    starts to play, and gets the slider's loudness.
//   a call we make   from the press to the first ringing: assets/connecting.wav (his pick, 2026-12-26), so that the phone
//                    never seems stuck. When they pick up, they hear the shop's recording notice and Twilio still gives us
//                    ringing: the customer's players are silenced for its length and we play the same clip.
//   the ring         a file of the app (assets/ringtones, scripts/draw-ringtones.js) in a player of our own. It must sound
//                    whatever happens: a speaker that is gone means the one Windows uses.
//
// A chosen device that is unplugged stays chosen: Windows' own is used until it is back.
"use strict";

window.Sound = (function () {
  const $ = (id) => document.getElementById(id);
  const TONES = [
    ["desk", "Desk phone"], ["marimba", "Marimba"], ["soviet", "Soviet telephone"], ["rotary", "Old rotary phone"], ["korobeiniki", "Korobeiniki (Tetris)"], ["birch", "Birch tree"],
    ["shchedryk", "Shchedryk"], ["elise", "Für Elise"], ["mobile", "First mobile"], ["crystal", "Crystal"], ["harp", "Harp"], ["evening", "Evening piano"],
  ];
  const BEFORE = { "classic-bell": "desk", "old-phone": "desk", "urgent-pulse": "desk", "magic-chime": "crystal" }; // the rings up to 1.1.0
  const VOICE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const MIC = { min: 0.2, max: 3 };
  const SPEECH_DB = -20; // how loud a voice should leave this PC: clear on any phone, with room for a louder word
  const DEVICES = { mic: ["audioinput", "micDevice"], speaker: ["audiooutput", "speakerDevice"], ringer: ["audiooutput", "ringerDevice"] };

  let prefs = { ringtoneId: "marimba", ringerVolume: 1, speakerVolume: 1, micGain: 1 };
  for (const [, key] of Object.values(DEVICES)) prefs[key + "Id"] = prefs[key + "Label"] = "";
  let save = () => {}, say = () => {}, onCall = () => false;
  let phone = null; // Twilio.Device
  let all = []; // what Windows has: { kind, deviceId, label }

  const within = (v, min, max, or) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
  const db = (power) => 10 * Math.log10(Math.max(power, 1e-10));
  const soon = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("no answer")), ms))]);

  // ── the devices ──
  // By its number, or by its name: a headset in another socket of the PC has a new number.
  function chosen(what) {
    const [kind, key] = DEVICES[what], real = all.filter((d) => d.kind === kind);
    return real.find((d) => d.deviceId === prefs[key + "Id"]) || (prefs[key + "Label"] && real.find((d) => d.label === prefs[key + "Label"])) || null;
  }
  const plain = (label) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, ""); // without the maker's numbers
  async function look() {
    const found = await navigator.mediaDevices.enumerateDevices();
    const isRole = (d) => d.deviceId === "default" || d.deviceId === "communications";
    all = found.filter((d) => !isRole(d));
    for (const [what, select] of [["mic", "selectMicrophone"], ["speaker", "selectSpeaker"], ["ringer", "selectRinger"]]) {
      const [kind, key] = DEVICES[what], el = $(select), here = chosen(what), id = prefs[key + "Id"];
      const usual = plain((found.find((d) => d.kind === kind && d.deviceId === "default")?.label || "").replace(/^[^-]{1,20} - /, ""));
      const rows = [["", `As Windows${usual ? `: ${usual}` : ""}`], ...all.filter((d) => d.kind === kind).map((d, i) => [d.deviceId, plain(d.label) || `Device ${i + 1}`])];
      if (id && !here) rows.push([id, `${plain(prefs[key + "Label"]) || "The one you chose"} (not connected)`]);
      el.replaceChildren(...rows.map(([v, words]) => new Option(words, v)));
      el.value = here ? here.deviceId : id;
      if (here && here.label !== prefs[key + "Label"]) save({ [key + "Label"]: (prefs[key + "Label"] = here.label) });
    }
  }
  async function sendTo(player, what) {
    const id = chosen(what)?.deviceId || "";
    try {
      if (player.sinkId !== id) await soon(player.setSinkId(id), 1500);
    } catch (e) {
      console.warn(`[sound] ${what} is not there, Windows' own instead:`, e.message);
      await soon(player.setSinkId(""), 1500).catch(() => {});
    }
  }
  // Twilio learns of the devices a moment after it starts.
  async function patiently(what, act) {
    for (let n = 0; ; n++) {
      try {
        return await act();
      } catch (e) {
        if (n === 3) return void console.warn(`[sound] ${what}:`, e.message);
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  const useMic = () => patiently("microphone", async () => {
    const a = phone?.audio, id = chosen("mic")?.deviceId;
    if (!a?.setInputDevice) return;
    if (id) await a.setInputDevice(id);
    else if (onCall()) await a.setInputDevice("default"); // on a call it can only be changed for another, not let go
    else await a.unsetInputDevice();
  });
  const useSpeaker = () => patiently("speaker", async () => phone?.audio?.speakerDevices?.set(chosen("speaker")?.deviceId || "default"));

  // ── the microphone, louder or quieter ──
  const REACH = 4; // the curve below is read up to here
  const curve = Float32Array.from({ length: 8193 }, (_, i) => {
    const x = (i / 4096 - 1) * REACH, a = Math.abs(x); // straight up to 0.7, then bent: a shout is rounded, not torn
    return Math.sign(x) * (a <= 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
  });
  let ctx = null;
  async function room() {
    if (!ctx || ctx.state === "closed") {
      ctx = new AudioContext({ latencyHint: "interactive" });
      ctx.onstatechange = () => ctx.state !== "running" && ctx.state !== "closed" && ctx.resume().catch(() => {});
    }
    if (ctx.state !== "running") await soon(ctx.resume(), 1500);
    return ctx;
  }
  const chains = new Map(); // the stream that goes out → what makes it
  async function through(stream) {
    const c = await room();
    const nodes = [c.createMediaStreamSource(stream), c.createGain(), c.createWaveShaper(), c.createAnalyser(), c.createMediaStreamDestination()];
    const [src, gain, bend, meter, out] = nodes;
    gain.gain.value = prefs.micGain / REACH;
    bend.curve = curve;
    out.channelCount = 1;
    src.connect(gain).connect(bend).connect(out);
    bend.connect(meter);
    chains.set(out.stream, { gain, meter, stop: () => nodes.forEach((n) => n.disconnect()) });
    return out.stream;
  }
  const letGo = (stream) => { chains.get(stream)?.stop(); chains.delete(stream); };
  const processor = {
    async createProcessedStream(stream) {
      try {
        return await through(stream);
      } catch (e) {
        console.warn("[sound] the microphone goes out as it is:", e.message); // heard at its own level is better than not heard
        return stream;
      }
    },
    async destroyProcessedStream(stream) { letGo(stream); },
  };
  function setMic(v) {
    prefs.micGain = within(v, MIC.min, MIC.max, 1);
    for (const { gain } of chains.values()) gain.gain.setTargetAtTime(prefs.micGain / REACH, ctx.currentTime, 0.03);
  }
  const openMic = () => {
    const id = chosen("mic")?.deviceId;
    return navigator.mediaDevices.getUserMedia({ audio: { ...VOICE, ...(id ? { deviceId: { exact: id } } : {}) } });
  };

  // ── the customer's voice ──
  const ours = new WeakSet(), theirs = new Set();
  const play = HTMLAudioElement.prototype.play;
  HTMLAudioElement.prototype.play = function () {
    if (!ours.has(this)) {
      theirs.add(this);
      this.volume = theirVolume();
    }
    return play.call(this);
  };
  let aside = false; // the notice is playing: Twilio's ringing under it is not heard
  const theirVolume = () => (aside ? 0 : prefs.speakerVolume);
  function setVoice(v) {
    prefs.speakerVolume = within(v, 0, 1, 1);
    for (const p of theirs) {
      if (p.srcObject?.getTracks().every((t) => t.readyState === "ended")) theirs.delete(p); // a call that is over
      else p.volume = theirVolume();
    }
    for (const p of [dialling, clip]) p.volume = prefs.speakerVolume;
  }
  const player = () => { const p = new Audio(); ours.add(p); return p; };

  // ── a call we make ──
  const dialling = player(), clip = player();
  dialling.preload = "auto";
  dialling.src = "../../assets/connecting.wav";
  let making = 0; // one number per sound asked for: a player that was slow to start is not heard after its time
  function connecting() {
    const mine = ++making;
    dialling.currentTime = 0;
    dialling.volume = prefs.speakerVolume;
    sendTo(dialling, "speaker").then(() => mine === making && dialling.play()).catch((e) => console.warn("[sound] connecting:", e.message));
  }
  function ownSoundsOff() {
    making++;
    dialling.pause();
    clip.pause();
    aside = false;
    setVoice(prefs.speakerVolume);
  }
  const fetchNotice = (url) => { if (url && clip.src !== url) { clip.preload = "auto"; clip.src = url; } };
  /** They picked up and hear the notice: we hear it too. Comes back when it is over (`ms`, when there is no clip to play). */
  async function notice(url, ms) {
    ownSoundsOff();
    const mine = making, till = Date.now() + ms;
    try {
      if (!url) throw new Error("no recording of it yet");
      fetchNotice(url);
      clip.currentTime = 0;
      clip.volume = prefs.speakerVolume;
      await sendTo(clip, "speaker");
      if (mine !== making) return;
      aside = true;
      setVoice(prefs.speakerVolume);
      await soon(clip.play(), 1500);
      const left = Math.max(300, ms - clip.currentTime * 1000);
      await Promise.race([new Promise((r) => clip.addEventListener("ended", r, { once: true })), new Promise((r) => setTimeout(r, left + 400))]);
    } catch (e) {
      if (mine !== making) return;
      console.warn("[sound] the notice:", e.message); // the ringing goes on, and the screen says what is happening
      ownSoundsOff();
      await new Promise((r) => setTimeout(r, Math.max(0, till - Date.now())));
      return;
    }
    if (mine === making) ownSoundsOff();
  }

  // ── the ring ──
  const bell = player();
  let ringing = 0;
  const toneFile = (id) => `../../assets/ringtones/${id}.wav`;
  async function sound(p, what, volume) {
    p.volume = volume;
    await sendTo(p, what);
    return p.play();
  }
  async function ring(tone = prefs.ringtoneId) {
    const mine = ++ringing;
    if (!bell.src.endsWith(`/${tone}.wav`)) bell.src = toneFile(tone);
    bell.loop = true;
    bell.currentTime = 0;
    bell.volume = prefs.ringerVolume;
    await sendTo(bell, "ringer");
    if (mine !== ringing) return;
    try {
      await bell.play();
    } catch (e) {
      if (mine !== ringing) return; // answered before it began
      console.warn("[sound] ring:", e.message);
      await bell.setSinkId("").catch(() => {});
      if (mine === ringing) bell.play().catch((err) => console.error("[sound] the ring can't be played:", err.message));
    }
  }
  function stopRing() {
    ringing++;
    bell.pause();
  }

  // ── Settings: choose a ring ──
  let listening = "", listenEnds = 0;
  function drawTones() {
    for (const row of $("ringtoneList").children) {
      const id = row.dataset.tone;
      row.classList.toggle("selected", id === prefs.ringtoneId);
      row.querySelector("input").checked = id === prefs.ringtoneId;
      const b = row.querySelector("button");
      b.innerHTML = window.icon(listening === id ? "pause" : "play");
      b.title = b.ariaLabel = `${listening === id ? "Stop" : "Listen to"} ${row.dataset.name}`;
    }
  }
  // The player is the real ring's: a call that comes takes it over (forget), and nothing here may stop it then.
  function forget() {
    clearTimeout(listenEnds);
    listening = "";
    drawTones();
  }
  function hush() {
    if (listening) stopRing();
    forget();
  }
  function listen(id) {
    if (onCall()) return;
    const again = listening === id;
    hush();
    if (again) return;
    listening = id;
    drawTones();
    ring(id);
    listenEnds = setTimeout(hush, 9000);
  }

  // ── Settings: how loud am I ──
  // The bar moves while Settings are open: it shows what the customer gets, the slider included.
  let eye = null, open = false;
  async function watch(on) {
    if (!on) {
      if (eye) { cancelAnimationFrame(eye.frame); eye.raw?.getTracks().forEach((t) => t.stop()); letGo(eye.stream); }
      eye = null;
      $("micMeter").style.setProperty("--level", 0);
      return;
    }
    await watch(false);
    const mine = (eye = { raw: null, stream: null, frame: 0 });
    try {
      const raw = await openMic();
      if (eye !== mine) return raw.getTracks().forEach((t) => t.stop());
      mine.raw = raw;
      mine.stream = await through(raw);
      if (eye !== mine) return letGo(mine.stream);
      $("micMeter").classList.remove("off");
      const { meter } = chains.get(mine.stream), wave = new Float32Array(meter.fftSize);
      let shown = 0;
      (function draw() {
        meter.getFloatTimeDomainData(wave);
        const now = within((db(wave.reduce((s, v) => s + v * v, 0) / wave.length) + 60) / 60, 0, 1, 0);
        shown = Math.max(now, shown - 0.012);
        $("micMeter").style.setProperty("--level", shown.toFixed(3));
        mine.frame = requestAnimationFrame(draw);
      })();
    } catch (e) {
      if (eye !== mine) return;
      eye = null;
      $("micMeter").classList.add("off");
      micSays(`This microphone doesn't open: ${e.message}`);
    }
  }
  const micSays = (words) => { $("micSays").textContent = words; };

  // "Check": four seconds of the person's own voice. It sets the slider so that they leave this PC at SPEECH_DB, and
  // plays them back in the customer's speaker, as the customer hears them.
  let checking = false;
  async function check() {
    if (checking || onCall()) return onCall() && say("Check the microphone when the call is over.", "info");
    checking = true;
    $("btnCheckMic").disabled = true;
    let raw = null, stream = null;
    try {
      raw = await openMic();
      const c = await room();
      const src = c.createMediaStreamSource(raw), ear = c.createAnalyser(), rec = new MediaRecorder(raw), parts = [];
      src.connect(ear);
      rec.ondataavailable = (e) => parts.push(e.data);
      const done = new Promise((r) => (rec.onstop = r));
      rec.start();
      const wave = new Float32Array(ear.fftSize), heard = [], end = Date.now() + 4000;
      while (Date.now() < end) {
        micSays(`Say something, as you speak to a customer… ${Math.ceil((end - Date.now()) / 1000)}`);
        await new Promise((r) => setTimeout(r, 50));
        ear.getFloatTimeDomainData(wave);
        heard.push(wave.reduce((s, v) => s + v * v, 0) / wave.length);
      }
      rec.stop();
      await done;
      src.disconnect();
      raw.getTracks().forEach((t) => t.stop());
      const top = db(Math.max(...heard)), speech = heard.filter((p) => db(p) > Math.max(-52, top - 18));
      if (speech.length < 10) return void micSays("I heard nothing. Is this the right microphone, and is it not muted?");
      const level = db(speech.reduce((s, p) => s + p, 0) / speech.length);
      const want = 10 ** ((SPEECH_DB - level) / 20);
      micSlider(Math.round(within(want, MIC.min, MIC.max, 1) * 20) / 20);
      micSays(want > MIC.max * 1.15 ? "Very quiet, even at the highest level. Come closer, or raise this microphone in Windows." : "Set. This is how they hear you:");
      // played as it goes out: the same slider, the same rounding
      const tape = await c.decodeAudioData(await new Blob(parts).arrayBuffer()), from = c.createBufferSource(), to = c.createMediaStreamDestination(), p = player();
      from.buffer = tape;
      from.connect(to);
      stream = await through(to.stream);
      p.srcObject = stream;
      from.start();
      await sound(p, "speaker", prefs.speakerVolume);
      await new Promise((r) => { from.onended = r; });
      p.pause();
      if (want <= MIC.max * 1.15) micSays(`Set to ${percent(prefs.micGain)}. Move the slider if you want to be louder or quieter.`);
    } catch (e) {
      micSays(`The microphone doesn't open: ${e.message}`);
    } finally {
      raw?.getTracks().forEach((t) => t.stop());
      if (stream) letGo(stream);
      checking = false;
      $("btnCheckMic").disabled = false;
    }
  }

  // ── the sliders: in Settings, and two of them on the call ──
  const percent = (v) => `${Math.round(v * 100)}%`;
  function slider(ids, key, set) {
    let t = 0;
    const draw = () => { for (const [range, words] of ids) { $(range).value = prefs[key]; $(words).textContent = percent(prefs[key]); } };
    const move = (v) => {
      set(v);
      draw();
      clearTimeout(t);
      t = setTimeout(() => save({ [key]: prefs[key] }), 250);
    };
    for (const [range] of ids) $(range).addEventListener("input", (e) => move(Number(e.target.value)));
    return { move, draw };
  }
  const mic = slider([["micGainSlider", "micGainValue"], ["micGainSliderInline", "micGainValueInline"]], "micGain", setMic);
  const voice = slider([["speakerVolumeSlider", "speakerVolumeValue"], ["speakerVolSliderInline", "speakerVolValueInline"]], "speakerVolume", setVoice);
  const loud = slider([["ringerVolumeSlider", "ringerVolumeValue"]], "ringerVolume", (v) => { prefs.ringerVolume = bell.volume = within(v, 0, 1, 1); });
  const micSlider = (v) => mic.move(v);

  function wire() {
    for (const [what, select, use] of [["mic", "selectMicrophone", useMic], ["speaker", "selectSpeaker", useSpeaker], ["ringer", "selectRinger", async () => {}]]) {
      $(select).addEventListener("change", async (e) => {
        const [, key] = DEVICES[what], id = e.target.value;
        const picked = { [key + "Id"]: id, [key + "Label"]: all.find((d) => d.deviceId === id)?.label || "" };
        Object.assign(prefs, picked);
        save(picked);
        await use();
        if (what === "mic" && eye) watch(true);
        if (what === "ringer" && listening) sendTo(bell, "ringer");
      });
    }
    $("ringtoneList").replaceChildren(...TONES.map(([id, name]) => {
      const row = document.createElement("label");
      row.className = "tone";
      row.dataset.tone = id;
      row.dataset.name = name;
      row.innerHTML = `<input type="radio" name="ringtone"><span>${name}</span><button type="button" class="row-btn"></button>`;
      row.querySelector("input").addEventListener("change", () => { prefs.ringtoneId = id; save({ ringtoneId: id }); if (listening !== id) listen(id); drawTones(); });
      row.querySelector("button").addEventListener("click", (e) => { e.preventDefault(); listen(id); });
      return row;
    }));
    const sample = player();
    $("btnTestSpeaker").addEventListener("click", () => {
      sample.src = toneFile("crystal");
      sound(sample, "speaker", prefs.speakerVolume).catch((e) => say(`It can't play there: ${e.message}`, "error"));
      clearTimeout(sample.ends);
      sample.ends = setTimeout(() => sample.pause(), 1600);
    });
    $("btnCheckMic").addEventListener("click", check);
    $("btnCallSound").addEventListener("click", () => { window.PhoneApp?.show("settings"); $("soundTop").scrollIntoView(); });
    navigator.mediaDevices.addEventListener("devicechange", () => refresh().catch((e) => console.warn("[sound]", e.message)));
    document.addEventListener("visibilitychange", () => watch(open && !document.hidden));
  }

  async function refresh() {
    await look();
    await Promise.all([useMic(), useSpeaker()]);
  }

  return {
    /** Once, at the start: what was chosen, and where to keep it. */
    init({ saved = {}, save: keep, say: tell, onCall: busy }) {
      save = keep;
      say = tell;
      onCall = busy;
      for (const key of Object.keys(prefs)) if (typeof saved[key] === typeof prefs[key]) prefs[key] = saved[key];
      prefs.ringtoneId = BEFORE[prefs.ringtoneId] || (TONES.some(([id]) => id === prefs.ringtoneId) ? prefs.ringtoneId : "marimba");
      prefs.micGain = within(prefs.micGain, MIC.min, MIC.max, 1);
      wire();
      for (const s of [mic, voice, loud]) s.draw();
      loud.draw();
      bell.preload = "auto";
      bell.src = toneFile(prefs.ringtoneId);
      drawTones();
      look().catch((e) => console.warn("[sound] devices:", e.message));
    },
    /** Every new Twilio.Device (the first, and each reconnection). */
    async attach(device) {
      phone = device;
      await patiently("processing", async () => {
        const a = device.audio;
        if (!a?.addProcessor) return;
        await a.setAudioConstraints(VOICE);
        await a.addProcessor(processor);
      });
      await refresh();
    },
    ring() {
      forget();
      ring().catch((e) => console.error("[sound] ring:", e.message));
    },
    stopRing,
    connecting,
    ownSoundsOff,
    fetchNotice,
    notice,
    nowPlaying: () => (!dialling.paused ? "connecting" : !clip.paused ? "notice" : ""), // npm run check
    /** The call is over: a microphone borrowed for it is let go. */
    callEnded() {
      ownSoundsOff();
      if (!chosen("mic")) useMic();
    },
    /** Settings are open: the microphone's bar moves. */
    settingsShown(yes) {
      if (yes === open) return;
      open = yes;
      if (!yes) { hush(); micSays(""); }
      watch(yes && !document.hidden);
    },
    micId: () => chosen("mic")?.deviceId || "",
    voice: VOICE,
  };
})();
