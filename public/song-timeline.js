/**
 * AME-200 Studio Web — Song Timeline & Hands-Free Auto-Switch Sequencer ("Auto-Cue")
 * - Program timed preset switches (e.g. 1:51 -> SOLO 01C) or stompbox block ON/OFF toggles along a song timeline
 * - Dual clock engine:
 *     1) Precision Stopwatch / Song Timer (with optional pre-roll Count-In & Metronome auto-start)
 *     2) Synced Local Backing Track Player (load any MP3 / WAV / M4A / OGG file right in the browser — scrubbing or looping keeps switches locked to song time!)
 * - 1-click "Test (-3s)" rehearsal button on every cue so you can practice a 1:51 solo switch immediately from 1:48
 * - Multi-song setlist saved in localStorage + JSON export/import
 * - Inline view for Modern/Stage UI + Top-Bar Live Countdown Pill & Modal for Classic UI / any screen
 */
(function () {
  "use strict";

  const STORAGE_KEY = "ame200_song_automation_v1";

  function uid(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getSlotCode(idx) {
    const letters = ["A", "B", "C", "D"];
    const bank = String(Math.floor(idx / 4) + 1).padStart(2, "0");
    return `${bank}${letters[idx % 4]}`;
  }

  // Format seconds -> "M:SS" or "M:SS.d"
  function formatTime(sec, includeTenths = false) {
    const neg = sec < 0;
    const abs = Math.max(0, Math.abs(Number(sec) || 0));
    const mins = Math.floor(abs / 60);
    const rem = abs - mins * 60;
    if (includeTenths) {
      const whole = Math.floor(rem);
      const tenths = Math.min(9, Math.floor((rem - whole + 1e-6) * 10));
      return `${neg ? "-" : ""}${mins}:${String(whole).padStart(2, "0")}.${tenths}`;
    }
    const rounded = Math.floor(rem + 1e-4);
    return `${neg ? "-" : ""}${mins}:${String(rounded).padStart(2, "0")}`;
  }

  // Parse "1:51", "01:51.5", "111", "2:05.2" -> seconds
  function parseTimeInput(raw, fallbackSec = 0) {
    const str = String(raw ?? "").trim();
    if (!str) return fallbackSec;
    if (str.includes(":")) {
      const parts = str.split(":");
      if (parts.length === 2) {
        const m = parseInt(parts[0], 10);
        const s = parseFloat(parts[1]);
        if (Number.isFinite(m) && Number.isFinite(s) && m >= 0 && s >= 0) {
          return Math.max(0, Math.min(3599, Number((m * 60 + s).toFixed(1))));
        }
      } else if (parts.length === 3) {
        const h = parseInt(parts[0], 10) || 0;
        const m = parseInt(parts[1], 10) || 0;
        const s = parseFloat(parts[2]) || 0;
        return Math.max(0, Math.min(3599, Number((h * 3600 + m * 60 + s).toFixed(1))));
      }
    }
    const asNum = parseFloat(str);
    if (Number.isFinite(asNum) && asNum >= 0) {
      return Math.max(0, Math.min(3599, Number(asNum.toFixed(1))));
    }
    return fallbackSec;
  }

  function buildDefaultSongs() {
    return [
      {
        id: "song_default_1",
        title: "Example Song (Solo @ 1:51)",
        durationSec: 210, // 3:30
        countInSec: 0,
        autoMetronome: false,
        cues: [
          {
            id: "cue_def_1",
            timeSec: 0,
            label: "INTRO (Clean)",
            type: "preset",
            presetIndex: 1, // 01B
            blockPos: 1,
            blockState: 1
          },
          {
            id: "cue_def_2",
            timeSec: 32,
            label: "VERSE / RHYTHM",
            type: "preset",
            presetIndex: 2, // 01C
            blockPos: 1,
            blockState: 1
          },
          {
            id: "cue_def_3",
            timeSec: 111, // 1:51
            label: "SOLO",
            type: "preset",
            presetIndex: 0, // 01A (e.g. Modern Lead 808)
            blockPos: 1,
            blockState: 1
          },
          {
            id: "cue_def_4",
            timeSec: 148, // 2:28
            label: "OUTRO CHORUS",
            type: "preset",
            presetIndex: 2, // 01C
            blockPos: 1,
            blockState: 1
          }
        ]
      }
    ];
  }

  function loadSavedSetlist() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { activeSongId: "song_default_1", songs: buildDefaultSongs() };
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.songs) || parsed.songs.length === 0) {
        return { activeSongId: "song_default_1", songs: buildDefaultSongs() };
      }
      return parsed;
    } catch {
      return { activeSongId: "song_default_1", songs: buildDefaultSongs() };
    }
  }

  const saved = loadSavedSetlist();

  const state = {
    songs: saved.songs,
    activeSongId: saved.activeSongId || saved.songs[0].id,

    // Playback Transport State
    playing: false,
    currentTimeSec: 0, // negative during count-in (e.g. -3.0 .. 0.0)
    firedCueIds: new Set(),
    lastFiredCueId: null,
    lastFiredFlashUntil: 0,

    // Optional Browser Backing Track (<audio>)
    backingFileName: "",
    backingUrl: "",
    backingVolume: 85,
    hasBackingTrack: false,

    // Quick Add Cue Form Draft
    draftTimeStr: "1:51",
    draftLabel: "SOLO",
    draftType: "preset", // "preset" | "block"
    draftPresetIndex: 0,
    draftBlockPos: 1,
    draftBlockState: 1,

    // Modal visibility
    modalOpen: false
  };

  if (!state.songs.some((s) => s.id === state.activeSongId)) {
    state.activeSongId = state.songs[0].id;
  }

  function persistSetlist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          activeSongId: state.activeSongId,
          songs: state.songs
        })
      );
    } catch {}
  }

  function getActiveSong() {
    return state.songs.find((s) => s.id === state.activeSongId) || state.songs[0];
  }

  function sortSongCues(song) {
    song.cues.sort((a, b) => a.timeSec - b.timeSec);
  }

  sortSongCues(getActiveSong());

  // ==========================================================================
  // 1. Hardware & UI Cue Execution
  // ==========================================================================
  function getPresetCatalog() {
    if (window.__ame200ModernApp?.getPresetList) {
      return window.__ame200ModernApp.getPresetList();
    }
    return Array.from({ length: 200 }, (_, i) => ({
      index: i,
      code: getSlotCode(i),
      name: `Patch ${getSlotCode(i)}`
    }));
  }

  function getChainBlocksCatalog() {
    if (window.__ame200ModernApp?.getActiveChainBlocks) {
      const blocks = window.__ame200ModernApp.getActiveChainBlocks();
      if (blocks.length > 0) return blocks;
    }
    return Array.from({ length: 12 }, (_, i) => ({
      pos: i,
      groupLabel: `Block #${i + 1}`,
      modelLabel: "Effect Slot",
      status: 1
    }));
  }

  function describeCueTarget(cue) {
    if (cue.type === "block") {
      const blocks = getChainBlocksCatalog();
      const blk = blocks.find((b) => b.pos === cue.blockPos);
      const name = blk ? `#${blk.pos + 1} ${blk.groupLabel}` : `Block #${(cue.blockPos || 0) + 1}`;
      return `${name} → ${cue.blockState ? "ON" : "OFF"}`;
    }
    const presets = getPresetCatalog();
    const p = presets[cue.presetIndex] || { code: getSlotCode(cue.presetIndex || 0), name: "" };
    return p.name && p.name !== "Empty" ? `${p.code} ${p.name}` : `Preset ${p.code}`;
  }

  async function executeCueAction(cue) {
    state.lastFiredCueId = cue.id;
    state.lastFiredFlashUntil = performance.now() + 2200;

    if (cue.type === "block") {
      if (window.__ame200ModernApp?.setEffectStatusFromAutomation) {
        await window.__ame200ModernApp.setEffectStatusFromAutomation(cue.blockPos, cue.blockState, cue.label);
      } else if (window.__ame200Bridge?.triggerAutoEffectStatus) {
        await window.__ame200Bridge.triggerAutoEffectStatus(cue.blockPos, cue.blockState);
      }
    } else {
      if (window.__ame200ModernApp?.selectPresetFromAutomation) {
        await window.__ame200ModernApp.selectPresetFromAutomation(cue.presetIndex, cue.label);
      } else if (window.__ame200Bridge?.triggerAutoPresetSwitch) {
        await window.__ame200Bridge.triggerAutoPresetSwitch(cue.presetIndex);
      }
    }
    renderCueRowsHighlightOnly();
    updatePillDom();
  }

  // ==========================================================================
  // 2. Precision Song Clock & Backing Track Audio Sync
  // ==========================================================================
  let backingAudio = null;
  let rafId = null;
  let lastTickPerf = 0;

  function loadBackingTrackFile(file) {
    if (!file) return;
    pausePlayback();
    if (state.backingUrl) {
      try { URL.revokeObjectURL(state.backingUrl); } catch {}
    }
    const url = URL.createObjectURL(file);
    const audio = new Audio(url);
    audio.preload = "auto";
    audio.volume = Math.max(0, Math.min(1, state.backingVolume / 100));

    audio.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(audio.duration) && audio.duration > 1) {
        const song = getActiveSong();
        song.durationSec = Math.ceil(audio.duration);
        persistSetlist();
        renderAllMounts();
      }
    });

    audio.addEventListener("ended", () => {
      state.playing = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderAllMounts();
      updatePillDom();
    });

    backingAudio = audio;
    state.backingUrl = url;
    state.backingFileName = file.name;
    state.hasBackingTrack = true;
    seekToTime(0, false);
    renderAllMounts();
  }

  function clearBackingTrack() {
    pausePlayback();
    if (backingAudio) {
      try {
        backingAudio.pause();
        backingAudio.src = "";
      } catch {}
      backingAudio = null;
    }
    if (state.backingUrl) {
      try { URL.revokeObjectURL(state.backingUrl); } catch {}
    }
    state.backingUrl = "";
    state.backingFileName = "";
    state.hasBackingTrack = false;
    renderAllMounts();
  }

  function markPassedCuesBefore(timeSec) {
    state.firedCueIds.clear();
    const song = getActiveSong();
    for (const cue of song.cues) {
      if (cue.timeSec < timeSec - 0.04) {
        state.firedCueIds.add(cue.id);
      }
    }
  }

  function findActiveAndNextCue(timeSec) {
    const song = getActiveSong();
    let activeCue = null;
    let nextCue = null;
    for (const cue of song.cues) {
      if (cue.timeSec <= timeSec + 0.02) {
        activeCue = cue;
      } else if (!nextCue) {
        nextCue = cue;
      }
    }
    return { activeCue, nextCue };
  }

  function seekToTime(targetSec, applyPrecedingPreset = false) {
    const song = getActiveSong();
    const maxDur = Math.max(10, song.durationSec || 240);
    const clamped = Math.max(0, Math.min(maxDur, Number(targetSec) || 0));
    state.currentTimeSec = clamped;
    markPassedCuesBefore(clamped);

    if (state.hasBackingTrack && backingAudio) {
      try {
        backingAudio.currentTime = Math.min(backingAudio.duration || clamped, clamped);
      } catch {}
    }

    if (applyPrecedingPreset) {
      // Find latest preset cue strictly before targetSec so rehearsal lead-in starts on the prior section's tone
      let priorPresetCue = null;
      for (const c of song.cues) {
        if (c.timeSec < clamped - 0.05 && c.type === "preset") {
          priorPresetCue = c;
        }
      }
      if (priorPresetCue) {
        executeCueAction(priorPresetCue);
      }
    }

    updateTransportDomOnly();
    renderCueRowsHighlightOnly();
    updatePillDom();
  }

  function tickLoop(nowPerf) {
    if (!state.playing) {
      rafId = null;
      return;
    }

    const dt = Math.min(0.12, Math.max(0, (nowPerf - lastTickPerf) / 1000));
    lastTickPerf = nowPerf;
    const song = getActiveSong();
    const maxDur = Math.max(10, song.durationSec || 240);

    if (state.currentTimeSec < 0) {
      // Pre-roll count-in phase (-countInSec .. 0)
      state.currentTimeSec += dt;
      if (state.currentTimeSec >= 0) {
        state.currentTimeSec = 0;
        if (state.hasBackingTrack && backingAudio) {
          backingAudio.currentTime = 0;
          backingAudio.play().catch(() => {});
        }
        if (song.autoMetronome && window.__ame200Metronome) {
          window.__ame200Metronome.start();
        }
      }
    } else if (state.hasBackingTrack && backingAudio && !backingAudio.paused) {
      state.currentTimeSec = backingAudio.currentTime;
    } else {
      state.currentTimeSec += dt;
    }

    // Check and fire any cues reached at currentTimeSec
    if (state.currentTimeSec >= 0) {
      for (const cue of song.cues) {
        if (!state.firedCueIds.has(cue.id) && cue.timeSec <= state.currentTimeSec + 0.02) {
          state.firedCueIds.add(cue.id);
          executeCueAction(cue);
        }
      }
    }

    if (!state.hasBackingTrack && state.currentTimeSec >= maxDur) {
      state.currentTimeSec = maxDur;
      pausePlayback();
      renderAllMounts();
      return;
    }

    updateTransportDomOnly();
    updatePillDom();
    rafId = requestAnimationFrame(tickLoop);
  }

  function startPlayback(fromStartWithCountIn = false) {
    if (state.playing) return;
    const song = getActiveSong();
    const maxDur = Math.max(10, song.durationSec || 240);

    if (state.currentTimeSec >= maxDur - 0.1) {
      state.currentTimeSec = 0;
      state.firedCueIds.clear();
    }

    if (fromStartWithCountIn && song.countInSec > 0 && state.currentTimeSec === 0) {
      state.currentTimeSec = -song.countInSec;
      state.firedCueIds.clear();
    } else {
      markPassedCuesBefore(state.currentTimeSec);
      if (state.hasBackingTrack && backingAudio) {
        try {
          backingAudio.currentTime = Math.max(0, state.currentTimeSec);
          backingAudio.play().catch(() => {});
        } catch {}
      }
      if (song.autoMetronome && window.__ame200Metronome) {
        window.__ame200Metronome.start();
      }
    }

    state.playing = true;
    lastTickPerf = performance.now();
    if (!rafId) rafId = requestAnimationFrame(tickLoop);
    renderAllMounts();
    updatePillDom();
  }

  function pausePlayback() {
    state.playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (backingAudio && !backingAudio.paused) {
      try { backingAudio.pause(); } catch {}
    }
    const song = getActiveSong();
    if (song.autoMetronome && window.__ame200Metronome?.getState().playing) {
      window.__ame200Metronome.stop();
    }
    renderAllMounts();
    updatePillDom();
  }

  function stopAndResetPlayback() {
    pausePlayback();
    state.currentTimeSec = 0;
    state.firedCueIds.clear();
    state.lastFiredCueId = null;
    if (backingAudio) {
      try { backingAudio.currentTime = 0; } catch {}
    }
    renderAllMounts();
    updatePillDom();
  }

  function togglePlayback() {
    if (state.playing) pausePlayback();
    else startPlayback(state.currentTimeSec === 0);
  }

  // Practice a specific cue (e.g. 1:51 SOLO) with a 3-second pre-roll from 1:48!
  function testCueWithLeadIn(cueId, leadInSec = 3) {
    const song = getActiveSong();
    const cue = song.cues.find((c) => c.id === cueId);
    if (!cue) return;
    pausePlayback();
    const startAt = Math.max(0, cue.timeSec - leadInSec);
    seekToTime(startAt, startAt > 0);
    // Ensure the target cue itself is definitely armed to fire
    state.firedCueIds.delete(cue.id);
    startPlayback(false);
  }

  // ==========================================================================
  // 3. CSS Styles & Responsive UI Markup
  // ==========================================================================
  let inlineMountEl = null;
  let modalOverlayEl = null;
  let pillEl = null;

  function injectTimelineStyles() {
    if (document.getElementById("ame-song-styles")) return;
    const style = document.createElement("style");
    style.id = "ame-song-styles";
    style.textContent = `
      /* Top-Bar Quick Auto-Cue Pill (Classic UI + Modern/Stage Docked Header) */
      #ame-song-pill {
        position: fixed;
        top: 5px;
        left: 442px;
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
      #ame-song-pill:hover {
        border-color: #00ffb8;
        background: #222930;
        color: #00ffb8;
      }
      #ame-song-pill svg {
        width: 15px;
        height: 15px;
        color: var(--accent, #00ffb8);
      }
      #ame-song-pill.playing {
        border-color: var(--accent, #00ffb8) !important;
        background: rgba(0, 255, 184, 0.16) !important;
        color: var(--accent, #00ffb8) !important;
        box-shadow: 0 0 12px rgba(0, 255, 184, 0.25);
      }
      #ame-song-pill.imminent {
        border-color: #f59e0b !important;
        background: rgba(245, 158, 11, 0.2) !important;
        color: #fbbf24 !important;
      }

      body.ame-modern-body #ame-song-pill {
        position: static !important;
        height: 36px !important;
        border-radius: 8px !important;
        background: var(--bg-elevated) !important;
        border: 1px solid var(--border-subtle) !important;
        color: var(--text-primary) !important;
      }
      body.ame-modern-body #ame-song-pill.playing {
        border-color: var(--accent) !important;
        background: var(--accent-soft) !important;
        color: var(--accent) !important;
      }
      body.ame-modern-body #ame-song-pill.imminent {
        border-color: #f59e0b !important;
        background: rgba(245, 158, 11, 0.18) !important;
        color: #f59e0b !important;
      }

      /* Floating Modal (Classic UI & Quick Overlay) */
      #ame-song-modal {
        position: fixed;
        inset: 0;
        z-index: 99984;
        background: rgba(7, 10, 14, 0.84);
        backdrop-filter: blur(5px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 14px;
      }
      .ame-song-modal-card {
        width: 880px;
        max-width: 96vw;
        max-height: 92dvh;
        overflow-y: auto;
        border-radius: 16px;
        background: var(--bg-surface, #161b21);
        border: 1px solid var(--accent, #00ffb8);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72);
      }

      .ame-song-panel,
      .ame-song-panel *,
      .ame-song-panel *::before,
      .ame-song-panel *::after {
        box-sizing: border-box;
      }
      .ame-song-panel svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        display: inline-block;
      }
      .ame-song-panel {
        background: var(--bg-surface, #161b21);
        border: 1px solid var(--border-subtle, #28323d);
        border-radius: 16px;
        color: var(--text-primary, #f8fafc);
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        overflow: hidden;
      }
      .ame-song-modal-card .ame-song-panel {
        border: none;
        border-radius: 0;
      }

      .ame-sg-header {
        padding: 12px 16px;
        border-bottom: 1px solid var(--border-subtle, #28323d);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .ame-sg-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 800;
        font-size: 15px;
      }
      .ame-sg-title svg {
        width: 19px;
        height: 19px;
        color: var(--accent, #00ffb8);
      }
      .ame-sg-btn {
        height: 34px;
        padding: 0 12px;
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
      .ame-sg-btn:hover {
        border-color: var(--accent, #00ffb8);
      }
      .ame-sg-btn.primary {
        background: var(--accent, #00ffb8);
        border-color: var(--accent, #00ffb8);
        color: var(--accent-fg, #071914);
      }
      .ame-sg-btn.danger:hover {
        border-color: #ef4444;
        color: #ef4444;
      }
      .ame-sg-input,
      .ame-sg-select {
        height: 34px;
        padding: 0 10px;
        border-radius: 8px;
        border: 1px solid var(--border-strong, #384654);
        background: var(--bg-input, #101419);
        color: var(--text-primary, #f1f5f9);
        font-size: 12.5px;
        font-weight: 600;
        outline: none;
      }
      .ame-sg-input:focus,
      .ame-sg-select:focus {
        border-color: var(--accent, #00ffb8);
      }

      /* Hero Transport & Live Next-Cue Stage Banner */
      .ame-sg-hero {
        padding: 16px;
        background: radial-gradient(circle at 20% 20%, var(--accent-soft, rgba(0, 255, 184, 0.1)), transparent 65%),
                    var(--bg-input, #0f1318);
        border-bottom: 1px solid var(--border-subtle, #28323d);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .ame-sg-hero-top {
        display: grid;
        grid-template-columns: 1fr;
        gap: 14px;
        align-items: center;
      }
      @media (min-width: 720px) {
        .ame-sg-hero-top {
          grid-template-columns: auto 1fr;
        }
      }
      .ame-sg-clock-wrap {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ame-sg-clock {
        font-size: clamp(38px, 6vw, 54px);
        font-weight: 900;
        line-height: 1;
        letter-spacing: -0.03em;
        font-variant-numeric: tabular-nums;
        color: var(--text-primary, #ffffff);
      }
      .ame-sg-clock-total {
        font-size: 16px;
        font-weight: 700;
        color: var(--text-muted, #64748b);
        margin-left: 6px;
      }
      .ame-sg-transport-btns {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      /* Next Cue Countdown Card */
      .ame-sg-next-card {
        border-radius: 13px;
        border: 1.5px solid var(--border-strong, #364452);
        background: var(--bg-elevated, #1b222b);
        padding: 13px 16px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        transition: all 0.16s ease;
      }
      .ame-sg-next-card.countdown-warn {
        border-color: #f59e0b;
        background: rgba(245, 158, 11, 0.14);
        box-shadow: 0 0 22px rgba(245, 158, 11, 0.22);
      }
      .ame-sg-next-card.just-switched {
        border-color: #10b981;
        background: rgba(16, 185, 129, 0.18);
        box-shadow: 0 0 24px rgba(16, 185, 129, 0.28);
      }

      /* Scrubber Timeline with Visual Cue Pins */
      .ame-sg-timeline-wrap {
        position: relative;
        padding: 18px 0 6px;
        cursor: pointer;
        user-select: none;
      }
      .ame-sg-timeline-track {
        height: 12px;
        border-radius: 999px;
        background: var(--bg-elevated, #1e2630);
        border: 1px solid var(--border-strong, #364452);
        overflow: hidden;
        position: relative;
      }
      .ame-sg-timeline-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, var(--accent, #00ffb8), #38bdf8);
      }
      .ame-sg-pin {
        position: absolute;
        top: 0px;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        pointer-events: auto;
        cursor: pointer;
      }
      .ame-sg-pin-tag {
        font-size: 9.5px;
        font-weight: 800;
        padding: 1px 5px;
        border-radius: 4px;
        background: var(--bg-surface, #14191f);
        border: 1px solid var(--accent, #00ffb8);
        color: var(--accent, #00ffb8);
        white-space: nowrap;
        margin-bottom: 2px;
      }
      .ame-sg-pin-stem {
        width: 2px;
        height: 14px;
        background: var(--accent, #00ffb8);
      }

      /* Body Sections */
      .ame-sg-body {
        padding: 14px 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .ame-sg-card {
        background: var(--bg-elevated, #1b222b);
        border: 1px solid var(--border-subtle, #293440);
        border-radius: 12px;
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .ame-sg-lbl {
        font-size: 11px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted, #64748b);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }

      /* Cue Table / Cards */
      .ame-sg-cue-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ame-sg-cue-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1.5px solid var(--border-subtle, #283340);
        background: var(--bg-input, #10151b);
        transition: all 0.14s ease;
      }
      .ame-sg-cue-row.active-section {
        border-color: var(--accent, #00ffb8);
        background: var(--accent-soft, rgba(0, 255, 184, 0.12));
      }
      .ame-sg-cue-row.next-section {
        border-color: rgba(245, 158, 11, 0.65);
      }
      .ame-sg-time-badge {
        font-size: 15px;
        font-weight: 900;
        font-variant-numeric: tabular-nums;
        color: var(--accent, #00ffb8);
        background: var(--bg-elevated, #1c242e);
        border: 1px solid var(--border-strong, #384654);
        border-radius: 7px;
        padding: 4px 8px;
        width: 78px;
        text-align: center;
      }
    `;
    document.head.appendChild(style);
  }

  function buildNextCueInnerHtml() {
    const nowPerf = performance.now();
    const song = getActiveSong();
    const { activeCue, nextCue } = findActiveAndNextCue(Math.max(0, state.currentTimeSec));

    if (state.currentTimeSec < 0) {
      return `
        <div style="font-size:11.5px;font-weight:800;color:#f59e0b;text-transform:uppercase;letter-spacing:0.05em;">
          COUNT-IN PRE-ROLL
        </div>
        <div style="font-size:20px;font-weight:900;color:#fbbf24;">
          Song starts in ${Math.abs(state.currentTimeSec).toFixed(1)}s...
        </div>
        <div style="font-size:12.5px;color:var(--text-secondary,#94a3b8);">
          Hands on your guitar &mdash; auto-switching is armed!
        </div>
      `;
    }

    if (state.lastFiredCueId && nowPerf < state.lastFiredFlashUntil) {
      const fired = song.cues.find((c) => c.id === state.lastFiredCueId);
      if (fired) {
        return `
          <div style="font-size:11.5px;font-weight:800;color:#10b981;text-transform:uppercase;letter-spacing:0.05em;">
            ● AUTO-SWITCH TRIGGERED @ ${formatTime(fired.timeSec)}
          </div>
          <div style="font-size:20px;font-weight:900;color:#34d399;">
            ${escapeHtml(fired.label)} &rarr; ${escapeHtml(describeCueTarget(fired))}
          </div>
          <div style="font-size:12px;color:var(--text-secondary,#94a3b8);">
            ${nextCue ? `Next up @ ${formatTime(nextCue.timeSec)}: ${escapeHtml(nextCue.label)}` : "Final cue of song"}
          </div>
        `;
      }
    }

    const activeStr = activeCue
      ? `Current: <strong>${escapeHtml(activeCue.label)}</strong> (${escapeHtml(describeCueTarget(activeCue))})`
      : "Current: Waiting for first cue";

    if (!nextCue) {
      return `
        <div style="font-size:11.5px;font-weight:800;color:var(--text-muted,#64748b);text-transform:uppercase;">
          SONG AUTOMATION STATUS
        </div>
        <div style="font-size:17px;font-weight:800;">All ${song.cues.length} cues completed</div>
        <div style="font-size:12.5px;color:var(--text-secondary,#94a3b8);">${activeStr}</div>
      `;
    }

    const remain = Math.max(0, nextCue.timeSec - Math.max(0, state.currentTimeSec));
    const urgent = state.playing && remain <= 5.0;

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:11.5px;font-weight:800;color:${
          urgent ? "#fbbf24" : "var(--accent,#00ffb8)"
        };text-transform:uppercase;letter-spacing:0.05em;">
          ${urgent ? "⚡ GET READY — SWITCHING SOON!" : "UP NEXT (HANDS-FREE AUTO-SWITCH)"}
        </span>
        <span style="font-size:13px;font-weight:900;padding:2px 10px;border-radius:99px;background:${
          urgent ? "#f59e0b" : "var(--bg-input,#10151b)"
        };color:${urgent ? "#111" : "var(--accent,#00ffb8)"};font-variant-numeric:tabular-nums;">
          in ${remain.toFixed(1)}s (@ ${formatTime(nextCue.timeSec)})
        </span>
      </div>
      <div style="font-size:19px;font-weight:900;line-height:1.2;">
        ${escapeHtml(nextCue.label)} &rarr; <span style="color:var(--accent,#00ffb8);">${escapeHtml(
      describeCueTarget(nextCue)
    )}</span>
      </div>
      <div style="font-size:12px;color:var(--text-secondary,#94a3b8);">${activeStr}</div>
    `;
  }

  function buildSongPanelHtml(isModal) {
    const ICONS = window.AME200_ICONS?.UI || {};
    const song = getActiveSong();
    const maxDur = Math.max(10, song.durationSec || 240);
    const pct = Math.max(0, Math.min(100, (Math.max(0, state.currentTimeSec) / maxDur) * 100));
    const presets = getPresetCatalog();
    const blocks = getChainBlocksCatalog();
    const { activeCue, nextCue } = findActiveAndNextCue(Math.max(0, state.currentTimeSec));
    const remainNext = nextCue ? nextCue.timeSec - Math.max(0, state.currentTimeSec) : 999;
    const isWarn = state.playing && remainNext >= 0 && remainNext <= 5.0;
    const isFlashing = state.lastFiredCueId && performance.now() < state.lastFiredFlashUntil;

    const presetOptionsHtml = (selectedIdx) =>
      presets
        .map(
          (p) =>
            `<option value="${p.index}" ${p.index === selectedIdx ? "selected" : ""}>${p.code} — ${escapeHtml(
              p.name
            )}</option>`
        )
        .join("");

    const blockOptionsHtml = (selectedPos) =>
      blocks
        .map(
          (b) =>
            `<option value="${b.pos}" ${b.pos === selectedPos ? "selected" : ""}>#${b.pos + 1} ${escapeHtml(
              b.groupLabel
            )} (${escapeHtml(b.modelLabel)})</option>`
        )
        .join("");

    return `
      <div class="ame-song-panel">
        <div class="ame-sg-header">
          <div class="ame-sg-title">
            ${ICONS.timeline || ""}
            <span>Song Timeline &amp; Hands-Free Auto-Switch</span>
          </div>

          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <select class="ame-sg-select" data-sg-pick-song style="min-width:195px;">
              ${state.songs
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s.id)}" ${s.id === song.id ? "selected" : ""}>${escapeHtml(
                      s.title
                    )} (${s.cues.length} cues)</option>`
                )
                .join("")}
            </select>
            <button type="button" class="ame-sg-btn" data-sg-new-song title="Create New Song">${
              ICONS.plus || "+"
            } New Song</button>
            ${
              state.songs.length > 1
                ? `<button type="button" class="ame-sg-btn danger" data-sg-del-song title="Delete Current Song">${
                    ICONS.trash || "Del"
                  }</button>`
                : ""
            }
            ${
              isModal
                ? `<button type="button" class="ame-sg-btn" data-sg-close-modal title="Close">${
                    ICONS.close || "✕"
                  }</button>`
                : ""
            }
          </div>
        </div>

        <div class="ame-sg-hero">
          <div class="ame-sg-hero-top">
            <div class="ame-sg-clock-wrap">
              <div>
                <span class="ame-sg-clock" data-sg-clock>${formatTime(state.currentTimeSec, true)}</span>
                <span class="ame-sg-clock-total">/ ${formatTime(maxDur)}</span>
              </div>
              <div class="ame-sg-transport-btns">
                <button type="button" class="ame-sg-btn primary" style="height:40px;padding:0 18px;font-size:13.5px;" data-sg-play-toggle>
                  ${state.playing ? `${ICONS.pause || "❚❚"} Pause` : `${ICONS.play || "▶"} Play Song`}
                </button>
                <button type="button" class="ame-sg-btn" style="height:40px;" data-sg-stop title="Stop &amp; Reset to 0:00">
                  ${ICONS.stop || "■"} Reset
                </button>
                <button type="button" class="ame-sg-btn" style="height:40px;" data-sg-nudge="-5" title="Rewind 5 seconds">-5s</button>
                <button type="button" class="ame-sg-btn" style="height:40px;" data-sg-nudge="5" title="Forward 5 seconds">+5s</button>
              </div>
            </div>

            <div class="ame-sg-next-card ${isFlashing ? "just-switched" : isWarn ? "countdown-warn" : ""}" data-sg-next-card>
              ${buildNextCueInnerHtml()}
            </div>
          </div>

          <div class="ame-sg-timeline-wrap" data-sg-scrub-bar title="Click anywhere on timeline to jump to that song position">
            ${song.cues
              .map((c) => {
                const leftPct = Math.max(1, Math.min(99, (c.timeSec / maxDur) * 100));
                return `
                  <div class="ame-sg-pin" style="left:${leftPct.toFixed(2)}%;" data-sg-pin-sec="${c.timeSec}" title="${formatTime(
                  c.timeSec
                )} — ${escapeHtml(c.label)}">
                    <span class="ame-sg-pin-tag">${formatTime(c.timeSec)} ${escapeHtml(c.label.slice(0, 10))}</span>
                    <span class="ame-sg-pin-stem"></span>
                  </div>`;
              })
              .join("")}
            <div class="ame-sg-timeline-track">
              <div class="ame-sg-timeline-fill" data-sg-progress-fill style="width:${pct.toFixed(2)}%;"></div>
            </div>
          </div>
        </div>

        <div class="ame-sg-body">
          <!-- Song Settings & Optional MP3/WAV Backing Track Bar -->
          <div class="ame-sg-card">
            <div class="ame-sg-lbl">
              <span>Song Setup &amp; Optional Backing Track Audio</span>
              <div style="display:flex;gap:6px;">
                <button type="button" class="ame-sg-btn" style="height:26px;padding:0 9px;font-size:11px;" data-sg-export-json>
                  ${ICONS.download || ""} Export Setlist
                </button>
                <button type="button" class="ame-sg-btn" style="height:26px;padding:0 9px;font-size:11px;" data-sg-import-json>
                  ${ICONS.upload || ""} Import Setlist
                </button>
              </div>
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
              <label style="display:flex;flex-direction:column;gap:4px;flex:1 1 180px;">
                <span style="font-size:11px;color:var(--text-secondary,#94a3b8);">Song Title</span>
                <input type="text" class="ame-sg-input" data-sg-song-title value="${escapeHtml(song.title)}" maxlength="48" />
              </label>

              <label style="display:flex;flex-direction:column;gap:4px;width:96px;">
                <span style="font-size:11px;color:var(--text-secondary,#94a3b8);">Length (M:SS)</span>
                <input type="text" class="ame-sg-input" data-sg-song-dur value="${formatTime(maxDur)}" ${
      state.hasBackingTrack ? "disabled title='Synced to Backing Track length'" : ""
    } />
              </label>

              <label style="display:flex;flex-direction:column;gap:4px;width:116px;">
                <span style="font-size:11px;color:var(--text-secondary,#94a3b8);">Start Count-In</span>
                <select class="ame-sg-select" data-sg-countin>
                  <option value="0" ${song.countInSec === 0 ? "selected" : ""}>Instant (0s)</option>
                  <option value="2" ${song.countInSec === 2 ? "selected" : ""}>2 Seconds</option>
                  <option value="4" ${song.countInSec === 4 ? "selected" : ""}>4 Seconds</option>
                </select>
              </label>

              <div style="display:flex;flex-direction:column;gap:4px;flex:1 1 230px;">
                <span style="font-size:11px;color:var(--text-secondary,#94a3b8);">
                  Backing Track ${state.hasBackingTrack ? `(${escapeHtml(state.backingFileName)})` : "(Optional MP3 / WAV)"}
                </span>
                <div style="display:flex;gap:6px;align-items:center;">
                  <button type="button" class="ame-sg-btn" style="flex:1;" data-sg-load-audio>
                    ${ICONS.music || ""} ${state.hasBackingTrack ? "Change Audio..." : "Load Song MP3 / WAV"}
                  </button>
                  ${
                    state.hasBackingTrack
                      ? `<input type="range" min="0" max="100" value="${state.backingVolume}" data-sg-audio-vol title="Backing Track Volume" style="width:74px;accent-color:var(--accent,#00ffb8);" />
                         <button type="button" class="ame-sg-btn danger" data-sg-clear-audio title="Remove audio">${
                           ICONS.close || "✕"
                         }</button>`
                      : ""
                  }
                </div>
              </div>
            </div>

            <label style="display:inline-flex;align-items:center;gap:7px;font-size:12px;color:var(--text-secondary,#94a3b8);cursor:pointer;">
              <input type="checkbox" data-sg-autometro ${song.autoMetronome ? "checked" : ""} style="accent-color:var(--accent,#00ffb8);" />
              <span>Auto-start / stop Studio Metronome when Song Timer plays</span>
            </label>
          </div>

          <!-- Add New Auto-Switch Cue Form -->
          <div class="ame-sg-card">
            <div class="ame-sg-lbl">
              <span>Add Auto-Switch Cue (e.g. Time <code>1:51</code> &rarr; Label <code>SOLO</code> &rarr; Target Preset)</span>
              <button type="button" class="ame-sg-btn" style="height:26px;padding:0 10px;font-size:11px;" data-sg-capture-now title="Copy current playback timestamp into the Time box">
                Use Current Time (${formatTime(Math.max(0, state.currentTimeSec), true)})
              </button>
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <input type="text" class="ame-sg-input" data-sg-new-time value="${escapeHtml(
                state.draftTimeStr
              )}" placeholder="1:51" style="width:86px;text-align:center;font-weight:800;" title="Timestamp (M:SS or M:SS.d, e.g. 1:51)" />

              <input type="text" class="ame-sg-input" data-sg-new-label value="${escapeHtml(
                state.draftLabel
              )}" placeholder="Section (e.g. SOLO)" maxlength="26" style="flex:1 1 130px;" />

              <select class="ame-sg-select" data-sg-new-type style="width:155px;">
                <option value="preset" ${state.draftType === "preset" ? "selected" : ""}>Switch Preset</option>
                <option value="block" ${state.draftType === "block" ? "selected" : ""}>Toggle Block ON/OFF</option>
              </select>

              ${
                state.draftType === "preset"
                  ? `<select class="ame-sg-select" data-sg-new-preset style="flex:1 1 190px;">
                       ${presetOptionsHtml(state.draftPresetIndex)}
                     </select>`
                  : `<select class="ame-sg-select" data-sg-new-blkpos style="flex:1 1 155px;">
                       ${blockOptionsHtml(state.draftBlockPos)}
                     </select>
                     <select class="ame-sg-select" data-sg-new-blkst style="width:84px;">
                       <option value="1" ${state.draftBlockState === 1 ? "selected" : ""}>ON</option>
                       <option value="0" ${state.draftBlockState === 0 ? "selected" : ""}>OFF</option>
                     </select>`
              }

              <button type="button" class="ame-sg-btn primary" data-sg-add-cue>
                ${ICONS.plus || "+"} Add Cue
              </button>
            </div>
          </div>

          <!-- Programmed Cues List -->
          <div class="ame-sg-card">
            <div class="ame-sg-lbl">
              <span>Programmed Song Cues (${song.cues.length}) &mdash; Sorted by Song Timestamp</span>
              <span>Tip: Tap <strong>Test (-3s)</strong> to rehearse any transition!</span>
            </div>

            ${
              song.cues.length === 0
                ? `<div style="padding:20px;text-align:center;color:var(--text-muted,#64748b);font-size:13px;">
                     No cues in this song yet. Enter a timestamp like <strong>1:51</strong> above and tap <strong>+ Add Cue</strong>.
                   </div>`
                : `<div class="ame-sg-cue-list">
                     ${song.cues
                       .map((cue) => {
                         const isActive = activeCue && activeCue.id === cue.id && state.currentTimeSec >= 0;
                         const isNext = nextCue && nextCue.id === cue.id;
                         return `
                           <div class="ame-sg-cue-row ${isActive ? "active-section" : isNext ? "next-section" : ""}" data-sg-cue-row="${escapeHtml(
                           cue.id
                         )}">
                             <div style="display:flex;align-items:center;gap:8px;flex:1 1 260px;flex-wrap:wrap;">
                               <input type="text" class="ame-sg-time-badge" data-sg-edit-time="${escapeHtml(
                                 cue.id
                               )}" value="${formatTime(
                           cue.timeSec,
                           cue.timeSec % 1 !== 0
                         )}" title="Edit cue timestamp (e.g. 1:51)" />

                               <input type="text" class="ame-sg-input" data-sg-edit-label="${escapeHtml(
                                 cue.id
                               )}" value="${escapeHtml(
                           cue.label
                         )}" maxlength="26" style="width:145px;font-weight:700;" />

                               <select class="ame-sg-select" data-sg-edit-type="${escapeHtml(cue.id)}" style="width:140px;">
                                 <option value="preset" ${cue.type === "preset" ? "selected" : ""}>Switch Preset</option>
                                 <option value="block" ${cue.type === "block" ? "selected" : ""}>Block ON/OFF</option>
                               </select>

                               ${
                                 cue.type === "preset"
                                   ? `<select class="ame-sg-select" data-sg-edit-preset="${escapeHtml(
                                       cue.id
                                     )}" style="flex:1 1 175px;">
                                        ${presetOptionsHtml(cue.presetIndex || 0)}
                                      </select>`
                                   : `<select class="ame-sg-select" data-sg-edit-blkpos="${escapeHtml(
                                       cue.id
                                     )}" style="flex:1 1 145px;">
                                        ${blockOptionsHtml(cue.blockPos || 0)}
                                      </select>
                                      <select class="ame-sg-select" data-sg-edit-blkst="${escapeHtml(
                                        cue.id
                                      )}" style="width:76px;">
                                        <option value="1" ${cue.blockState ? "selected" : ""}>ON</option>
                                        <option value="0" ${!cue.blockState ? "selected" : ""}>OFF</option>
                                      </select>`
                               }
                             </div>

                             <div style="display:flex;align-items:center;gap:6px;">
                               <button type="button" class="ame-sg-btn" data-sg-test-cue="${escapeHtml(
                                 cue.id
                               )}" title="Jump 3 seconds before ${formatTime(cue.timeSec)} and play through the auto-switch">
                                 ${ICONS.play || "▶"} Test (-3s)
                               </button>
                               <button type="button" class="ame-sg-btn" data-sg-fire-now="${escapeHtml(
                                 cue.id
                               )}" title="Trigger this switch right now">
                                 Fire
                               </button>
                               <button type="button" class="ame-sg-btn danger" data-sg-del-cue="${escapeHtml(
                                 cue.id
                               )}" title="Delete cue">
                                 ${ICONS.trash || "✕"}
                               </button>
                             </div>
                           </div>
                         `;
                       })
                       .join("")}
                   </div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // 4. Incremental 60fps Transport DOM Updates & Event Wiring
  // ==========================================================================
  function getActiveRoots() {
    const out = [];
    if (inlineMountEl && document.body.contains(inlineMountEl)) out.push(inlineMountEl);
    if (modalOverlayEl && document.body.contains(modalOverlayEl)) out.push(modalOverlayEl);
    return out;
  }

  function updateTransportDomOnly() {
    const song = getActiveSong();
    const maxDur = Math.max(10, song.durationSec || 240);
    const pct = Math.max(0, Math.min(100, (Math.max(0, state.currentTimeSec) / maxDur) * 100));
    const { nextCue } = findActiveAndNextCue(Math.max(0, state.currentTimeSec));
    const remainNext = nextCue ? nextCue.timeSec - Math.max(0, state.currentTimeSec) : 999;
    const isWarn = state.playing && remainNext >= 0 && remainNext <= 5.0;
    const isFlashing = state.lastFiredCueId && performance.now() < state.lastFiredFlashUntil;

    for (const root of getActiveRoots()) {
      const clk = root.querySelector("[data-sg-clock]");
      if (clk) clk.textContent = formatTime(state.currentTimeSec, true);

      const fill = root.querySelector("[data-sg-progress-fill]");
      if (fill) fill.style.width = `${pct.toFixed(2)}%`;

      const nextCard = root.querySelector("[data-sg-next-card]");
      if (nextCard) {
        nextCard.classList.toggle("countdown-warn", !isFlashing && isWarn);
        nextCard.classList.toggle("just-switched", !!isFlashing);
        nextCard.innerHTML = buildNextCueInnerHtml();
      }

      const capBtn = root.querySelector("[data-sg-capture-now]");
      if (capBtn) {
        capBtn.textContent = `Use Current Time (${formatTime(Math.max(0, state.currentTimeSec), true)})`;
      }
    }
  }

  function renderCueRowsHighlightOnly() {
    const { activeCue, nextCue } = findActiveAndNextCue(Math.max(0, state.currentTimeSec));
    for (const root of getActiveRoots()) {
      root.querySelectorAll("[data-sg-cue-row]").forEach((row) => {
        const cid = row.dataset.sgCueRow;
        const isAct = activeCue && activeCue.id === cid && state.currentTimeSec >= 0;
        const isNxt = nextCue && nextCue.id === cid;
        row.classList.toggle("active-section", !!isAct);
        row.classList.toggle("next-section", !isAct && !!isNxt);
      });
    }
  }

  function bindPanelEvents(container, isModal) {
    const song = getActiveSong();

    if (isModal) {
      container.querySelector("[data-sg-close-modal]")?.addEventListener("click", () => closeModal());
    }

    // Song Selector, New Song, Delete Song
    container.querySelector("[data-sg-pick-song]")?.addEventListener("change", (e) => {
      stopAndResetPlayback();
      state.activeSongId = e.target.value;
      sortSongCues(getActiveSong());
      persistSetlist();
      renderAllMounts();
    });

    container.querySelector("[data-sg-new-song]")?.addEventListener("click", () => {
      stopAndResetPlayback();
      const newSong = {
        id: uid("song"),
        title: `Song ${state.songs.length + 1}`,
        durationSec: 240,
        countInSec: 0,
        autoMetronome: false,
        cues: [
          { id: uid("cue"), timeSec: 0, label: "INTRO", type: "preset", presetIndex: 0, blockPos: 0, blockState: 1 },
          { id: uid("cue"), timeSec: 111, label: "SOLO", type: "preset", presetIndex: 2, blockPos: 1, blockState: 1 }
        ]
      };
      state.songs.push(newSong);
      state.activeSongId = newSong.id;
      persistSetlist();
      renderAllMounts();
    });

    container.querySelector("[data-sg-del-song]")?.addEventListener("click", () => {
      if (state.songs.length <= 1) return;
      if (!window.confirm(`Delete song "${song.title}"?`)) return;
      stopAndResetPlayback();
      state.songs = state.songs.filter((s) => s.id !== song.id);
      state.activeSongId = state.songs[0].id;
      persistSetlist();
      renderAllMounts();
    });

    // Transport Controls
    container.querySelector("[data-sg-play-toggle]")?.addEventListener("click", () => togglePlayback());
    container.querySelector("[data-sg-stop]")?.addEventListener("click", () => stopAndResetPlayback());

    container.querySelectorAll("[data-sg-nudge]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const delta = Number(btn.dataset.sgNudge);
        seekToTime(Math.max(0, state.currentTimeSec) + delta, false);
      });
    });

    // Timeline Scrubber & Pin Jump
    const scrubBar = container.querySelector("[data-sg-scrub-bar]");
    if (scrubBar) {
      scrubBar.addEventListener("click", (e) => {
        const pin = e.target.closest("[data-sg-pin-sec]");
        if (pin) {
          e.stopPropagation();
          seekToTime(Number(pin.dataset.sgPinSec), false);
          return;
        }
        const rect = scrubBar.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const maxDur = Math.max(10, song.durationSec || 240);
        seekToTime(ratio * maxDur, false);
      });
    }

    // Song Metadata & Backing Track
    container.querySelector("[data-sg-song-title]")?.addEventListener("change", (e) => {
      song.title = e.target.value.trim() || "Untitled Song";
      persistSetlist();
      renderAllMounts();
    });

    container.querySelector("[data-sg-song-dur]")?.addEventListener("change", (e) => {
      song.durationSec = Math.max(10, Math.round(parseTimeInput(e.target.value, song.durationSec)));
      persistSetlist();
      renderAllMounts();
    });

    container.querySelector("[data-sg-countin]")?.addEventListener("change", (e) => {
      song.countInSec = Number(e.target.value) || 0;
      persistSetlist();
    });

    container.querySelector("[data-sg-autometro]")?.addEventListener("change", (e) => {
      song.autoMetronome = e.target.checked;
      persistSetlist();
    });

    container.querySelector("[data-sg-load-audio]")?.addEventListener("click", () => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = "audio/*,.mp3,.wav,.ogg,.m4a,.flac";
      inp.onchange = () => loadBackingTrackFile(inp.files?.[0]);
      inp.click();
    });

    container.querySelector("[data-sg-audio-vol]")?.addEventListener("input", (e) => {
      state.backingVolume = Number(e.target.value);
      if (backingAudio) backingAudio.volume = Math.max(0, Math.min(1, state.backingVolume / 100));
    });

    container.querySelector("[data-sg-clear-audio]")?.addEventListener("click", () => clearBackingTrack());

    // Setlist JSON Export / Import
    container.querySelector("[data-sg-export-json]")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify({ version: 1, songs: state.songs }, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "AME200-Song-Setlist.json";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 1500);
    });

    container.querySelector("[data-sg-import-json]")?.addEventListener("click", () => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = ".json,application/json";
      inp.onchange = async () => {
        const f = inp.files?.[0];
        if (!f) return;
        try {
          const parsed = JSON.parse(await f.text());
          if (Array.isArray(parsed.songs) && parsed.songs.length > 0) {
            stopAndResetPlayback();
            state.songs = parsed.songs;
            state.activeSongId = state.songs[0].id;
            sortSongCues(getActiveSong());
            persistSetlist();
            renderAllMounts();
          }
        } catch {}
      };
      inp.click();
    });

    // Add New Cue Form
    container.querySelector("[data-sg-capture-now]")?.addEventListener("click", () => {
      state.draftTimeStr = formatTime(Math.max(0, state.currentTimeSec), true);
      renderAllMounts();
    });

    container.querySelector("[data-sg-new-time]")?.addEventListener("input", (e) => {
      state.draftTimeStr = e.target.value;
    });

    container.querySelector("[data-sg-new-label]")?.addEventListener("input", (e) => {
      state.draftLabel = e.target.value;
    });

    container.querySelector("[data-sg-new-type]")?.addEventListener("change", (e) => {
      state.draftType = e.target.value;
      renderAllMounts();
    });

    container.querySelector("[data-sg-new-preset]")?.addEventListener("change", (e) => {
      state.draftPresetIndex = Number(e.target.value) || 0;
    });

    container.querySelector("[data-sg-new-blkpos]")?.addEventListener("change", (e) => {
      state.draftBlockPos = Number(e.target.value) || 0;
    });

    container.querySelector("[data-sg-new-blkst]")?.addEventListener("change", (e) => {
      state.draftBlockState = Number(e.target.value);
    });

    container.querySelector("[data-sg-add-cue]")?.addEventListener("click", () => {
      const timeSec = parseTimeInput(state.draftTimeStr, 0);
      const newCue = {
        id: uid("cue"),
        timeSec,
        label: (state.draftLabel || "CUE").trim() || "CUE",
        type: state.draftType,
        presetIndex: state.draftPresetIndex,
        blockPos: state.draftBlockPos,
        blockState: state.draftBlockState
      };
      song.cues.push(newCue);
      if (timeSec + 15 > song.durationSec && !state.hasBackingTrack) {
        song.durationSec = Math.ceil(timeSec + 30);
      }
      sortSongCues(song);
      markPassedCuesBefore(Math.max(0, state.currentTimeSec));
      persistSetlist();
      renderAllMounts();
    });

    // Existing Cue Edits & Actions
    container.querySelectorAll("[data-sg-edit-time]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const cue = song.cues.find((c) => c.id === inp.dataset.sgEditTime);
        if (!cue) return;
        cue.timeSec = parseTimeInput(inp.value, cue.timeSec);
        if (cue.timeSec + 10 > song.durationSec && !state.hasBackingTrack) {
          song.durationSec = Math.ceil(cue.timeSec + 30);
        }
        sortSongCues(song);
        markPassedCuesBefore(Math.max(0, state.currentTimeSec));
        persistSetlist();
        renderAllMounts();
      });
    });

    container.querySelectorAll("[data-sg-edit-label]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const cue = song.cues.find((c) => c.id === inp.dataset.sgEditLabel);
        if (!cue) return;
        cue.label = inp.value.trim() || "CUE";
        persistSetlist();
        renderAllMounts();
      });
    });

    container.querySelectorAll("[data-sg-edit-type]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const cue = song.cues.find((c) => c.id === sel.dataset.sgEditType);
        if (!cue) return;
        cue.type = sel.value;
        persistSetlist();
        renderAllMounts();
      });
    });

    container.querySelectorAll("[data-sg-edit-preset]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const cue = song.cues.find((c) => c.id === sel.dataset.sgEditPreset);
        if (!cue) return;
        cue.presetIndex = Number(sel.value) || 0;
        persistSetlist();
        updateTransportDomOnly();
      });
    });

    container.querySelectorAll("[data-sg-edit-blkpos]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const cue = song.cues.find((c) => c.id === sel.dataset.sgEditBlkpos);
        if (!cue) return;
        cue.blockPos = Number(sel.value) || 0;
        persistSetlist();
        updateTransportDomOnly();
      });
    });

    container.querySelectorAll("[data-sg-edit-blkst]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const cue = song.cues.find((c) => c.id === sel.dataset.sgEditBlkst);
        if (!cue) return;
        cue.blockState = Number(sel.value);
        persistSetlist();
        updateTransportDomOnly();
      });
    });

    container.querySelectorAll("[data-sg-test-cue]").forEach((btn) => {
      btn.addEventListener("click", () => testCueWithLeadIn(btn.dataset.sgTestCue, 3));
    });

    container.querySelectorAll("[data-sg-fire-now]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cue = song.cues.find((c) => c.id === btn.dataset.sgFireNow);
        if (cue) executeCueAction(cue);
      });
    });

    container.querySelectorAll("[data-sg-del-cue]").forEach((btn) => {
      btn.addEventListener("click", () => {
        song.cues = song.cues.filter((c) => c.id !== btn.dataset.sgDelCue);
        persistSetlist();
        renderAllMounts();
      });
    });
  }

  function renderAllMounts() {
    if (inlineMountEl && document.body.contains(inlineMountEl)) {
      inlineMountEl.innerHTML = buildSongPanelHtml(false);
      bindPanelEvents(inlineMountEl, false);
    }
    if (modalOverlayEl && document.body.contains(modalOverlayEl)) {
      const card = modalOverlayEl.querySelector(".ame-song-modal-card");
      if (card) {
        card.innerHTML = buildSongPanelHtml(true);
        bindPanelEvents(card, true);
      }
    }
  }

  // ==========================================================================
  // 5. Top-Bar Quick Pill & Modal Lifecycle
  // ==========================================================================
  function updatePillDom() {
    if (!pillEl) return;
    const ICONS = window.AME200_ICONS?.UI || {};
    const { nextCue } = findActiveAndNextCue(Math.max(0, state.currentTimeSec));
    const remain = nextCue ? nextCue.timeSec - Math.max(0, state.currentTimeSec) : 999;
    const imminent = state.playing && remain >= 0 && remain <= 5.0;

    pillEl.classList.toggle("playing", state.playing);
    pillEl.classList.toggle("imminent", imminent);

    if (state.playing) {
      const nextLbl = nextCue ? ` • ${formatTime(nextCue.timeSec)} ${nextCue.label.slice(0, 8)}` : "";
      pillEl.innerHTML = `${ICONS.play || "▶"}<span>${formatTime(state.currentTimeSec)}${escapeHtml(nextLbl)}</span>`;
    } else {
      pillEl.innerHTML = `${ICONS.timeline || ""}<span>Auto-Cue</span>`;
    }
  }

  function openModal() {
    injectTimelineStyles();
    if (modalOverlayEl && document.body.contains(modalOverlayEl)) return;
    state.modalOpen = true;
    modalOverlayEl = document.createElement("div");
    modalOverlayEl.id = "ame-song-modal";
    modalOverlayEl.innerHTML = `<div class="ame-song-modal-card"></div>`;
    modalOverlayEl.addEventListener("click", (e) => {
      if (e.target === modalOverlayEl) closeModal();
    });
    document.body.appendChild(modalOverlayEl);
    renderAllMounts();
  }

  function closeModal() {
    state.modalOpen = false;
    if (modalOverlayEl) {
      modalOverlayEl.remove();
      modalOverlayEl = null;
    }
  }

  function toggleModalOrPlay() {
    if (inlineMountEl && document.body.contains(inlineMountEl)) {
      togglePlayback();
      return;
    }
    if (state.modalOpen) closeModal();
    else openModal();
  }

  function mountInline(containerEl) {
    if (!containerEl) return;
    injectTimelineStyles();
    inlineMountEl = containerEl;
    renderAllMounts();
  }

  function initSongAutomation() {
    injectTimelineStyles();

    pillEl = document.createElement("button");
    pillEl.id = "ame-song-pill";
    pillEl.type = "button";
    pillEl.title = "Song Timeline & Hands-Free Auto-Switch (Alt+S)";
    pillEl.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleModalOrPlay();
    });
    document.body.appendChild(pillEl);
    updatePillDom();

    window.addEventListener("keydown", (e) => {
      if (e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        toggleModalOrPlay();
      } else if (e.key === "Escape" && state.modalOpen) {
        closeModal();
      }
    });
  }

  window.__ame200SongTimeline = {
    mountInline,
    openModal,
    closeModal,
    start: () => startPlayback(false),
    pause: pausePlayback,
    stop: stopAndResetPlayback,
    seekToTime,
    testCueWithLeadIn,
    refreshUi: renderAllMounts,
    getState: () => ({
      playing: state.playing,
      currentTimeSec: state.currentTimeSec,
      activeSong: getActiveSong()
    })
  };

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", initSongAutomation);
  } else {
    initSongAutomation();
  }
})();
