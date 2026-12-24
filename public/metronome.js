/**
 * AME-200 Studio Web — Precision Web Audio Metronome
 * - Sub-millisecond Web Audio API lookahead scheduler (zero setInterval drift)
 * - 4 synthesized studio sounds (Studio Click, Woodblock, Digital Beep, Hi-Hat)
 * - Time signatures, subdivisions (1x, 2x, 3x, 4x), Tap Tempo, visual beat LEDs
 * - Bidirectional BPM sync with AME-200 Preset / Global BPM
 */
(function () {
  "use strict";

  const MIN_BPM = 30;
  const MAX_BPM = 260;
  const LOOKAHEAD_MS = 25.0;
  const SCHEDULE_AHEAD_SEC = 0.1;

  const TIME_SIGNATURES = [
    { id: "4/4", beats: 4 },
    { id: "3/4", beats: 3 },
    { id: "2/4", beats: 2 },
    { id: "6/8", beats: 6 },
    { id: "5/4", beats: 5 },
    { id: "7/8", beats: 7 }
  ];

  const SUBDIVISIONS = [
    { id: 1, label: "1x", title: "Quarter" },
    { id: 2, label: "2x", title: "Eighths" },
    { id: 3, label: "3x", title: "Triplets" },
    { id: 4, label: "4x", title: "Sixteenths" }
  ];

  const SOUNDS = [
    { id: "click", label: "Studio Click" },
    { id: "wood", label: "Woodblock" },
    { id: "beep", label: "Digital Beep" },
    { id: "hat", label: "Hi-Hat" }
  ];

  function loadPref(key, fallback) {
    try {
      const v = localStorage.getItem(`ame200_metro_${key}`);
      return v !== null ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  }

  function savePref(key, val) {
    try {
      localStorage.setItem(`ame200_metro_${key}`, JSON.stringify(val));
    } catch {}
  }

  // State
  const state = {
    playing: false,
    bpm: Math.max(MIN_BPM, Math.min(MAX_BPM, Number(loadPref("bpm", 120)) || 120)),
    timeSig: loadPref("timeSig", "4/4"),
    beatsPerBar: 4,
    subdivision: Number(loadPref("subdivision", 1)) || 1,
    sound: loadPref("sound", "click"),
    volume: Math.max(0, Math.min(100, Number(loadPref("volume", 80)))),
    accentFirst: loadPref("accentFirst", true) !== false,
    syncPedal: loadPref("syncPedal", true) !== false,
    popoverOpen: false
  };

  const foundSig = TIME_SIGNATURES.find((t) => t.id === state.timeSig) || TIME_SIGNATURES[0];
  state.timeSig = foundSig.id;
  state.beatsPerBar = foundSig.beats;

  // Web Audio scheduling state
  let audioCtx = null;
  let noiseBuffer = null;
  let schedulerTimer = null;
  let rafId = null;
  let nextNoteTime = 0;
  let currentBeat = 0;
  let currentSub = 0;
  const visualQueue = [];
  let activeVisualBeat = -1;

  // Tap tempo timestamps
  let tapTimes = [];

  function ensureAudioContext() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
      // Pre-build 100ms white noise buffer for transient clicks / woodblock / hi-hat
      const sampleRate = audioCtx.sampleRate;
      const len = Math.floor(sampleRate * 0.12);
      noiseBuffer = audioCtx.createBuffer(1, len, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  // ============================================================================
  // 1. Synthesized Metronome Tick Generators
  // ============================================================================
  function scheduleTickSound(time, levelType) {
    // levelType: "accent" | "beat" | "sub"
    if (state.volume <= 0 || !audioCtx) return;
    const masterGainVal = (state.volume / 100) * (levelType === "accent" ? 1.0 : levelType === "beat" ? 0.72 : 0.36);

    const master = audioCtx.createGain();
    master.gain.setValueAtTime(masterGainVal, time);
    master.connect(audioCtx.destination);

    if (state.sound === "click") {
      // Crisp DAW studio click: pitched body + short highpass snap
      const osc = audioCtx.createOscillator();
      const env = audioCtx.createGain();
      osc.type = "triangle";
      const startFreq = levelType === "accent" ? 1550 : levelType === "beat" ? 1050 : 760;
      const endFreq = levelType === "accent" ? 950 : levelType === "beat" ? 640 : 480;
      osc.frequency.setValueAtTime(startFreq, time);
      osc.frequency.exponentialRampToValueAtTime(endFreq, time + 0.028);

      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(1.0, time + 0.0015);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.035);

      osc.connect(env);
      env.connect(master);
      osc.start(time);
      osc.stop(time + 0.04);

      // Transient snap
      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      const hp = audioCtx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(2500, time);
      const nEnv = audioCtx.createGain();
      nEnv.gain.setValueAtTime(0.45, time);
      nEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.006);
      noise.connect(hp);
      hp.connect(nEnv);
      nEnv.connect(master);
      noise.start(time);
      noise.stop(time + 0.008);
    } else if (state.sound === "wood") {
      // Resonant woodblock knock
      const osc = audioCtx.createOscillator();
      const env = audioCtx.createGain();
      osc.type = "sine";
      const freq = levelType === "accent" ? 1040 : levelType === "beat" ? 780 : 585;
      osc.frequency.setValueAtTime(freq * 1.12, time);
      osc.frequency.exponentialRampToValueAtTime(freq, time + 0.012);

      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(1.0, time + 0.002);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.055);

      osc.connect(env);
      env.connect(master);
      osc.start(time);
      osc.stop(time + 0.06);

      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      const bp = audioCtx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(freq * 1.8, time);
      bp.Q.setValueAtTime(6.0, time);
      const nEnv = audioCtx.createGain();
      nEnv.gain.setValueAtTime(0.6, time);
      nEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.018);
      noise.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(master);
      noise.start(time);
      noise.stop(time + 0.022);
    } else if (state.sound === "beep") {
      // Quartz digital metronome beep (A6 / A5 / E5)
      const osc = audioCtx.createOscillator();
      const env = audioCtx.createGain();
      osc.type = "sine";
      const freq = levelType === "accent" ? 1760 : levelType === "beat" ? 880 : 659.25;
      osc.frequency.setValueAtTime(freq, time);

      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(0.95, time + 0.002);
      env.gain.setValueAtTime(0.85, time + 0.025);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.06);

      osc.connect(env);
      env.connect(master);
      osc.start(time);
      osc.stop(time + 0.065);
    } else if (state.sound === "hat") {
      // Crisp hi-hat / drumstick chick
      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      const hp = audioCtx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(levelType === "accent" ? 5500 : 7500, time);
      const env = audioCtx.createGain();
      const dur = levelType === "accent" ? 0.075 : levelType === "beat" ? 0.042 : 0.024;
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(1.0, time + 0.0015);
      env.gain.exponentialRampToValueAtTime(0.001, time + dur);

      noise.connect(hp);
      hp.connect(env);
      env.connect(master);
      noise.start(time);
      noise.stop(time + dur + 0.005);
    }
  }

  // ============================================================================
  // 2. Lookahead Clock & Visual LED Sync
  // ============================================================================
  function advanceStep() {
    // In 6/8 or 7/8, BPM remains beat-pulse consistent with pedal BPM; each beat subdivides by state.subdivision
    const secondsPerBeat = 60.0 / state.bpm;
    const secondsPerSub = secondsPerBeat / state.subdivision;
    nextNoteTime += secondsPerSub;

    currentSub++;
    if (currentSub >= state.subdivision) {
      currentSub = 0;
      currentBeat = (currentBeat + 1) % state.beatsPerBar;
    }
  }

  function schedulerTick() {
    if (!state.playing || !audioCtx) return;
    while (nextNoteTime < audioCtx.currentTime + SCHEDULE_AHEAD_SEC) {
      let levelType = "sub";
      if (currentSub === 0) {
        levelType = state.accentFirst && currentBeat === 0 ? "accent" : "beat";
        visualQueue.push({
          time: nextNoteTime,
          beat: currentBeat,
          accent: levelType === "accent"
        });
      }
      scheduleTickSound(nextNoteTime, levelType);
      advanceStep();
    }
  }

  function renderVisualLoop() {
    if (!state.playing || !audioCtx) return;
    const now = audioCtx.currentTime;
    while (visualQueue.length > 0 && visualQueue[0].time <= now + 0.008) {
      const ev = visualQueue.shift();
      highlightBeatLed(ev.beat, ev.accent);
    }
    rafId = requestAnimationFrame(renderVisualLoop);
  }

  function startMetronome() {
    if (state.playing) return;
    const ctx = ensureAudioContext();
    state.playing = true;
    currentBeat = 0;
    currentSub = 0;
    visualQueue.length = 0;
    nextNoteTime = ctx.currentTime + 0.03;
    schedulerTick();
    schedulerTimer = setInterval(schedulerTick, LOOKAHEAD_MS);
    rafId = requestAnimationFrame(renderVisualLoop);
    updateUI();
  }

  function stopMetronome() {
    if (!state.playing) return;
    state.playing = false;
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    visualQueue.length = 0;
    activeVisualBeat = -1;
    clearBeatLeds();
    updateUI();
  }

  function toggleMetronome() {
    if (state.playing) stopMetronome();
    else startMetronome();
  }

  // ============================================================================
  // 3. BPM Update & Bidirectional AME-200 Sync
  // ============================================================================
  let ignoreNextDomMutation = false;

  function setBpm(newBpm, fromPedal = false) {
    const minAllowed = state.syncPedal ? 40 : MIN_BPM;
    const clamped = Math.max(minAllowed, Math.min(MAX_BPM, Math.round(Number(newBpm) || 120)));
    if (clamped === state.bpm && fromPedal) return;
    state.bpm = clamped;
    savePref("bpm", clamped);
    updateUI();

    if (!fromPedal && state.syncPedal && window.__ame200Bridge) {
      ignoreNextDomMutation = true;
      window.__ame200Bridge.setPedalBpm(clamped);
      setTimeout(() => {
        ignoreNextDomMutation = false;
      }, 120);
    }
  }

  function handleTapTempo() {
    const now = performance.now();
    if (tapTimes.length > 0 && now - tapTimes[tapTimes.length - 1] > 2400) {
      tapTimes = [];
    }
    tapTimes.push(now);
    if (tapTimes.length > 6) tapTimes.shift();

    // Play a gentle preview tick on first tap if stopped so audio unlocks on mobile
    if (!state.playing) {
      const ctx = ensureAudioContext();
      scheduleTickSound(ctx.currentTime + 0.005, "beat");
    }

    const tapBtn = document.getElementById("ame-metro-tap");
    if (tapBtn) {
      tapBtn.classList.add("flash");
      setTimeout(() => tapBtn.classList.remove("flash"), 140);
    }

    if (tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < tapTimes.length; i++) {
        sum += tapTimes[i] - tapTimes[i - 1];
      }
      const avgMs = sum / (tapTimes.length - 1);
      const tappedBpm = Math.round(60000 / avgMs);
      setBpm(tappedBpm, false);
    }
  }

  // ============================================================================
  // 4. DOM Construction & Event Wiring
  // ============================================================================
  let barEl = null;
  let popoverEl = null;

  function buildLedDotsHtml() {
    const dots = [];
    for (let i = 0; i < state.beatsPerBar; i++) {
      dots.push(`<span class="ame-metro-led ${i === 0 && state.accentFirst ? "is-first" : ""}" data-beat="${i}"></span>`);
    }
    return dots.join("");
  }

  function highlightBeatLed(beatIdx, isAccent) {
    activeVisualBeat = beatIdx;
    if (!barEl) return;
    const leds = barEl.querySelectorAll(".ame-metro-led");
    leds.forEach((el, idx) => {
      el.classList.toggle("active", idx === beatIdx);
      el.classList.toggle("accent", idx === beatIdx && isAccent);
    });
    if (popoverEl && state.popoverOpen) {
      const pLeds = popoverEl.querySelectorAll(".ame-metro-led-lg");
      pLeds.forEach((el, idx) => {
        el.classList.toggle("active", idx === beatIdx);
        el.classList.toggle("accent", idx === beatIdx && isAccent);
      });
    }
  }

  function clearBeatLeds() {
    if (barEl) {
      barEl.querySelectorAll(".ame-metro-led").forEach((el) => el.classList.remove("active", "accent"));
    }
    if (popoverEl) {
      popoverEl.querySelectorAll(".ame-metro-led-lg").forEach((el) => el.classList.remove("active", "accent"));
    }
  }

  function updateUI() {
    if (!barEl) return;
    const playBtn = barEl.querySelector("#ame-metro-play");
    const bpmText = barEl.querySelector("#ame-metro-bpm-label");
    const ledWrap = barEl.querySelector("#ame-metro-leds");

    playBtn.classList.toggle("playing", state.playing);
    playBtn.innerHTML = state.playing ? "&#9632;" : "&#9654;";
    playBtn.title = state.playing ? "Stop Metronome (Alt+M)" : "Start Metronome (Alt+M)";
    bpmText.textContent = `${state.bpm} BPM`;

    if (ledWrap.children.length !== state.beatsPerBar) {
      ledWrap.innerHTML = buildLedDotsHtml();
    }

    if (popoverEl && state.popoverOpen) {
      renderPopoverContents();
    }
  }

  function renderPopoverContents() {
    if (!popoverEl) return;
    const bigLeds = [];
    for (let i = 0; i < state.beatsPerBar; i++) {
      const isAct = state.playing && activeVisualBeat === i;
      const isAcc = isAct && i === 0 && state.accentFirst;
      bigLeds.push(
        `<div class="ame-metro-led-lg ${isAct ? "active" : ""} ${isAcc ? "accent" : ""}">${i + 1}</div>`
      );
    }

    popoverEl.innerHTML = `
      <div class="ame-mp-header">
        <div class="ame-mp-title">Studio Metronome</div>
        <div class="ame-mp-leds-row">${bigLeds.join("")}</div>
      </div>

      <div class="ame-mp-bpm-row">
        <button type="button" class="ame-mp-step" data-delta="-5">-5</button>
        <button type="button" class="ame-mp-step" data-delta="-1">-1</button>
        <div class="ame-mp-bpm-readout">
          <span class="ame-mp-bpm-num">${state.bpm}</span>
          <span class="ame-mp-bpm-unit">BPM</span>
        </div>
        <button type="button" class="ame-mp-step" data-delta="1">+1</button>
        <button type="button" class="ame-mp-step" data-delta="5">+5</button>
      </div>

      <input type="range" id="ame-mp-bpm-slider" class="ame-mp-slider" min="${state.syncPedal ? 40 : MIN_BPM}" max="${MAX_BPM}" value="${state.bpm}" />

      <div class="ame-mp-actions">
        <button type="button" id="ame-mp-play-big" class="ame-mp-play-btn ${state.playing ? "playing" : ""}">
          ${state.playing ? "&#9632; Stop" : "&#9654; Play"}
        </button>
        <button type="button" id="ame-mp-tap-big" class="ame-mp-tap-btn">TAP TEMPO</button>
      </div>

      <div class="ame-mp-section">
        <div class="ame-mp-label">Time Signature</div>
        <div class="ame-mp-pills">
          ${TIME_SIGNATURES.map(
            (t) =>
              `<button type="button" class="ame-mp-pill ${state.timeSig === t.id ? "active" : ""}" data-timesig="${t.id}">${t.id}</button>`
          ).join("")}
        </div>
      </div>

      <div class="ame-mp-section">
        <div class="ame-mp-label">Subdivision</div>
        <div class="ame-mp-pills">
          ${SUBDIVISIONS.map(
            (s) =>
              `<button type="button" class="ame-mp-pill ${state.subdivision === s.id ? "active" : ""}" data-sub="${s.id}" title="${s.title}">${s.label} <small>${s.title}</small></button>`
          ).join("")}
        </div>
      </div>

      <div class="ame-mp-section">
        <div class="ame-mp-label">Click Sound</div>
        <div class="ame-mp-pills">
          ${SOUNDS.map(
            (snd) =>
              `<button type="button" class="ame-mp-pill ${state.sound === snd.id ? "active" : ""}" data-sound="${snd.id}">${snd.label}</button>`
          ).join("")}
        </div>
      </div>

      <div class="ame-mp-section">
        <div class="ame-mp-label-row">
          <span>Volume</span>
          <span>${state.volume}%</span>
        </div>
        <input type="range" id="ame-mp-vol-slider" class="ame-mp-slider" min="0" max="100" value="${state.volume}" />
      </div>

      <div class="ame-mp-toggles">
        <label class="ame-mp-check">
          <input type="checkbox" id="ame-mp-accent" ${state.accentFirst ? "checked" : ""} />
          <span>Accent Beat 1</span>
        </label>
        <label class="ame-mp-check" title="Lock metronome BPM with AME-200 Preset / Global BPM">
          <input type="checkbox" id="ame-mp-sync" ${state.syncPedal ? "checked" : ""} />
          <span>Sync Pedal BPM</span>
        </label>
      </div>
    `;

    popoverEl.querySelectorAll(".ame-mp-step").forEach((btn) => {
      btn.addEventListener("click", () => setBpm(state.bpm + Number(btn.dataset.delta), false));
    });

    popoverEl.querySelector("#ame-mp-bpm-slider").addEventListener("input", (e) => {
      setBpm(Number(e.target.value), false);
    });

    popoverEl.querySelector("#ame-mp-play-big").addEventListener("click", toggleMetronome);
    popoverEl.querySelector("#ame-mp-tap-big").addEventListener("click", handleTapTempo);

    popoverEl.querySelectorAll("[data-timesig]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sig = TIME_SIGNATURES.find((x) => x.id === btn.dataset.timesig);
        if (!sig) return;
        state.timeSig = sig.id;
        state.beatsPerBar = sig.beats;
        currentBeat = 0;
        currentSub = 0;
        savePref("timeSig", sig.id);
        updateUI();
      });
    });

    popoverEl.querySelectorAll("[data-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subdivision = Number(btn.dataset.sub) || 1;
        currentSub = 0;
        savePref("subdivision", state.subdivision);
        updateUI();
      });
    });

    popoverEl.querySelectorAll("[data-sound]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sound = btn.dataset.sound;
        savePref("sound", state.sound);
        if (!state.playing) {
          const ctx = ensureAudioContext();
          scheduleTickSound(ctx.currentTime + 0.005, "accent");
        }
        updateUI();
      });
    });

    popoverEl.querySelector("#ame-mp-vol-slider").addEventListener("input", (e) => {
      state.volume = Number(e.target.value);
      savePref("volume", state.volume);
      const labelSpan = popoverEl.querySelector(".ame-mp-label-row span:last-child");
      if (labelSpan) labelSpan.textContent = `${state.volume}%`;
    });

    popoverEl.querySelector("#ame-mp-accent").addEventListener("change", (e) => {
      state.accentFirst = e.target.checked;
      savePref("accentFirst", state.accentFirst);
      barEl.querySelector("#ame-metro-leds").innerHTML = buildLedDotsHtml();
      updateUI();
    });

    popoverEl.querySelector("#ame-mp-sync").addEventListener("change", (e) => {
      state.syncPedal = e.target.checked;
      savePref("syncPedal", state.syncPedal);
      if (state.syncPedal) {
        const uiBpm = readVueBpmValue();
        if (uiBpm && (window.__ame200Bridge?.isUsbConnected() || uiBpm !== 40)) {
          setBpm(uiBpm, true);
        } else {
          setBpm(Math.max(40, state.bpm), false);
        }
      } else {
        updateUI();
      }
    });
  }

  function readVueBpmValue() {
    const el = document.querySelector(".bpm .bpm-value");
    if (!el) return null;
    const n = parseInt(el.textContent.trim(), 10);
    return Number.isFinite(n) && n >= 40 && n <= 260 ? n : null;
  }

  function attachPedalBpmObservers() {
    // 1. Hook web-bridge hardware/preset BPM stream
    if (window.__ame200Bridge?.onPedalBpmChange) {
      window.__ame200Bridge.onPedalBpmChange((pedalBpm) => {
        if (state.syncPedal) {
          setBpm(pedalBpm, true);
        }
      });
    }

    // 2. Watch Vue's .bpm-value text node so clicking Vue's +/- buttons syncs Metronome too
    const tryObserveBpmNode = () => {
      const bpmEl = document.querySelector(".bpm .bpm-value");
      if (!bpmEl) {
        setTimeout(tryObserveBpmNode, 400);
        return;
      }
      let lastSeen = bpmEl.textContent.trim();
      const obs = new MutationObserver(() => {
        const cur = bpmEl.textContent.trim();
        if (cur === lastSeen) return;
        lastSeen = cur;
        if (ignoreNextDomMutation || !state.syncPedal) return;
        const parsed = parseInt(cur, 10);
        if (Number.isFinite(parsed) && parsed >= 40 && parsed <= 260) {
          setBpm(parsed, true);
        }
      });
      obs.observe(bpmEl, { childList: true, characterData: true, subtree: true });
    };
    tryObserveBpmNode();
  }

  function togglePopover(force) {
    state.popoverOpen = typeof force === "boolean" ? force : !state.popoverOpen;
    if (popoverEl) {
      popoverEl.style.display = state.popoverOpen ? "block" : "none";
      if (state.popoverOpen) renderPopoverContents();
    }
  }

  function initMetronomeUI() {
    barEl = document.createElement("div");
    barEl.id = "ame-metro-bar";
    barEl.innerHTML = `
      <button type="button" id="ame-metro-play" class="ame-metro-play" title="Start Metronome (Alt+M)">&#9654;</button>
      <div id="ame-metro-leds" class="ame-metro-leds">${buildLedDotsHtml()}</div>
      <button type="button" id="ame-metro-open" class="ame-metro-open" title="Metronome Settings (Scroll wheel to adjust BPM)">
        <span id="ame-metro-bpm-label">${state.bpm} BPM</span>
        <span class="ame-metro-caret">&#9662;</span>
      </button>
      <button type="button" id="ame-metro-tap" class="ame-metro-tap" title="Tap Tempo">TAP</button>
    `;
    document.body.appendChild(barEl);

    popoverEl = document.createElement("div");
    popoverEl.id = "ame-metro-popover";
    popoverEl.style.display = "none";
    document.body.appendChild(popoverEl);

    barEl.querySelector("#ame-metro-play").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMetronome();
    });

    barEl.querySelector("#ame-metro-tap").addEventListener("click", (e) => {
      e.stopPropagation();
      handleTapTempo();
    });

    const openBtn = barEl.querySelector("#ame-metro-open");
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover();
    });

    // Mouse wheel over BPM pill adjusts tempo by +-1 BPM
    barEl.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        setBpm(state.bpm + (e.deltaY < 0 ? 1 : -1), false);
      },
      { passive: false }
    );

    popoverEl.addEventListener("click", (e) => e.stopPropagation());

    document.addEventListener("click", (e) => {
      if (state.popoverOpen && !popoverEl.contains(e.target) && !barEl.contains(e.target)) {
        togglePopover(false);
      }
    });

    // Alt+M keyboard shortcut to start/stop metronome hands-free
    window.addEventListener("keydown", (e) => {
      if (e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        toggleMetronome();
      }
    });

    attachPedalBpmObservers();
    updateUI();
  }

  // Expose minimal API for testing & external control
  window.__ame200Metronome = {
    start: startMetronome,
    stop: stopMetronome,
    toggle: toggleMetronome,
    setBpm: (b) => setBpm(b, false),
    getState: () => ({ ...state })
  };

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", initMetronomeUI);
  } else {
    initMetronomeUI();
  }
})();
