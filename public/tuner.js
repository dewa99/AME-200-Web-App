/**
 * AME-200 Studio Web — Chromatic & Strobe Guitar / Bass Tuner
 * - Dual visual gauge: 27-segment precision Cents Arc Needle + Phase-Locked Strobe Ribbon
 * - 3 audio modes:
 *     1) Browser Mic / USB Audio (Web Audio API + McLeod Pitch Method NSDF)
 *     2) Wireless Host PC / AME-200 USB Audio (via server.js WebSocket bridge — works over plain HTTP Wi-Fi on iPad/Phone!)
 *     3) Calibrated Reference Tone Synth (plucked / sustained guitar string tones)
 * - 10 guitar & bass tuning presets, A4 calibration (430–450 Hz, synced with AME-200 hardware setting),
 *   inline view for Modern/Stage UI Tuner tab + top-bar quick pill & modal for Classic UI / quick overlay.
 */
(function () {
  "use strict";

  const NOTE_NAMES_SHARP = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const NOTE_NAMES_FLAT = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];

  const TUNING_PRESETS = [
    {
      id: "standard",
      name: "Guitar Standard (E A D G B E)",
      useFlats: false,
      strings: [
        { num: 6, label: "E2", midi: 40 },
        { num: 5, label: "A2", midi: 45 },
        { num: 4, label: "D3", midi: 50 },
        { num: 3, label: "G3", midi: 55 },
        { num: 2, label: "B3", midi: 59 },
        { num: 1, label: "E4", midi: 64 }
      ]
    },
    {
      id: "drop_d",
      name: "Drop D (D A D G B E)",
      useFlats: false,
      strings: [
        { num: 6, label: "D2", midi: 38 },
        { num: 5, label: "A2", midi: 45 },
        { num: 4, label: "D3", midi: 50 },
        { num: 3, label: "G3", midi: 55 },
        { num: 2, label: "B3", midi: 59 },
        { num: 1, label: "E4", midi: 64 }
      ]
    },
    {
      id: "eb_standard",
      name: "E♭ Half-Step Down (E♭ A♭ D♭ G♭ B♭ E♭)",
      useFlats: true,
      strings: [
        { num: 6, label: "E♭2", midi: 39 },
        { num: 5, label: "A♭2", midi: 44 },
        { num: 4, label: "D♭3", midi: 49 },
        { num: 3, label: "G♭3", midi: 54 },
        { num: 2, label: "B♭3", midi: 58 },
        { num: 1, label: "E♭4", midi: 63 }
      ]
    },
    {
      id: "d_standard",
      name: "D Standard (D G C F A D)",
      useFlats: false,
      strings: [
        { num: 6, label: "D2", midi: 38 },
        { num: 5, label: "G2", midi: 43 },
        { num: 4, label: "C3", midi: 48 },
        { num: 3, label: "F3", midi: 53 },
        { num: 2, label: "A3", midi: 57 },
        { num: 1, label: "D4", midi: 62 }
      ]
    },
    {
      id: "drop_c",
      name: "Drop C (C G C F A D)",
      useFlats: false,
      strings: [
        { num: 6, label: "C2", midi: 36 },
        { num: 5, label: "G2", midi: 43 },
        { num: 4, label: "C3", midi: 48 },
        { num: 3, label: "F3", midi: 53 },
        { num: 2, label: "A3", midi: 57 },
        { num: 1, label: "D4", midi: 62 }
      ]
    },
    {
      id: "open_g",
      name: "Open G (D G D G B D)",
      useFlats: false,
      strings: [
        { num: 6, label: "D2", midi: 38 },
        { num: 5, label: "G2", midi: 43 },
        { num: 4, label: "D3", midi: 50 },
        { num: 3, label: "G3", midi: 55 },
        { num: 2, label: "B3", midi: 59 },
        { num: 1, label: "D4", midi: 62 }
      ]
    },
    {
      id: "dadgad",
      name: "DADGAD (D A D G A D)",
      useFlats: false,
      strings: [
        { num: 6, label: "D2", midi: 38 },
        { num: 5, label: "A2", midi: 45 },
        { num: 4, label: "D3", midi: 50 },
        { num: 3, label: "G3", midi: 55 },
        { num: 2, label: "A3", midi: 57 },
        { num: 1, label: "D4", midi: 62 }
      ]
    },
    {
      id: "guitar_7",
      name: "7-String Standard (B E A D G B E)",
      useFlats: false,
      strings: [
        { num: 7, label: "B1", midi: 35 },
        { num: 6, label: "E2", midi: 40 },
        { num: 5, label: "A2", midi: 45 },
        { num: 4, label: "D3", midi: 50 },
        { num: 3, label: "G3", midi: 55 },
        { num: 2, label: "B3", midi: 59 },
        { num: 1, label: "E4", midi: 64 }
      ]
    },
    {
      id: "bass_4",
      name: "Bass 4-String (E A D G)",
      useFlats: false,
      strings: [
        { num: 4, label: "E1", midi: 28 },
        { num: 3, label: "A1", midi: 33 },
        { num: 2, label: "D2", midi: 38 },
        { num: 1, label: "G2", midi: 43 }
      ]
    },
    {
      id: "bass_5",
      name: "Bass 5-String (B E A D G)",
      useFlats: false,
      strings: [
        { num: 5, label: "B0", midi: 23 },
        { num: 4, label: "E1", midi: 28 },
        { num: 3, label: "A1", midi: 33 },
        { num: 2, label: "D2", midi: 38 },
        { num: 1, label: "G2", midi: 43 }
      ]
    }
  ];

  function loadPref(key, fallback) {
    try {
      const raw = localStorage.getItem(`ame200_tuner_${key}`);
      return raw !== null ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function savePref(key, val) {
    try {
      localStorage.setItem(`ame200_tuner_${key}`, JSON.stringify(val));
    } catch {}
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const canBrowserMic = () =>
    typeof navigator !== "undefined" &&
    !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");

  const defaultSourceMode = canBrowserMic() ? "browser" : "host";

  const state = {
    a4: Math.max(430, Math.min(450, Number(loadPref("a4", 440)) || 440)),
    pedalTunerVolume: null, // null until read from hardware (0 = Mute, 1..100 = Output Vol)
    tuningId: loadPref("tuningId", "standard"),
    chromaticMode: loadPref("chromaticMode", false) === true,
    lockedStringIdx: -1, // -1 = auto string / chromatic
    tunedMidis: new Set(),

    // Audio Input Engine: "browser" | "host"
    inputSource: loadPref("inputSource", defaultSourceMode),
    listening: false,
    statusMsg: "",
    errorMsg: "",

    // Device Lists
    browserDevices: [],
    selectedBrowserDeviceId: loadPref("browserDeviceId", ""),
    hostDevices: [],
    selectedHostDeviceIndex: Number(loadPref("hostDeviceIndex", -1)),
    activeInputLabel: "",

    // Reference Tone Synth
    refPlayingMidi: null,
    refSustain: loadPref("refSustain", false) === true,

    // Live Pitch Detection State
    activeSignal: false,
    detectedFreq: 0,
    targetFreq: 0,
    noteName: "—",
    octave: "",
    cents: 0,
    rms: 0,
    inTuneHoldFrames: 0,
    matchedStringIdx: -1,

    // Modal state
    modalOpen: false
  };

  if (!TUNING_PRESETS.some((p) => p.id === state.tuningId)) {
    state.tuningId = "standard";
  }
  if (state.inputSource === "browser" && !canBrowserMic()) {
    state.inputSource = "host";
  }

  function getActivePreset() {
    return TUNING_PRESETS.find((p) => p.id === state.tuningId) || TUNING_PRESETS[0];
  }

  function midiToFreq(midi, a4 = state.a4) {
    return a4 * Math.pow(2, (midi - 69) / 12);
  }

  function freqToMidiFloat(freq, a4 = state.a4) {
    return 69 + 12 * Math.log2(freq / a4);
  }

  function midiToNoteParts(midiInt, useFlats = false) {
    const names = useFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
    const mod = ((midiInt % 12) + 12) % 12;
    const oct = Math.floor(midiInt / 12) - 1;
    return { name: names[mod], octave: String(oct) };
  }

  // ==========================================================================
  // 1. Pitch Smoothing & Note/String Mapping
  // ==========================================================================
  const midiHistory = [];
  let smoothedMidi = null;
  let lastValidPitchAt = 0;
  let strobePhase = 0;
  let lastRafTs = 0;
  let gaugeRafId = null;

  function medianOf(arr) {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  function ingestDetectedFrame(freq, rms, confidence = 1) {
    state.rms = Math.max(0, Math.min(1, Number(rms) || 0));
    const now = performance.now();

    if (freq >= 27 && freq <= 1400 && confidence >= 0.52 && state.rms >= 0.0011) {
      const rawMidi = freqToMidiFloat(freq);
      if (midiHistory.length > 0 && Math.abs(rawMidi - midiHistory[midiHistory.length - 1]) > 1.8) {
        midiHistory.length = 0;
      }
      midiHistory.push(rawMidi);
      if (midiHistory.length > 5) midiHistory.shift();

      const medMidi = medianOf(midiHistory);
      if (smoothedMidi === null || Math.abs(medMidi - smoothedMidi) > 1.5) {
        smoothedMidi = medMidi;
      } else {
        smoothedMidi += (medMidi - smoothedMidi) * 0.3;
      }

      lastValidPitchAt = now;
      applySmoothedMidi(smoothedMidi);
    } else if (state.refPlayingMidi !== null && !state.listening) {
      applySmoothedMidi(state.refPlayingMidi);
    } else if (now - lastValidPitchAt > 680) {
      if (state.activeSignal) {
        clearLiveReadout();
      } else {
        updateMeterDomOnly();
      }
    }
  }

  function applySmoothedMidi(midiFloat) {
    const preset = getActivePreset();
    const smoothedFreq = midiToFreq(midiFloat);
    let targetMidi = Math.round(midiFloat);
    let matchedIdx = -1;

    if (!state.chromaticMode && preset.strings.length > 0) {
      if (state.lockedStringIdx >= 0 && state.lockedStringIdx < preset.strings.length) {
        matchedIdx = state.lockedStringIdx;
        targetMidi = preset.strings[matchedIdx].midi;
      } else {
        // Find closest guitar/bass string if within +-3.5 semitones, else chromatic fallback
        let bestDist = Infinity;
        let bestIdx = -1;
        preset.strings.forEach((s, idx) => {
          const dist = Math.abs(midiFloat - s.midi);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = idx;
          }
        });
        if (bestIdx !== -1 && bestDist <= 2.6) {
          matchedIdx = bestIdx;
          targetMidi = preset.strings[bestIdx].midi;
        }
      }
    }

    const rawCents = (midiFloat - targetMidi) * 100;
    const clampedCents = Math.max(-50, Math.min(50, rawCents));
    const parts = midiToNoteParts(targetMidi, preset.useFlats);

    state.activeSignal = true;
    state.detectedFreq = smoothedFreq;
    state.targetFreq = midiToFreq(targetMidi);
    state.noteName = parts.name;
    state.octave = parts.octave;
    state.cents = clampedCents;
    state.matchedStringIdx = matchedIdx;

    if (Math.abs(rawCents) <= 2.5) {
      state.inTuneHoldFrames++;
      if (state.inTuneHoldFrames >= 8 && matchedIdx >= 0) {
        const sMidi = preset.strings[matchedIdx].midi;
        if (!state.tunedMidis.has(sMidi)) {
          state.tunedMidis.add(sMidi);
          refreshStringCardsDom();
        }
      }
    } else {
      state.inTuneHoldFrames = 0;
    }

    updateMeterDomOnly();
    updatePillDom();
  }

  function clearLiveReadout() {
    state.activeSignal = false;
    state.detectedFreq = 0;
    state.targetFreq = 0;
    state.noteName = "—";
    state.octave = "";
    state.cents = 0;
    state.inTuneHoldFrames = 0;
    state.matchedStringIdx = state.lockedStringIdx >= 0 ? state.lockedStringIdx : -1;
    midiHistory.length = 0;
    smoothedMidi = null;
    updateMeterDomOnly();
    updatePillDom();
  }

  // ==========================================================================
  // 2. Browser Web Audio Pitch Engine (McLeod NSDF)
  // ==========================================================================
  let browserAudioCtx = null;
  let browserStream = null;
  let browserSourceNode = null;
  let browserAnalyser = null;
  let browserFloatBuf = null;
  let browserLoopId = null;

  function computeExactNsdfJs(x, len, tau) {
    const limit = len - tau;
    if (limit <= 0) return -1;
    let acf = 0;
    let div = 0;
    for (let i = 0; i < limit; i++) {
      const a = x[i];
      const b = x[i + tau];
      acf += a * b;
      div += a * a + b * b;
    }
    return div > 1e-12 ? (2 * acf) / div : 0;
  }

  function detectPitchMcLeodJs(buf, sampleRate) {
    const n = buf.length;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += buf[i];
    mean /= n;

    let sq = 0;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = buf[i] - mean;
      x[i] = v;
      sq += v * v;
    }
    const rms = Math.sqrt(sq / n);
    if (rms < 0.0011) return { freq: 0, rms, confidence: 0 };

    const minTau = Math.max(24, Math.floor(sampleRate / 1350));
    const maxTau = Math.min(n - 32, Math.ceil(sampleRate / 28));
    const analysisLen = Math.min(n, 3200);

    const coarseCount = Math.floor((maxTau - minTau) / 2) + 1;
    const coarse = new Float64Array(coarseCount);

    for (let idx = 0; idx < coarseCount; idx++) {
      const tau = minTau + idx * 2;
      const limit = analysisLen - tau;
      let acf = 0;
      let div = 0;
      for (let i = 0; i < limit; i += 2) {
        const a = x[i];
        const b = x[i + tau];
        acf += a * b;
        div += a * a + b * b;
      }
      coarse[idx] = div > 1e-12 ? (2 * acf) / div : 0;
    }

    let startIdx = 0;
    while (startIdx < coarseCount && coarse[startIdx] > 0) startIdx++;

    const peakTaus = [];
    let inPos = false;
    let lobeIdx = -1;
    let lobeVal = -1;

    for (let idx = startIdx; idx < coarseCount; idx++) {
      const v = coarse[idx];
      if (v > 0) {
        if (!inPos) {
          inPos = true;
          lobeIdx = idx;
          lobeVal = v;
        } else if (v > lobeVal) {
          lobeIdx = idx;
          lobeVal = v;
        }
      } else if (inPos) {
        if (lobeVal > 0.42) peakTaus.push(minTau + lobeIdx * 2);
        inPos = false;
      }
    }
    if (inPos && lobeVal > 0.42) peakTaus.push(minTau + lobeIdx * 2);
    if (peakTaus.length === 0) return { freq: 0, rms, confidence: 0 };

    let globalMax = -1;
    const refTaus = new Int32Array(peakTaus.length);
    const refVals = new Float64Array(peakTaus.length);

    for (let p = 0; p < peakTaus.length; p++) {
      const c = peakTaus[p];
      const s = Math.max(minTau, c - 3);
      const e = Math.min(maxTau, c + 3);
      let bestT = c;
      let bestV = -1;
      for (let t = s; t <= e; t++) {
        const val = computeExactNsdfJs(x, analysisLen, t);
        if (val > bestV) {
          bestV = val;
          bestT = t;
        }
      }
      refTaus[p] = bestT;
      refVals[p] = bestV;
      if (bestV > globalMax) globalMax = bestV;
    }

    if (globalMax < 0.55) return { freq: 0, rms, confidence: 0 };

    const thresh = globalMax * 0.85;
    let chosenTau = refTaus[0];
    let chosenVal = refVals[0];
    for (let p = 0; p < refTaus.length; p++) {
      if (refVals[p] >= thresh) {
        chosenTau = refTaus[p];
        chosenVal = refVals[p];
        break;
      }
    }

    const y1 = computeExactNsdfJs(x, analysisLen, Math.max(1, chosenTau - 1));
    const y2 = chosenVal;
    const y3 = computeExactNsdfJs(x, analysisLen, chosenTau + 1);
    const denom = y1 - 2 * y2 + y3;
    let delta = 0;
    if (Math.abs(denom) > 1e-9) {
      delta = (0.5 * (y1 - y3)) / denom;
      if (delta < -1 || delta > 1) delta = 0;
    }

    const trueTau = chosenTau + delta;
    return {
      freq: trueTau > 0 ? sampleRate / trueTau : 0,
      rms,
      confidence: Math.max(0, Math.min(1, y2))
    };
  }

  async function refreshBrowserDevices() {
    if (!canBrowserMic() || !navigator.mediaDevices.enumerateDevices) {
      state.browserDevices = [];
      return;
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      state.browserDevices = all
        .filter((d) => d.kind === "audioinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Input ${idx + 1}`,
          isAme200: /ame-?200/i.test(d.label || "")
        }));
      if (!state.selectedBrowserDeviceId) {
        const ame = state.browserDevices.find((d) => d.isAme200);
        if (ame) state.selectedBrowserDeviceId = ame.deviceId;
      }
    } catch {
      state.browserDevices = [];
    }
  }

  async function startBrowserCapture() {
    if (!canBrowserMic()) {
      state.errorMsg =
        "Browser microphone access requires HTTPS or localhost. Switch to 'Host PC / USB Audio' to tune wirelessly over Wi-Fi!";
      state.listening = false;
      renderAllMounts();
      return false;
    }
    stopReferenceTone(true);
    await stopAllCapture(true);

    try {
      const baseAudio = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      };
      let stream;
      if (state.selectedBrowserDeviceId) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { ...baseAudio, deviceId: { exact: state.selectedBrowserDeviceId } }
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudio });
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudio });
      }

      const Ctx = window.AudioContext || window.webkitAudioContext;
      browserAudioCtx = new Ctx();
      if (browserAudioCtx.state === "suspended") await browserAudioCtx.resume();

      browserStream = stream;
      browserSourceNode = browserAudioCtx.createMediaStreamSource(stream);
      browserAnalyser = browserAudioCtx.createAnalyser();
      browserAnalyser.fftSize = 4096;
      browserAnalyser.smoothingTimeConstant = 0;
      browserSourceNode.connect(browserAnalyser);
      browserFloatBuf = new Float32Array(browserAnalyser.fftSize);

      await refreshBrowserDevices();
      const activeTrack = stream.getAudioTracks()[0];
      state.activeInputLabel = activeTrack?.label || "Browser Audio Input";
      state.listening = true;
      state.errorMsg = "";
      state.statusMsg = `Listening on ${state.activeInputLabel}`;

      const pump = () => {
        if (!state.listening || state.inputSource !== "browser" || !browserAnalyser) return;
        browserAnalyser.getFloatTimeDomainData(browserFloatBuf);
        const res = detectPitchMcLeodJs(browserFloatBuf, browserAudioCtx.sampleRate);
        ingestDetectedFrame(res.freq, res.rms, res.confidence);
        browserLoopId = setTimeout(pump, 38);
      };
      pump();
      ensureGaugeAnimation();
      renderAllMounts();
      updatePillDom();
      return true;
    } catch (err) {
      state.listening = false;
      state.errorMsg = `Audio input blocked or unavailable (${err?.message || "Permission denied"}).`;
      renderAllMounts();
      updatePillDom();
      return false;
    }
  }

  function stopBrowserCapture() {
    if (browserLoopId) {
      clearTimeout(browserLoopId);
      browserLoopId = null;
    }
    if (browserSourceNode) {
      try { browserSourceNode.disconnect(); } catch {}
      browserSourceNode = null;
    }
    if (browserStream) {
      try { browserStream.getTracks().forEach((t) => t.stop()); } catch {}
      browserStream = null;
    }
    if (browserAudioCtx) {
      try { browserAudioCtx.close(); } catch {}
      browserAudioCtx = null;
    }
    browserAnalyser = null;
    browserFloatBuf = null;
  }

  // ==========================================================================
  // 3. Wireless Host PC / AME-200 USB Audio Stream (via server.js WebSocket)
  // ==========================================================================
  async function refreshHostDevices() {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    try {
      const list = await ipc.invoke("tuner-list-host-inputs");
      state.hostDevices = Array.isArray(list) ? list : [];
      if (
        state.selectedHostDeviceIndex < 0 ||
        !state.hostDevices.some((d) => d.index === state.selectedHostDeviceIndex)
      ) {
        const ame = state.hostDevices.find((d) => d.isAme200);
        state.selectedHostDeviceIndex = ame ? ame.index : state.hostDevices[0]?.index ?? -1;
      }
    } catch {
      state.hostDevices = [];
    }
  }

  async function startHostCapture() {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return false;
    stopReferenceTone(true);
    await stopAllCapture(true);

    state.errorMsg = "";
    state.statusMsg = "Starting Host PC audio input...";
    renderAllMounts();

    if (state.hostDevices.length === 0) {
      await refreshHostDevices();
    }

    const res = await ipc.invoke("tuner-start-host-input", state.selectedHostDeviceIndex);
    if (res && res.ok) {
      state.listening = true;
      if (typeof res.deviceIndex === "number" && res.deviceIndex >= 0) {
        state.selectedHostDeviceIndex = res.deviceIndex;
      }
      state.activeInputLabel = res.deviceName || "Host PC Audio";
      state.statusMsg = `Streaming from Host PC: ${state.activeInputLabel}`;
      state.errorMsg = "";
      ensureGaugeAnimation();
      renderAllMounts();
      updatePillDom();
      return true;
    } else {
      state.listening = false;
      state.statusMsg = "";
      state.errorMsg = res?.error || "Could not start Host PC audio capture.";
      renderAllMounts();
      updatePillDom();
      return false;
    }
  }

  async function stopHostCapture() {
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) return;
    try {
      await ipc.invoke("tuner-stop-host-input");
    } catch {}
  }

  async function stopAllCapture(silent = false) {
    stopBrowserCapture();
    await stopHostCapture();
    state.listening = false;
    state.activeInputLabel = "";
    state.rms = 0;
    if (!silent) {
      state.statusMsg = "";
      clearLiveReadout();
      renderAllMounts();
      updatePillDom();
    }
  }

  async function toggleListening() {
    if (state.listening) {
      await stopAllCapture(false);
    } else if (state.inputSource === "host") {
      await startHostCapture();
    } else {
      await startBrowserCapture();
    }
  }

  // ==========================================================================
  // 4. Warm Plucked / Sustained Guitar Reference Tone Synth
  // ==========================================================================
  let synthCtx = null;
  let activeToneNodes = null;
  let toneStopTimer = null;

  function ensureSynthContext() {
    if (!synthCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      synthCtx = new Ctx();
    }
    if (synthCtx.state === "suspended") {
      synthCtx.resume();
    }
    return synthCtx;
  }

  function stopReferenceTone(silent = false) {
    if (toneStopTimer) {
      clearTimeout(toneStopTimer);
      toneStopTimer = null;
    }
    if (activeToneNodes && synthCtx) {
      const now = synthCtx.currentTime;
      try {
        activeToneNodes.master.gain.cancelScheduledValues(now);
        activeToneNodes.master.gain.setValueAtTime(Math.max(0.0001, activeToneNodes.master.gain.value), now);
        activeToneNodes.master.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        const oscs = activeToneNodes.oscs;
        setTimeout(() => {
          oscs.forEach((o) => {
            try { o.stop(); o.disconnect(); } catch {}
          });
        }, 60);
      } catch {}
      activeToneNodes = null;
    }
    const wasPlaying = state.refPlayingMidi !== null;
    state.refPlayingMidi = null;
    if (!silent && wasPlaying) {
      if (!state.listening) clearLiveReadout();
      renderAllMounts();
      updatePillDom();
    }
  }

  function playReferenceTone(midi) {
    if (state.refPlayingMidi === midi) {
      stopReferenceTone(false);
      return;
    }
    stopReferenceTone(true);

    const ctx = ensureSynthContext();
    const now = ctx.currentTime;
    const freq = midiToFreq(midi);

    // Warm acoustic/electric guitar-inspired harmonic blend through lowpass body filter
    const master = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(4800, freq * 8.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 3.2), now + 1.8);
    filter.Q.setValueAtTime(1.4, now);

    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(freq, now);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.28, now);

    const osc3 = ctx.createOscillator();
    osc3.type = "sine";
    osc3.frequency.setValueAtTime(freq * 2, now);
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.14, now);

    osc1.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    osc3.connect(g3);
    g3.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);

    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.32, now + 0.012);

    const duration = state.refSustain ? 12.0 : 3.2;
    if (state.refSustain) {
      master.gain.exponentialRampToValueAtTime(0.18, now + 0.35);
      master.gain.setValueAtTime(0.18, now + duration - 0.15);
      master.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    } else {
      master.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    }

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);

    activeToneNodes = { master, oscs: [osc1, osc2, osc3] };
    state.refPlayingMidi = midi;

    // Drive visual needle & strobe lock preview when live microphone is not capturing
    if (!state.listening) {
      smoothedMidi = midi;
      lastValidPitchAt = performance.now() + duration * 1000;
      state.rms = 0.24;
      applySmoothedMidi(midi);
      ensureGaugeAnimation();
    }

    renderAllMounts();
    updatePillDom();

    toneStopTimer = setTimeout(() => {
      if (state.refPlayingMidi === midi) {
        stopReferenceTone(false);
      }
    }, duration * 1000);
  }

  // ==========================================================================
  // 5. 60fps Strobe & Needle Visual Loop
  // ==========================================================================
  function ensureGaugeAnimation() {
    if (gaugeRafId) return;
    lastRafTs = performance.now();
    const step = (ts) => {
      const dt = Math.min(0.06, (ts - lastRafTs) / 1000);
      lastRafTs = ts;

      if (state.activeSignal) {
        // Strobe stops dead-still within +-0.8 cents, drifts proportional to cents error otherwise
        const driftCents = Math.abs(state.cents) <= 0.8 ? 0 : state.cents;
        strobePhase = (strobePhase + driftCents * dt * 7.5) % 96;
        document.querySelectorAll(".ame-tuner-strobe-band").forEach((el) => {
          el.style.transform = `translate3d(${strobePhase.toFixed(2)}px, 0, 0)`;
        });
      }

      if (state.listening || state.refPlayingMidi !== null || state.activeSignal) {
        gaugeRafId = requestAnimationFrame(step);
      } else {
        gaugeRafId = null;
      }
    };
    gaugeRafId = requestAnimationFrame(step);
  }

  // ==========================================================================
  // 6. CSS Injection & Responsive Tuner Markup
  // ==========================================================================
  function injectTunerStyles() {
    if (document.getElementById("ame-tuner-styles")) return;
    const style = document.createElement("style");
    style.id = "ame-tuner-styles";
    style.textContent = `
      /* Top-bar Quick Tuner Pill (Works in Classic UI + Modern/Stage Docked Header) */
      #ame-tuner-pill {
        position: fixed;
        top: 5px;
        left: 356px;
        height: 30px;
        z-index: 125;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0 11px;
        border-radius: 4px;
        border: 1px solid rgba(0, 255, 184, 0.42);
        background: #16191c;
        color: #f8fafc;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.14s ease;
        font-variant-numeric: tabular-nums;
      }
      #ame-tuner-pill:hover {
        border-color: #00ffb8;
        background: #222930;
        color: #00ffb8;
      }
      #ame-tuner-pill svg {
        width: 15px;
        height: 15px;
        color: var(--accent, #00ffb8);
      }
      #ame-tuner-pill.active-listen {
        border-color: var(--accent, #00ffb8) !important;
        box-shadow: 0 0 12px var(--accent-soft, rgba(0, 255, 184, 0.25));
      }
      #ame-tuner-pill.in-tune {
        background: rgba(16, 185, 129, 0.18) !important;
        border-color: #10b981 !important;
        color: #34d399 !important;
      }
      .ame-tp-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #10b981;
        box-shadow: 0 0 7px #10b981;
      }

      /* Docked inside Modern / Stage Header */
      body.ame-modern-body #ame-tuner-pill {
        position: static !important;
        height: 36px !important;
        border-radius: 8px !important;
        background: var(--bg-elevated) !important;
        border: 1px solid var(--border-subtle) !important;
        color: var(--text-primary) !important;
      }
      body.ame-modern-body #ame-tuner-pill:hover {
        border-color: var(--accent) !important;
        background: var(--bg-hover) !important;
      }

      /* Floating Modal Wrapper (Classic UI & Quick Overlay) */
      #ame-tuner-modal {
        position: fixed;
        inset: 0;
        z-index: 99985;
        background: rgba(7, 10, 14, 0.82);
        backdrop-filter: blur(5px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 14px;
      }
      .ame-tuner-modal-card {
        width: 760px;
        max-width: 96vw;
        max-height: 92dvh;
        overflow-y: auto;
        border-radius: 16px;
        background: var(--bg-surface, #161b21);
        border: 1px solid var(--accent, #00ffb8);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72);
        color: var(--text-primary, #f8fafc);
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      /* Shared Tuner Panel Layout */
      .ame-tuner-panel,
      .ame-tuner-panel *,
      .ame-tuner-panel *::before,
      .ame-tuner-panel *::after {
        box-sizing: border-box;
      }
      .ame-tuner-panel svg:not(.ame-tn-arc-svg) {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        display: inline-block;
      }
      .ame-tuner-panel {
        background: var(--bg-surface, #161b21);
        border: 1px solid var(--border-subtle, #28323d);
        border-radius: 16px;
        color: var(--text-primary, #f8fafc);
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        overflow: hidden;
      }
      .ame-tuner-modal-card .ame-tuner-panel {
        border: none;
        border-radius: 0;
      }

      .ame-tn-topbar {
        padding: 12px 16px;
        border-bottom: 1px solid var(--border-subtle, #28323d);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .ame-tn-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 800;
        font-size: 15px;
      }
      .ame-tn-title svg {
        width: 19px;
        height: 19px;
        color: var(--accent, #00ffb8);
      }
      .ame-tn-calib {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ame-tn-btn {
        height: 32px;
        padding: 0 11px;
        border-radius: 8px;
        border: 1px solid var(--border-strong, #384654);
        background: var(--bg-elevated, #1e252d);
        color: var(--text-primary, #f1f5f9);
        font-size: 12px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        cursor: pointer;
        transition: all 0.13s ease;
      }
      .ame-tn-btn:hover {
        border-color: var(--accent, #00ffb8);
      }
      .ame-tn-btn.primary {
        background: var(--accent, #00ffb8);
        border-color: var(--accent, #00ffb8);
        color: var(--accent-fg, #071914);
      }
      .ame-tn-btn.listening {
        background: #ef4444;
        border-color: #ef4444;
        color: #ffffff;
      }

      /* Main Display Stage (Arc Gauge + Strobe + Giant Note) */
      .ame-tn-stage {
        padding: 16px 16px 14px;
        background: radial-gradient(circle at 50% 25%, var(--accent-soft, rgba(0, 255, 184, 0.1)), transparent 68%),
                    var(--bg-input, #0f1318);
        border-bottom: 1px solid var(--border-subtle, #28323d);
        display: flex;
        flex-direction: column;
        align-items: center;
        position: relative;
      }
      .ame-tn-stage.locked-in-tune {
        background: radial-gradient(circle at 50% 35%, rgba(16, 185, 129, 0.22), transparent 70%),
                    var(--bg-input, #0f1318);
      }

      .ame-tn-arc-wrap {
        width: 100%;
        max-width: 440px;
        position: relative;
      }
      .ame-tn-arc-svg {
        width: 100% !important;
        height: auto !important;
        display: block;
        overflow: visible;
      }

      /* Phase-Locked Strobe Ribbon */
      .ame-tuner-strobe-viewport {
        width: 100%;
        max-width: 460px;
        height: 22px;
        border-radius: 999px;
        background: var(--bg-elevated, #1a2129);
        border: 1px solid var(--border-subtle, #2a3541);
        overflow: hidden;
        position: relative;
        margin: 4px 0 12px;
      }
      .ame-tuner-strobe-band {
        position: absolute;
        top: 0;
        bottom: 0;
        left: -192px;
        right: -192px;
        background: repeating-linear-gradient(
          90deg,
          transparent 0px,
          transparent 22px,
          var(--strobe-color, rgba(0, 255, 184, 0.35)) 22px,
          var(--strobe-color, rgba(0, 255, 184, 0.35)) 48px
        );
        will-change: transform;
      }
      .ame-tuner-strobe-centerline {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 50%;
        width: 2px;
        transform: translateX(-1px);
        background: var(--accent, #00ffb8);
        box-shadow: 0 0 8px var(--accent, #00ffb8);
        z-index: 2;
      }

      /* Giant Note Readout */
      .ame-tn-note-row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 20px;
        margin: 2px 0 6px;
      }
      .ame-tn-guide-arrow {
        font-size: 13px;
        font-weight: 800;
        padding: 5px 10px;
        border-radius: 8px;
        border: 1px solid transparent;
        color: var(--text-muted, #64748b);
        min-width: 88px;
        text-align: center;
        transition: all 0.12s ease;
      }
      .ame-tn-guide-arrow.flat-active {
        color: #f59e0b;
        background: rgba(245, 158, 11, 0.14);
        border-color: rgba(245, 158, 11, 0.4);
      }
      .ame-tn-guide-arrow.sharp-active {
        color: #fb7185;
        background: rgba(251, 113, 133, 0.14);
        border-color: rgba(251, 113, 133, 0.4);
      }

      .ame-tn-note-hero {
        display: flex;
        align-items: baseline;
        justify-content: center;
        min-width: 110px;
        text-align: center;
      }
      .ame-tn-note-letter {
        font-size: clamp(54px, 9vw, 76px);
        font-weight: 900;
        line-height: 1;
        letter-spacing: -0.03em;
        color: var(--text-primary, #ffffff);
      }
      .ame-tn-stage.locked-in-tune .ame-tn-note-letter {
        color: #10b981;
        text-shadow: 0 0 28px rgba(16, 185, 129, 0.55);
      }
      .ame-tn-note-oct {
        font-size: 24px;
        font-weight: 800;
        color: var(--accent, #00ffb8);
        margin-left: 3px;
      }

      .ame-tn-telemetry {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        flex-wrap: wrap;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .ame-tn-cents-badge {
        padding: 4px 12px;
        border-radius: 999px;
        font-weight: 800;
        background: var(--bg-elevated, #1d242c);
        border: 1px solid var(--border-strong, #354352);
        color: var(--text-secondary, #cbd5e1);
      }
      .ame-tn-cents-badge.ok {
        background: rgba(16, 185, 129, 0.2);
        border-color: #10b981;
        color: #34d399;
      }

      /* Signal RMS Level Bar */
      .ame-tn-level-wrap {
        width: 100%;
        max-width: 340px;
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
        font-size: 11px;
        color: var(--text-muted, #64748b);
      }
      .ame-tn-level-track {
        flex: 1;
        height: 6px;
        border-radius: 99px;
        background: var(--bg-elevated, #1c232b);
        overflow: hidden;
      }
      .ame-tn-level-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, var(--accent, #00ffb8), #10b981);
        transition: width 0.08s linear;
      }

      /* Controls & String Targets Grid */
      .ame-tn-body {
        padding: 14px 16px 16px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .ame-tn-controls-row {
        display: grid;
        grid-template-columns: 1fr;
        gap: 12px;
      }
      @media (min-width: 720px) {
        .ame-tn-controls-row {
          grid-template-columns: 1.15fr 1fr;
        }
      }
      .ame-tn-box {
        background: var(--bg-elevated, #1c232c);
        border: 1px solid var(--border-subtle, #293440);
        border-radius: 12px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .ame-tn-box-lbl {
        font-size: 11px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted, #64748b);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .ame-tn-select {
        width: 100%;
        height: 36px;
        padding: 0 10px;
        border-radius: 8px;
        border: 1px solid var(--border-strong, #384654);
        background: var(--bg-input, #101419);
        color: var(--text-primary, #f1f5f9);
        font-size: 12.5px;
        font-weight: 600;
        outline: none;
      }

      /* Interactive Guitar / Bass String Pills */
      .ame-tn-strings-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
        gap: 8px;
      }
      .ame-tn-string-card {
        border-radius: 11px;
        border: 1.5px solid var(--border-strong, #364452);
        background: var(--bg-input, #10151b);
        color: var(--text-primary, #f8fafc);
        padding: 10px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        position: relative;
        transition: all 0.13s ease;
      }
      .ame-tn-string-card:hover {
        border-color: var(--accent, #00ffb8);
      }
      .ame-tn-string-card.matched {
        border-color: var(--accent, #00ffb8);
        background: var(--accent-soft, rgba(0, 255, 184, 0.14));
        box-shadow: 0 0 16px var(--accent-soft, rgba(0, 255, 184, 0.2));
      }
      .ame-tn-string-card.ref-playing {
        border-color: #38bdf8;
        background: rgba(56, 189, 248, 0.16);
        box-shadow: 0 0 16px rgba(56, 189, 248, 0.28);
      }
      .ame-tn-string-card.tuned::after {
        content: "✓";
        position: absolute;
        top: 5px;
        right: 7px;
        font-size: 11px;
        font-weight: 900;
        color: #10b981;
      }
      .ame-tn-str-num {
        font-size: 10.5px;
        font-weight: 800;
        color: var(--text-muted, #64748b);
        text-transform: uppercase;
      }
      .ame-tn-str-note {
        font-size: 20px;
        font-weight: 900;
        color: var(--text-primary, #ffffff);
      }
      .ame-tn-str-hz {
        font-size: 11px;
        color: var(--text-secondary, #94a3b8);
        font-variant-numeric: tabular-nums;
      }

      @media (max-width: 520px) {
        .ame-tn-note-row {
          gap: 8px;
        }
        .ame-tn-guide-arrow {
          min-width: 72px;
          font-size: 11.5px;
          padding: 4px 6px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function buildArcSvgHtml() {
    // 27 radial LED tick segments from -50 cents (-65 deg) to +50 cents (+65 deg)
    const cx = 180;
    const cy = 156;
    const rInner = 114;
    const rOuter = 132;
    const ticks = [];
    for (let i = -13; i <= 13; i++) {
      const centsVal = (i / 13) * 50;
      const deg = (i / 13) * 65;
      const rad = ((deg - 90) * Math.PI) / 180;
      const isCenter = i === 0;
      const isMajor = i % 3 === 0 || isCenter;
      const r1 = isCenter ? rInner - 6 : isMajor ? rInner - 3 : rInner;
      const r2 = isCenter ? rOuter + 5 : rOuter;
      const x1 = (cx + r1 * Math.cos(rad)).toFixed(2);
      const y1 = (cy + r1 * Math.sin(rad)).toFixed(2);
      const x2 = (cx + r2 * Math.cos(rad)).toFixed(rad ? 2 : 2);
      const y2 = (cy + r2 * Math.sin(rad)).toFixed(2);
      ticks.push(
        `<line class="ame-tn-tick" data-tick-cents="${centsVal.toFixed(1)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--border-strong, #334155)" stroke-width="${
          isCenter ? 4.2 : isMajor ? 3 : 2.2
        }" stroke-linecap="round" />`
      );
    }

    // Scale labels (-50, -25, 0, +25, +50)
    const labels = [
      { c: -50, text: "-50" },
      { c: -25, text: "-25" },
      { c: 0, text: "0" },
      { c: 25, text: "+25" },
      { c: 50, text: "+50" }
    ].map((l) => {
      const deg = (l.c / 50) * 65;
      const rad = ((deg - 90) * Math.PI) / 180;
      const rl = 148;
      const x = (cx + rl * Math.cos(rad)).toFixed(1);
      const y = (cy + rl * Math.sin(rad)).toFixed(1);
      return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" fill="${
        l.c === 0 ? "var(--accent, #00ffb8)" : "var(--text-muted, #64748b)"
      }" font-size="11" font-weight="800">${l.text}</text>`;
    });

    const needleDeg = state.activeSignal ? (state.cents / 50) * 65 : 0;

    return `
      <svg class="ame-tn-arc-svg" viewBox="0 0 360 172" xmlns="http://www.w3.org/2000/svg" aria-label="Chromatic Tuner Meter">
        ${labels.join("")}
        ${ticks.join("")}
        <g class="ame-tn-needle-group" style="transform-origin: ${cx}px ${cy}px; transform: rotate(${needleDeg.toFixed(
      2
    )}deg); transition: transform 0.065s ease-out; opacity: ${state.activeSignal ? "1" : "0.32"};">
          <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - 126}" stroke="var(--needle-col, var(--accent, #00ffb8))" stroke-width="3.5" stroke-linecap="round" />
          <circle cx="${cx}" cy="${cy - 126}" r="4.2" fill="var(--needle-col, var(--accent, #00ffb8))" />
        </g>
        <circle cx="${cx}" cy="${cy}" r="9" fill="var(--bg-elevated, #1e293b)" stroke="var(--accent, #00ffb8)" stroke-width="2.5" />
      </svg>
    `;
  }

  function buildTunerPanelHtml(isModal) {
    const ICONS = window.AME200_ICONS?.UI || {};
    const preset = getActivePreset();
    const isInTune = state.activeSignal && Math.abs(state.cents) <= 2.5;
    const isFlat = state.activeSignal && state.cents < -2.5;
    const isSharp = state.activeSignal && state.cents > 2.5;

    const centsStr = !state.activeSignal
      ? state.listening
        ? "Pluck a string..."
        : "Tap Start Listening or any String Tone below"
      : isInTune
      ? `● IN TUNE (${state.cents >= 0 ? "+" : ""}${state.cents.toFixed(1)} ct)`
      : `${state.cents >= 0 ? "+" : ""}${state.cents.toFixed(1)} cents`;

    const freqStr = state.activeSignal
      ? `${state.detectedFreq.toFixed(2)} Hz (Target ${state.targetFreq.toFixed(2)} Hz)`
      : `A4 = ${state.a4} Hz`;

    const rmsPct = Math.min(100, Math.round(Math.sqrt(state.rms) * 180));

    const devicePickerHtml =
      state.inputSource === "browser"
        ? canBrowserMic()
          ? `
            <div style="display:flex;gap:6px;">
              <select class="ame-tn-select" data-tn-browser-dev>
                <option value="">Default Browser Audio / USB Input</option>
                ${state.browserDevices
                  .map(
                    (d) =>
                      `<option value="${escapeHtml(d.deviceId)}" ${
                        d.deviceId === state.selectedBrowserDeviceId ? "selected" : ""
                      }>${escapeHtml(d.label)}${d.isAme200 ? " ★" : ""}</option>`
                  )
                  .join("")}
              </select>
              <button type="button" class="ame-tn-btn" data-tn-refresh-devs title="Refresh audio devices">${
                ICONS.refresh || "↻"
              }</button>
            </div>`
          : `<div style="font-size:12px;color:#f59e0b;line-height:1.35;">
               Mobile HTTP blocks direct browser mic. Tap <strong>Host PC / USB Audio</strong> above to tune directly from your PC / AME-200 over Wi-Fi!
             </div>`
        : `
          <div style="display:flex;gap:6px;">
            <select class="ame-tn-select" data-tn-host-dev>
              ${
                state.hostDevices.length === 0
                  ? `<option value="-1">Auto-Select Host Input (AME-200 / Default)</option>`
                  : state.hostDevices
                      .map(
                        (d) =>
                          `<option value="${d.index}" ${
                            d.index === state.selectedHostDeviceIndex ? "selected" : ""
                          }>${escapeHtml(d.name)}${d.isAme200 ? " ★ AME-200" : ""}</option>`
                      )
                      .join("")
              }
            </select>
            <button type="button" class="ame-tn-btn" data-tn-refresh-devs title="Refresh Host PC inputs">${
              ICONS.refresh || "↻"
            }</button>
          </div>`;

    return `
      <div class="ame-tuner-panel">
        <div class="ame-tn-topbar">
          <div class="ame-tn-title">
            ${ICONS.tuner || ""}
            <span>Chromatic &amp; Strobe Tuner</span>
            ${
              state.pedalTunerVolume !== null
                ? `<span style="font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;background:var(--accent-soft,rgba(0,255,184,0.14));color:var(--accent,#00ffb8);">
                     Pedal Tuner: ${state.pedalTunerVolume === 0 ? "Mute" : `Vol ${state.pedalTunerVolume}`}
                   </span>`
                : ""
            }
          </div>

          <div class="ame-tn-calib">
            <span style="font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:700;">A4:</span>
            <button type="button" class="ame-tn-btn" data-tn-a4="-1" title="-1 Hz">&minus;</button>
            <button type="button" class="ame-tn-btn" data-tn-a4-reset title="Reset to 440 Hz" style="min-width:68px;">
              ${state.a4} Hz
            </button>
            <button type="button" class="ame-tn-btn" data-tn-a4="1" title="+1 Hz">+</button>
            ${
              isModal
                ? `<button type="button" class="ame-tn-btn" data-tn-close-modal title="Close Tuner (Esc)">${
                    ICONS.close || "✕"
                  }</button>`
                : ""
            }
          </div>
        </div>

        <div class="ame-tn-stage ${isInTune ? "locked-in-tune" : ""}">
          <div class="ame-tn-arc-wrap">
            ${buildArcSvgHtml()}
          </div>

          <div class="ame-tuner-strobe-viewport" title="Phase-locked strobe bar: freezes dead-still when in tune">
            <div class="ame-tuner-strobe-band"></div>
            <div class="ame-tuner-strobe-centerline"></div>
          </div>

          <div class="ame-tn-note-row">
            <div class="ame-tn-guide-arrow ${isFlat ? "flat-active" : ""}">
              &#9837; ${isFlat ? "TUNE UP &#9656;" : "FLAT"}
            </div>
            <div class="ame-tn-note-hero">
              <span class="ame-tn-note-letter">${escapeHtml(state.noteName)}</span>
              <span class="ame-tn-note-oct">${escapeHtml(state.octave)}</span>
            </div>
            <div class="ame-tn-guide-arrow ${isSharp ? "sharp-active" : ""}">
              ${isSharp ? "&#9666; TUNE DOWN" : "SHARP"} &#9839;
            </div>
          </div>

          <div class="ame-tn-telemetry">
            <span class="ame-tn-cents-badge ${isInTune ? "ok" : ""}">${escapeHtml(centsStr)}</span>
            <span class="ame-tn-freq-lbl" style="color:var(--text-secondary,#94a3b8);font-weight:600;">${escapeHtml(
              freqStr
            )}</span>
          </div>

          <div class="ame-tn-level-wrap">
            <span>INPUT</span>
            <div class="ame-tn-level-track">
              <div class="ame-tn-level-fill" style="width:${rmsPct}%;"></div>
            </div>
            <span class="ame-tn-rms-txt">${state.listening ? "LIVE" : state.refPlayingMidi !== null ? "REF TONE" : "IDLE"}</span>
          </div>
        </div>

        <div class="ame-tn-body">
          <div class="ame-tn-controls-row">
            <div class="ame-tn-box">
              <div class="ame-tn-box-lbl">
                <span>1. Audio Input Source</span>
                <span style="color:var(--accent,#00ffb8);text-transform:none;">${
                  state.listening ? "● Active" : "Ready"
                }</span>
              </div>

              <div style="display:flex;gap:6px;">
                <button type="button" class="ame-tn-btn ${
                  state.inputSource === "browser" ? "primary" : ""
                }" style="flex:1;" data-tn-src="browser">
                  ${ICONS.mic || ""} Browser / USB
                </button>
                <button type="button" class="ame-tn-btn ${
                  state.inputSource === "host" ? "primary" : ""
                }" style="flex:1;" data-tn-src="host" title="Stream guitar pitch from the PC running server.js (works over plain HTTP Wi-Fi on iPad/Phone!)">
                  ${ICONS.wifi || ""} Host PC / USB Audio
                </button>
              </div>

              ${devicePickerHtml}

              <button type="button" class="ame-tn-btn ${
                state.listening ? "listening" : "primary"
              }" style="height:38px;font-size:13px;" data-tn-toggle-listen>
                ${
                  state.listening
                    ? `${ICONS.stop || "■"} Stop Listening`
                    : `${ICONS.mic || "●"} Start Live Tuner`
                }
              </button>

              ${
                state.errorMsg
                  ? `<div style="font-size:11.5px;color:#fb7185;font-weight:600;">${escapeHtml(state.errorMsg)}</div>`
                  : state.statusMsg
                  ? `<div style="font-size:11.5px;color:var(--text-secondary,#94a3b8);">${escapeHtml(
                      state.statusMsg
                    )}</div>`
                  : ""
              }
            </div>

            <div class="ame-tn-box">
              <div class="ame-tn-box-lbl">
                <span>2. Tuning Preset &amp; Detection Mode</span>
                ${
                  state.tunedMidis.size > 0
                    ? `<button type="button" style="background:none;border:none;color:var(--accent,#00ffb8);font-size:11px;font-weight:700;cursor:pointer;" data-tn-clear-checks>Reset ✓</button>`
                    : ""
                }
              </div>

              <select class="ame-tn-select" data-tn-preset>
                ${TUNING_PRESETS.map(
                  (p) =>
                    `<option value="${p.id}" ${p.id === state.tuningId ? "selected" : ""}>${escapeHtml(
                      p.name
                    )}</option>`
                ).join("")}
              </select>

              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="ame-tn-btn ${!state.chromaticMode ? "primary" : ""}" style="flex:1;" data-tn-mode="guided">
                  String Guided
                </button>
                <button type="button" class="ame-tn-btn ${state.chromaticMode ? "primary" : ""}" style="flex:1;" data-tn-mode="chromatic">
                  Chromatic (12-Note)
                </button>
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;padding-top:2px;font-size:12px;color:var(--text-secondary,#94a3b8);">
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" data-tn-sustain ${state.refSustain ? "checked" : ""} style="accent-color:var(--accent,#00ffb8);" />
                  <span>Sustain Reference Tones (12s Drone)</span>
                </label>
                ${
                  state.refPlayingMidi !== null
                    ? `<button type="button" class="ame-tn-btn" style="height:26px;padding:0 8px;" data-tn-stop-ref>Mute Tone</button>`
                    : ""
                }
              </div>
            </div>
          </div>

          <div class="ame-tn-box">
            <div class="ame-tn-box-lbl">
              <span>Reference Pitch &amp; String Targets (Tap any string to hear calibrated tone)</span>
              <span>${
                state.lockedStringIdx >= 0
                  ? `<button type="button" style="background:none;border:none;color:var(--accent,#00ffb8);font-weight:700;cursor:pointer;" data-tn-unlock-str>Locked #${
                      preset.strings[state.lockedStringIdx]?.num
                    } &bull; Unlock Auto</button>`
                  : "Auto String Match"
              }</span>
            </div>
            <div class="ame-tn-strings-grid">
              ${preset.strings
                .map((s, idx) => {
                  const hz = midiToFreq(s.midi);
                  const isMatched = state.matchedStringIdx === idx && state.activeSignal;
                  const isLocked = state.lockedStringIdx === idx;
                  const isPlayingRef = state.refPlayingMidi === s.midi;
                  const isTuned = state.tunedMidis.has(s.midi);
                  return `
                    <button type="button" class="ame-tn-string-card ${isMatched || isLocked ? "matched" : ""} ${
                    isPlayingRef ? "ref-playing" : ""
                  } ${isTuned ? "tuned" : ""}" data-tn-str-idx="${idx}" data-tn-str-midi="${s.midi}">
                      <span class="ame-tn-str-num">STR ${s.num}${isLocked ? " • LOCK" : ""}</span>
                      <span class="ame-tn-str-note">${escapeHtml(s.label)}</span>
                      <span class="ame-tn-str-hz">${hz.toFixed(1)} Hz ${isPlayingRef ? "🔊" : "♪"}</span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // 7. Fast Incremental DOM Updates (60fps Zero-Flicker Gauge)
  // ==========================================================================
  let inlineMountEl = null;
  let modalOverlayEl = null;
  let pillEl = null;

  function getActiveRootContainers() {
    const roots = [];
    if (inlineMountEl && document.body.contains(inlineMountEl)) roots.push(inlineMountEl);
    if (modalOverlayEl && document.body.contains(modalOverlayEl)) roots.push(modalOverlayEl);
    return roots;
  }

  function updateMeterDomOnly() {
    const isInTune = state.activeSignal && Math.abs(state.cents) <= 2.5;
    const isFlat = state.activeSignal && state.cents < -2.5;
    const isSharp = state.activeSignal && state.cents > 2.5;
    const needleDeg = state.activeSignal ? (state.cents / 50) * 65 : 0;
    const needleCol = isInTune ? "#10b981" : isFlat ? "#f59e0b" : isSharp ? "#fb7185" : "var(--accent, #00ffb8)";

    const centsStr = !state.activeSignal
      ? state.listening
        ? "Pluck a string..."
        : "Tap Start Live Tuner or any String Tone below"
      : isInTune
      ? `● IN TUNE (${state.cents >= 0 ? "+" : ""}${state.cents.toFixed(1)} ct)`
      : `${state.cents >= 0 ? "+" : ""}${state.cents.toFixed(1)} cents`;

    const freqStr = state.activeSignal
      ? `${state.detectedFreq.toFixed(2)} Hz (Target ${state.targetFreq.toFixed(2)} Hz)`
      : `A4 = ${state.a4} Hz`;

    const rmsPct = Math.min(100, Math.round(Math.sqrt(state.rms) * 180));

    for (const root of getActiveRootContainers()) {
      const stage = root.querySelector(".ame-tn-stage");
      if (!stage) continue;
      stage.classList.toggle("locked-in-tune", isInTune);
      stage.style.setProperty("--needle-col", needleCol);
      stage.style.setProperty(
        "--strobe-color",
        isInTune
          ? "rgba(16, 185, 129, 0.55)"
          : state.activeSignal
          ? "rgba(0, 255, 184, 0.36)"
          : "rgba(100, 116, 139, 0.16)"
      );

      const needle = stage.querySelector(".ame-tn-needle-group");
      if (needle) {
        needle.style.transform = `rotate(${needleDeg.toFixed(2)}deg)`;
        needle.style.opacity = state.activeSignal ? "1" : "0.32";
      }

      // Highlight arc LED ticks between 0 and current cents
      stage.querySelectorAll(".ame-tn-tick").forEach((tick) => {
        const tc = Number(tick.dataset.tickCents);
        if (!state.activeSignal) {
          tick.setAttribute("stroke", tc === 0 ? "var(--accent, #00ffb8)" : "var(--border-strong, #334155)");
          return;
        }
        if (Math.abs(tc) < 0.5) {
          tick.setAttribute("stroke", isInTune ? "#10b981" : "var(--accent, #00ffb8)");
        } else if (state.cents < 0 && tc < 0 && tc >= state.cents - 2) {
          tick.setAttribute("stroke", isInTune ? "#10b981" : "#f59e0b");
        } else if (state.cents > 0 && tc > 0 && tc <= state.cents + 2) {
          tick.setAttribute("stroke", isInTune ? "#10b981" : "#fb7185");
        } else {
          tick.setAttribute("stroke", "var(--border-strong, #334155)");
        }
      });

      const noteLtr = stage.querySelector(".ame-tn-note-letter");
      const noteOct = stage.querySelector(".ame-tn-note-oct");
      if (noteLtr) noteLtr.textContent = state.noteName;
      if (noteOct) noteOct.textContent = state.octave;

      const arrows = stage.querySelectorAll(".ame-tn-guide-arrow");
      if (arrows[0]) {
        arrows[0].classList.toggle("flat-active", isFlat);
        arrows[0].innerHTML = `&#9837; ${isFlat ? "TUNE UP &#9656;" : "FLAT"}`;
      }
      if (arrows[1]) {
        arrows[1].classList.toggle("sharp-active", isSharp);
        arrows[1].innerHTML = `${isSharp ? "&#9666; TUNE DOWN" : "SHARP"} &#9839;`;
      }

      const cBadge = stage.querySelector(".ame-tn-cents-badge");
      if (cBadge) {
        cBadge.textContent = centsStr;
        cBadge.classList.toggle("ok", isInTune);
      }

      const fLbl = stage.querySelector(".ame-tn-freq-lbl");
      if (fLbl) fLbl.textContent = freqStr;

      const lvlFill = stage.querySelector(".ame-tn-level-fill");
      if (lvlFill) lvlFill.style.width = `${rmsPct}%`;

      const rmsTxt = stage.querySelector(".ame-tn-rms-txt");
      if (rmsTxt) {
        rmsTxt.textContent = state.listening ? "LIVE" : state.refPlayingMidi !== null ? "REF TONE" : "IDLE";
      }

      // Highlight matched string card
      root.querySelectorAll(".ame-tn-string-card").forEach((card) => {
        const idx = Number(card.dataset.tnStrIdx);
        const isMatched = (state.matchedStringIdx === idx && state.activeSignal) || state.lockedStringIdx === idx;
        card.classList.toggle("matched", isMatched);
      });
    }
  }

  function refreshStringCardsDom() {
    renderAllMounts();
  }

  function bindPanelEvents(container, isModal) {
    container.querySelectorAll("[data-tn-a4]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setReferenceA4(state.a4 + Number(btn.dataset.tnA4));
      });
    });

    container.querySelector("[data-tn-a4-reset]")?.addEventListener("click", () => {
      setReferenceA4(440);
    });

    if (isModal) {
      container.querySelector("[data-tn-close-modal]")?.addEventListener("click", () => {
        closeModal();
      });
    }

    container.querySelectorAll("[data-tn-src]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextSrc = btn.dataset.tnSrc;
        if (nextSrc === state.inputSource) return;
        const wasListening = state.listening;
        await stopAllCapture(true);
        state.inputSource = nextSrc;
        savePref("inputSource", nextSrc);
        state.errorMsg = "";
        state.statusMsg = "";
        if (nextSrc === "host") await refreshHostDevices();
        else await refreshBrowserDevices();
        if (wasListening) {
          if (nextSrc === "host") await startHostCapture();
          else await startBrowserCapture();
        } else {
          renderAllMounts();
        }
      });
    });

    container.querySelector("[data-tn-browser-dev]")?.addEventListener("change", async (e) => {
      state.selectedBrowserDeviceId = e.target.value;
      savePref("browserDeviceId", state.selectedBrowserDeviceId);
      if (state.listening && state.inputSource === "browser") {
        await startBrowserCapture();
      }
    });

    container.querySelector("[data-tn-host-dev]")?.addEventListener("change", async (e) => {
      state.selectedHostDeviceIndex = Number(e.target.value);
      savePref("hostDeviceIndex", state.selectedHostDeviceIndex);
      if (state.listening && state.inputSource === "host") {
        await startHostCapture();
      }
    });

    container.querySelector("[data-tn-refresh-devs]")?.addEventListener("click", async () => {
      if (state.inputSource === "host") await refreshHostDevices();
      else await refreshBrowserDevices();
      renderAllMounts();
    });

    container.querySelector("[data-tn-toggle-listen]")?.addEventListener("click", () => {
      toggleListening();
    });

    container.querySelector("[data-tn-preset]")?.addEventListener("change", (e) => {
      state.tuningId = e.target.value;
      state.lockedStringIdx = -1;
      state.tunedMidis.clear();
      savePref("tuningId", state.tuningId);
      renderAllMounts();
    });

    container.querySelectorAll("[data-tn-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.chromaticMode = btn.dataset.tnMode === "chromatic";
        if (state.chromaticMode) state.lockedStringIdx = -1;
        savePref("chromaticMode", state.chromaticMode);
        renderAllMounts();
      });
    });

    container.querySelector("[data-tn-sustain]")?.addEventListener("change", (e) => {
      state.refSustain = e.target.checked;
      savePref("refSustain", state.refSustain);
    });

    container.querySelector("[data-tn-stop-ref]")?.addEventListener("click", () => {
      stopReferenceTone(false);
    });

    container.querySelector("[data-tn-clear-checks]")?.addEventListener("click", () => {
      state.tunedMidis.clear();
      renderAllMounts();
    });

    container.querySelector("[data-tn-unlock-str]")?.addEventListener("click", () => {
      state.lockedStringIdx = -1;
      renderAllMounts();
    });

    container.querySelectorAll("[data-tn-str-idx]").forEach((card) => {
      card.addEventListener("click", () => {
        const idx = Number(card.dataset.tnStrIdx);
        const midi = Number(card.dataset.tnStrMidi);
        if (state.listening) {
          // While live-listening, tapping a string toggles string lock AND plays a quick reference tone if tapped first time
          state.lockedStringIdx = state.lockedStringIdx === idx ? -1 : idx;
          renderAllMounts();
        } else {
          playReferenceTone(midi);
        }
      });
    });
  }

  function renderAllMounts() {
    if (inlineMountEl && document.body.contains(inlineMountEl)) {
      inlineMountEl.innerHTML = buildTunerPanelHtml(false);
      bindPanelEvents(inlineMountEl, false);
      updateMeterDomOnly();
    }
    if (modalOverlayEl && document.body.contains(modalOverlayEl)) {
      const box = modalOverlayEl.querySelector(".ame-tuner-modal-card");
      if (box) {
        box.innerHTML = buildTunerPanelHtml(true);
        bindPanelEvents(box, true);
        updateMeterDomOnly();
      }
    }
  }

  // ==========================================================================
  // 8. Top-Bar Quick Pill & Modal Lifecycle
  // ==========================================================================
  function updatePillDom() {
    if (!pillEl) return;
    const ICONS = window.AME200_ICONS?.UI || {};
    const isActive = state.listening || state.refPlayingMidi !== null;
    const isInTune = state.activeSignal && Math.abs(state.cents) <= 2.5;

    pillEl.classList.toggle("active-listen", isActive);
    pillEl.classList.toggle("in-tune", isInTune);

    if (state.activeSignal) {
      const c = Math.round(state.cents);
      const sign = c > 0 ? `+${c}` : `${c}`;
      pillEl.innerHTML = `<span class="ame-tp-dot"></span><span>${escapeHtml(state.noteName)}${escapeHtml(
        state.octave
      )} (${isInTune ? "OK" : `${sign}c`})</span>`;
    } else if (state.listening) {
      pillEl.innerHTML = `<span class="ame-tp-dot"></span><span>Tuner Live</span>`;
    } else {
      pillEl.innerHTML = `${ICONS.tuner || ""}<span>Tuner</span>`;
    }
  }

  async function openModal() {
    injectTunerStyles();
    if (modalOverlayEl && document.body.contains(modalOverlayEl)) return;

    state.modalOpen = true;
    modalOverlayEl = document.createElement("div");
    modalOverlayEl.id = "ame-tuner-modal";
    modalOverlayEl.innerHTML = `<div class="ame-tuner-modal-card"></div>`;
    modalOverlayEl.addEventListener("click", (e) => {
      if (e.target === modalOverlayEl) closeModal();
    });
    document.body.appendChild(modalOverlayEl);
    renderAllMounts();

    if (state.inputSource === "host" && state.hostDevices.length === 0) {
      await refreshHostDevices();
      renderAllMounts();
    } else if (state.inputSource === "browser" && state.browserDevices.length === 0) {
      await refreshBrowserDevices();
      renderAllMounts();
    }
  }

  function closeModal() {
    state.modalOpen = false;
    if (modalOverlayEl) {
      modalOverlayEl.remove();
      modalOverlayEl = null;
    }
    // If no inline Tuner tab is mounted on screen, stop audio capture cleanly when modal closes
    if (!inlineMountEl || !document.body.contains(inlineMountEl)) {
      stopReferenceTone(true);
      stopAllCapture(false);
    }
  }

  function toggleModalOrFocusInline() {
    if (inlineMountEl && document.body.contains(inlineMountEl)) {
      toggleListening();
      return;
    }
    if (state.modalOpen) closeModal();
    else openModal();
  }

  async function mountInline(containerEl) {
    if (!containerEl) return;
    injectTunerStyles();
    inlineMountEl = containerEl;
    renderAllMounts();

    if (state.inputSource === "host" && state.hostDevices.length === 0) {
      await refreshHostDevices();
      if (inlineMountEl === containerEl) renderAllMounts();
    } else if (state.inputSource === "browser" && state.browserDevices.length === 0) {
      await refreshBrowserDevices();
      if (inlineMountEl === containerEl) renderAllMounts();
    }
  }

  function setReferenceA4(hz, fromHardware = false) {
    const clamped = Math.max(430, Math.min(450, Math.round(Number(hz) || 440)));
    state.a4 = clamped;
    if (!fromHardware) savePref("a4", clamped);
    if (state.refPlayingMidi !== null && !state.listening) {
      applySmoothedMidi(state.refPlayingMidi);
    }
    renderAllMounts();
  }

  function initTuner() {
    injectTunerStyles();

    pillEl = document.createElement("button");
    pillEl.id = "ame-tuner-pill";
    pillEl.type = "button";
    pillEl.title = "Open Guitar Tuner (Alt+T)";
    pillEl.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleModalOrFocusInline();
    });
    document.body.appendChild(pillEl);
    updatePillDom();

    // Subscribe to server.js Host Audio Pitch stream & AME-200 hardware tuner calibration
    const ipc = window.electron?.ipcRenderer;
    if (ipc) {
      ipc.on("tuner-host-pitch", (_e, d) => {
        if (!state.listening || state.inputSource !== "host" || !d) return;
        ingestDetectedFrame(d.freq, d.rms, d.confidence);
      });
      ipc.on("tuner-host-status", (_e, st) => {
        if (state.inputSource !== "host" || !st) return;
        if (st.error) {
          state.listening = false;
          state.errorMsg = st.error;
          renderAllMounts();
          updatePillDom();
        }
      });
    }

    if (window.__ame200Bridge?.onPedalTunerSettingChange) {
      window.__ame200Bridge.onPedalTunerSettingChange((ts) => {
        if (ts.fromHardware) {
          state.pedalTunerVolume = ts.volume;
          setReferenceA4(ts.baseFreq, true);
        }
      });
    }

    window.addEventListener("keydown", (e) => {
      if (e.altKey && (e.key === "t" || e.key === "T")) {
        e.preventDefault();
        toggleModalOrFocusInline();
      } else if (e.key === "Escape" && state.modalOpen) {
        closeModal();
      }
    });
  }

  window.__ame200Tuner = {
    mountInline,
    openModal,
    closeModal,
    toggleListening,
    playReferenceTone,
    stopReferenceTone,
    setReferenceA4,
    getState: () => ({
      ...state,
      tunedMidis: [...state.tunedMidis]
    })
  };

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", initTuner);
  } else {
    initTuner();
  }
})();
