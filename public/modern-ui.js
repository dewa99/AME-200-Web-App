/**
 * AME-200 Studio Web — Modern Mobile-First Responsive UI, Stage Footswitch UI & Theme Switcher
 */
(function () {
  "use strict";

  const CAT = window.AME200_CATALOG;
  const ICONS = window.AME200_ICONS;
  const ipc = window.electron.ipcRenderer;

  if (!CAT || !ICONS || !ipc) {
    console.error("[ModernUI] Missing catalog, icons, or ipcRenderer bridge.");
    return;
  }

  const THEMES = [
    { id: "cyber-mint", name: "Cyber Mint", color: "#00ffb8", bg: "#0b0f14" },
    { id: "tube-amber", name: "Tube Amber", color: "#f59e0b", bg: "#120f0c" },
    { id: "midnight-violet", name: "Midnight Violet", color: "#a855f7", bg: "#0c0d1a" },
    { id: "crimson-gain", name: "Crimson Gain", color: "#f43f5e", bg: "#100c0e" },
    { id: "daylight-studio", name: "Daylight Studio", color: "#2563eb", bg: "#eef2f6" }
  ];

  // ==========================================================================
  // 1. Reactive Application State
  // ==========================================================================
  const initialUiMode = localStorage.getItem("ame200_ui_mode") || "modern";
  const initialTheme = localStorage.getItem("ame200_theme") || "cyber-mint";

  const app = {
    uiMode: initialUiMode === "stage" ? "stage" : "modern", // "modern" | "stage"
    activeTab: initialUiMode === "stage" ? "stage" : "tone", // "tone" | "presets" | "stage" | "system"
    theme: initialTheme,
    locale: localStorage.getItem("locale") || "en",

    // Connection & Device Info
    usbStatus: false,
    demoMode: false,
    deviceVersion: "0.0.0",
    firmwareVersion: "V1.2.6",
    appVersion: "1.2.6",

    // Loader & Toast
    loaderText: "",
    toastText: "",
    toastTimer: null,

    // Device Global Settings
    currentPresetIndex: 0,
    globalBpmStatus: false,
    globalBpmFloat: (120 - 40) / 220,
    cabSw: true,
    usbAudioWetL: 80,
    usbAudioWetR: 80,
    usbAudioPlaybackL: 80,
    usbAudioPlaybackR: 80,

    // Presets, IRs, ADTs
    devicePresetList: Array.from({ length: 200 }, () => "Empty"),
    localPresetList: [],
    irList: Array.from({ length: 20 }, (_, i) => ({ status: 0, name: `3rd_${i + 1} empty` })),
    adtList: Array.from({ length: 10 }, () => ({ status: 0, name: "Empty" })),
    copiedPresetIndex: -1,

    // Preset UI Filters
    presetSourceTab: "device", // "device" | "local"
    presetSearch: "",
    presetBankGroup: -1, // -1 = all, 0 = 01-10, 1 = 11-20, 2 = 21-30, 3 = 31-40, 4 = 41-50

    // Active Preset Chain & Editor
    selectedFxPos: 0,
    acSubTab: "amp", // "amp" | "cab" when editing E_AMP_CAB (1500)
    modelSearch: "",
    presetData: {
      presetName: "Empty",
      presetBpm: (120 - 40) / 220,
      effectNum: 0,
      effectList: Array.from({ length: 12 }, () => ({
        effectIndex: 0,
        effectParamNum: 0,
        effectStatus: 0,
        effectSubStatus: 0,
        effectParamVal: new Array(15).fill(0)
      }))
    }
  };

  // ==========================================================================
  // 2. Helpers: i18n, Formatting, Binary Parsing & CPU Math
  // ==========================================================================
  function t(key, vars) {
    const dict = CAT.messages[app.locale] || CAT.messages.en;
    let str = dict[key] !== undefined ? dict[key] : CAT.messages.en[key] !== undefined ? CAT.messages.en[key] : key;
    if (vars && typeof str === "string") {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replace(`\${${k}}`, String(v));
      }
    }
    return str;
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

  const bpmToFloat = (bpm) => (bpm - 40) / 220;
  const floatToBpm = (fl) => Math.round(fl * 220 + 40);
  const getActiveBpm = () => floatToBpm(app.globalBpmStatus ? app.globalBpmFloat : app.presetData.presetBpm);

  function showLoader(text) {
    app.loaderText = text;
    renderOverlays();
  }

  function hideLoader() {
    app.loaderText = "";
    renderOverlays();
  }

  function showToast(msg) {
    app.toastText = msg;
    if (app.toastTimer) clearTimeout(app.toastTimer);
    renderOverlays();
    app.toastTimer = setTimeout(() => {
      app.toastText = "";
      renderOverlays();
    }, 2600);
  }

  function parseEffectBytes(bytes) {
    const u8 = new Uint8Array(bytes);
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const fx = {
      effectIndex: view.getUint16(0, true),
      effectParamNum: view.getUint8(2),
      effectStatus: view.getUint8(3),
      effectSubStatus: view.getUint8(4),
      effectParamVal: new Array(15).fill(0)
    };
    for (let i = 0; i < 15; i++) fx.effectParamVal[i] = view.getFloat32(8 + i * 4, true);
    return fx;
  }

  function effectToBuffer(fx) {
    const u8 = new Uint8Array(68);
    const view = new DataView(u8.buffer);
    view.setUint16(0, fx.effectIndex, true);
    view.setUint8(2, fx.effectParamNum);
    view.setUint8(3, fx.effectStatus);
    view.setUint8(4, fx.effectSubStatus || 0);
    for (let i = 0; i < 15; i++) view.setFloat32(8 + i * 4, fx.effectParamVal[i] || 0, true);
    return [...u8];
  }

  function templateToEffectBuffer(tpl, status = 1) {
    const u8 = new Uint8Array(68);
    const view = new DataView(u8.buffer);
    view.setUint16(0, tpl.effect_index, true);
    view.setUint8(2, tpl.effect_param_num);
    view.setUint8(3, status);
    view.setUint8(4, 0);
    for (let i = 0; i < 15; i++) {
      if (i < tpl.effect_param_num) {
        const p = tpl.effect_param_list[i];
        const val = Math.max(0, Math.min(CAT.fxParamValToFloat(p.default, p), 1));
        view.setFloat32(8 + i * 4, val, true);
      } else {
        view.setFloat32(8 + i * 4, 0, true);
      }
    }
    return [...u8];
  }

  function parsePresetBytes(rawArr) {
    const u8 = new Uint8Array(rawArr);
    if (u8.length < 852) return;
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let name = "";
    for (let i = 0; i < 28; i++) {
      const c = view.getUint8(i);
      if (c === 0) break;
      name += String.fromCharCode(c);
    }
    app.presetData.presetName = name || "Empty";
    app.presetData.presetBpm = view.getFloat32(28, true);
    app.presetData.effectNum = Math.min(12, view.getUint8(32));
    app.presetData.effectList = Array.from({ length: 12 }, (_, i) => {
      const off = 36 + i * 68;
      const fx = {
        effectIndex: view.getUint16(off, true),
        effectParamNum: view.getUint8(off + 2),
        effectStatus: view.getUint8(off + 3),
        effectSubStatus: view.getUint8(off + 4),
        effectParamVal: new Array(15).fill(0)
      };
      for (let j = 0; j < 15; j++) fx.effectParamVal[j] = view.getFloat32(off + 8 + j * 4, true);
      return fx;
    });
    if (app.selectedFxPos >= app.presetData.effectNum) {
      app.selectedFxPos = 0;
    }
    app.devicePresetList[app.currentPresetIndex] = app.presetData.presetName;
  }

  function serializeEmptyPreset() {
    const buf = new ArrayBuffer(852);
    const view = new DataView(buf);
    const nameBytes = new TextEncoder().encode("Empty");
    for (let i = 0; i < nameBytes.length; i++) view.setUint8(i, nameBytes[i]);
    view.setFloat32(28, bpmToFloat(120), true);
    view.setUint8(32, 0);
    return [...new Uint8Array(buf)];
  }

  function parseSettingBytes(arr) {
    const u8 = new Uint8Array(arr);
    if (u8.length < 90) return;
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    app.currentPresetIndex = view.getUint8(0);
    const langCode = view.getUint8(1);
    app.locale = langCode === 0 ? "zh" : "en";
    localStorage.setItem("locale", app.locale);
    app.globalBpmStatus = view.getUint8(2) === 1;
    app.globalBpmFloat = view.getFloat32(4, true);
    app.usbAudioWetL = Math.round(view.getFloat32(48, true) * 100);
    app.usbAudioWetR = Math.round(view.getFloat32(52, true) * 100);
    app.usbAudioPlaybackL = Math.round(view.getFloat32(64, true) * 100);
    app.usbAudioPlaybackR = Math.round(view.getFloat32(68, true) * 100);
    app.cabSw = view.getUint8(88) === 1;
    if (u8.length >= 91) {
      const tBase = view.getUint16(89, true);
      if (tBase >= 430 && tBase <= 450 && window.__ame200Tuner) {
        window.__ame200Tuner.setReferenceA4(tBase, true);
      }
    }
  }

  function calcTotalCpu(extraFx = null, removeLoop = 0, removeIt = 0) {
    let loopRate = extraFx ? extraFx.effect_cpu_while_use || 0 : 0;
    let itRate = extraFx ? extraFx.effect_cpu_break_use || 0 : 0;
    for (let i = 0; i < app.presetData.effectNum; i++) {
      const tpl = CAT.findEffectTemplateByIndex(app.presetData.effectList[i].effectIndex);
      if (tpl) {
        loopRate += tpl.effect_cpu_while_use || 0;
        itRate += tpl.effect_cpu_break_use || 0;
      }
    }
    loopRate = Math.max(0, loopRate - removeLoop) / 100;
    itRate = Math.max(0, itRate - removeIt) / 100;
    if (itRate >= 0.99) return 100;
    const scaledLoop = (loopRate / (1 - itRate)) * 100;
    const scaledIt = itRate * 100;
    return Number(Math.max(scaledLoop, scaledIt).toFixed(1));
  }

  function getAmpNamesList() {
    return [
      ...CAT.AMP_TYPE_LIST.map((a) => a.name),
      ...app.adtList.map((a) => (a.status ? a.name : "Empty"))
    ];
  }

  function getCabNamesList() {
    return [
      ...CAT.CAB_TYPE.map((c) => c.name),
      ...app.irList.map((ir, i) => (ir.status ? ir.name : `3rd_${i + 1} empty`))
    ];
  }

  function getEffectDisplayModelName(fx) {
    const tpl = CAT.findEffectTemplateByIndex(fx.effectIndex);
    if (!tpl) return t("G_NONE");
    if (tpl.effect_name === "E_AMP") {
      const amps = getAmpNamesList();
      const idx = Math.round((fx.effectParamVal[0] || 0) * (amps.length - 1));
      return t(amps[idx] || amps[0]);
    }
    if (tpl.effect_name === "E_CAB") {
      const cabs = getCabNamesList();
      const idx = Math.round((fx.effectParamVal[0] || 0) * (cabs.length - 1));
      return t(cabs[idx] || cabs[0]);
    }
    if (tpl.effect_name === "E_AMP_CAB") {
      const amps = getAmpNamesList();
      const idx = Math.round((fx.effectParamVal[0] || 0) * (amps.length - 1));
      return t(amps[idx] || amps[0]);
    }
    return t(tpl.effect_name);
  }

  // ==========================================================================
  // 3. Hardware Connection, Demo Mode & IPC Event Listeners
  // ==========================================================================
  function compareVersion(a, b) {
    const pa = String(a).replace(/^[Vv]/, "").split(".").map(Number);
    const pb = String(b).replace(/^[Vv]/, "").split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const na = pa[i] || 0;
      const nb = pb[i] || 0;
      if (na < nb) return -1;
      if (na > nb) return 1;
    }
    return 0;
  }

  async function toggleConnection() {
    if (app.demoMode) {
      app.demoMode = false;
    }
    if (app.usbStatus) {
      showLoader(t("M_DISCONNECTING"));
      await ipc.invoke("close-device");
      app.usbStatus = false;
      hideLoader();
      render();
      return;
    }

    showLoader(t("M_CONNECTING"));
    const bootPath = await ipc.invoke("find-boot-device");
    if (bootPath) {
      hideLoader();
      startFirmwareUpdate();
      return;
    }

    const devPath = await ipc.invoke("find-device");
    if (!devPath) {
      hideLoader();
      showToast(`${t("M_CONNECT_FAILED")} — Check USB or try Demo Mode`);
      return;
    }

    const opened = await ipc.invoke("open-device", devPath);
    if (!opened) {
      hideLoader();
      showToast(t("M_CONNECT_FAILED"));
      return;
    }

    app.usbStatus = true;
    showLoader(t("M_LOADING_PRESET"));
    app.deviceVersion = await ipc.invoke("get-device-version-info");
    app.firmwareVersion = await ipc.invoke("get-fimware-version");
    app.appVersion = await ipc.invoke("get-app-version");

    if (compareVersion(app.deviceVersion, app.firmwareVersion) < 0) {
      hideLoader();
      const ok = window.confirm(
        t("M_UPDATE_CONFIRM", { device_version: app.deviceVersion, fimware_version: app.firmwareVersion })
      );
      if (ok) {
        await ipc.invoke("toggle-device-status");
        await ipc.invoke("close-device");
        app.usbStatus = false;
        showLoader(t("M_UPDATE_LOADING", { progress: "0.00" }));
        setTimeout(() => startFirmwareUpdate(), 2000);
      } else {
        await ipc.invoke("close-device");
        app.usbStatus = false;
      }
      render();
      return;
    }

    const pList = await ipc.invoke("get-device-preset-list");
    if (Array.isArray(pList) && pList.length > 0) app.devicePresetList = pList;

    const sData = await ipc.invoke("get-device-setting");
    if (Array.isArray(sData) && sData.length > 0) parseSettingBytes(sData);

    const irRes = await ipc.invoke("get-ir-list");
    if (irRes && irRes.status) app.irList = irRes.list;

    const adtRes = await ipc.invoke("get-adt-list");
    if (adtRes && adtRes.status) app.adtList = adtRes.list;

    await refreshCurrentPreset();
    await refreshLocalPresets();
    hideLoader();
    ipc.invoke("render-is-ready");
    showToast(`AME-200 ${t("L_CONNECT")} (${app.deviceVersion})`);
    render();
  }

  function activateDemoMode() {
    app.demoMode = true;
    app.usbStatus = false;
    app.deviceVersion = "V1.2.6 (Demo)";
    app.currentPresetIndex = 0;
    const demoNames = [
      "Modern Lead 808", "Clean Ambient", "Crunch Plexi", "High Gain 5150",
      "Blues Deluxe", "Klon Edge", "Dream Chorus", "Djent Tight",
      "Acoustic Sim", "Fuzz Octave", "Post Rock Swell", "Classic Metal"
    ];
    app.devicePresetList = Array.from({ length: 200 }, (_, i) => demoNames[i] || `Preset ${getSlotCode(i)}`);

    const buildDemoFx = (tpl, status = 1) => {
      const safeTpl = tpl || CAT.effect_list[0][0];
      return parseEffectBytes(templateToEffectBuffer(safeTpl, status));
    };

    const ngTpl = CAT.effect_list[3]?.[0];
    const odTpl = CAT.effect_list[0]?.find((x) => x.effect_name === "E_GREEN_DRIVE") || CAT.effect_list[0]?.[0];
    const acTpl = CAT.effect_list[4]?.[0];
    const dlyTpl = CAT.effect_list[7]?.[0];
    const revTpl = CAT.effect_list[8]?.[0];

    const chain = [
      buildDemoFx(ngTpl, 1),
      buildDemoFx(odTpl, 1), // TS808 Green Drive
      buildDemoFx(acTpl, 1),
      buildDemoFx(dlyTpl, 1),
      buildDemoFx(revTpl, 1)
    ];
    // Pick a British Rock amp (index ~35) & 412 Cab (index ~16)
    chain[2].effectParamVal[0] = 35 / 108;
    chain[2].effectParamVal[7] = 16 / 75;

    app.presetData.presetName = "Modern Lead 808";
    app.presetData.presetBpm = bpmToFloat(125);
    app.presetData.effectNum = chain.length;
    for (let i = 0; i < 12; i++) {
      app.presetData.effectList[i] =
        chain[i] || { effectIndex: 0, effectParamNum: 0, effectStatus: 0, effectSubStatus: 0, effectParamVal: new Array(15).fill(0) };
    }
    app.selectedFxPos = 1; // Highlight Green Drive (TS808) initially
    showToast("Interactive Demo Mode active — explore all tabs & controls!");
    render();
  }

  function startFirmwareUpdate() {
    ipc.removeAllListeners("update-progress");
    ipc.removeAllListeners("update-error");
    ipc.removeAllListeners("update-complete");
    showLoader(t("M_UPDATE_LOADING", { progress: "0.00" }));

    ipc.on("update-progress", (_e, prog) => {
      const scaled = ((Number(prog) / 110) * 100).toFixed(1);
      showLoader(t("M_UPDATE_LOADING", { progress: scaled }));
    });
    ipc.on("update-error", () => {
      hideLoader();
      showToast(t("M_UPDATE_FAILED"));
    });
    ipc.on("update-complete", () => {
      const poll = setInterval(async () => {
        const found = await ipc.invoke("find-device");
        if (found) {
          clearInterval(poll);
          hideLoader();
          showToast(t("M_UPDATE_SUCCESS"));
        }
      }, 1500);
    });
    ipc.send("update-firmware");
  }

  async function refreshCurrentPreset() {
    if (app.demoMode || !app.usbStatus) return;
    const raw = await ipc.invoke("get-current-preset");
    if (Array.isArray(raw) && raw.length >= 852) {
      parsePresetBytes(raw);
      render();
    }
  }

  async function refreshLocalPresets() {
    const list = await ipc.invoke("get-local-preset-list");
    if (Array.isArray(list)) {
      app.localPresetList = list;
      render();
    }
  }

  // Register Live Hardware Listeners
  function registerHardwareEvents() {
    ipc.on("usb-error", () => {
      if (app.usbStatus) {
        app.usbStatus = false;
        hideLoader();
        render();
      }
    });
    ipc.on("device-status-change", (_e, status) => {
      if (status === 0) showLoader(t("M_DEVICE_PROCESSING"));
      else hideLoader();
    });
    ipc.on("device-bpm-change", (_e, bpmVal) => {
      app.presetData.presetBpm = bpmToFloat(bpmVal);
      renderHeaderOnly();
    });
    ipc.on("device-setting-global-bpm-status-change", (_e, st) => {
      app.globalBpmStatus = st === 1;
      render();
    });
    ipc.on("device-setting-global-bpm-value-change", (_e, bpmVal) => {
      app.globalBpmFloat = bpmToFloat(bpmVal);
      renderHeaderOnly();
    });
    ipc.on("current-preset-index-change", async (_e, idx) => {
      if (typeof idx === "number") app.currentPresetIndex = idx;
      await refreshCurrentPreset();
    });
    ipc.on("preset-save", (_e, d) => {
      app.devicePresetList[d.index] = d.name;
      if (d.index === app.currentPresetIndex) {
        app.presetData.presetName = d.name;
        refreshCurrentPreset();
      } else {
        render();
      }
    });
    ipc.on("current-preset-effect-status-change", (_e, d) => {
      if (app.presetData.effectList[d.index]) {
        app.presetData.effectList[d.index].effectStatus = d.status;
        render();
      }
    });
    ipc.on("current-preset-effect-position-change", (_e, d) => {
      const list = app.presetData.effectList;
      const tmp = list[d.from];
      list[d.from] = list[d.to];
      list[d.to] = tmp;
      render();
    });
    ipc.on("current-preset-effect-remove", (_e, idx) => {
      app.presetData.effectList.splice(idx, 1);
      app.presetData.effectList.push({
        effectIndex: 0,
        effectParamNum: 0,
        effectStatus: 0,
        effectSubStatus: 0,
        effectParamVal: new Array(15).fill(0)
      });
      app.presetData.effectNum = Math.max(0, app.presetData.effectNum - 1);
      app.selectedFxPos = 0;
      render();
    });
    ipc.on("current-preset-effect-add", (_e, data) => {
      if (Array.isArray(data) && data.length === 68 && app.presetData.effectNum < 12) {
        app.presetData.effectList[app.presetData.effectNum] = parseEffectBytes(data);
        app.presetData.effectNum++;
        render();
      }
    });
    ipc.on("current-preset-effect-replace", (_e, d) => {
      app.presetData.effectList[d.index] = parseEffectBytes(d.effect_struct);
      app.selectedFxPos = d.index;
      render();
    });
    ipc.on("current-preset-effect-amp-mode-change", (_e, d) => {
      app.presetData.effectList[d.index] = parseEffectBytes(d.effect_struct);
      app.selectedFxPos = d.index;
      render();
    });
    const onParamEvt = (_e, d) => {
      if (app.presetData.effectList[d.index]) {
        app.presetData.effectList[d.index].effectParamVal[d.param_index] = d.param_value;
        render();
      }
    };
    ipc.on("current-preset-effect-param-change", onParamEvt);
    ipc.on("current-preset-effect-exp-param-change", onParamEvt);
    ipc.on("current-preset-effect-cab-mode-change", onParamEvt);
    ipc.on("current-preset-effect-mic-mode-change", onParamEvt);
    ipc.on("device-setting-language-change", (_e, code) => {
      app.locale = code === 0 ? "zh" : "en";
      localStorage.setItem("locale", app.locale);
      render();
    });
    ipc.on("device-setting-global-cab-change", (_e, st) => {
      app.cabSw = st === 1;
      render();
    });
    ipc.on("device-setting-usb-record-left-volume-change", (_e, v) => { app.usbAudioWetL = v; render(); });
    ipc.on("device-setting-usb-record-right-volume-change", (_e, v) => { app.usbAudioWetR = v; render(); });
    ipc.on("device-setting-usb-playback-left-volume-change", (_e, v) => { app.usbAudioPlaybackL = v; render(); });
    ipc.on("device-setting-usb-playback-right-volume-change", (_e, v) => { app.usbAudioPlaybackR = v; render(); });
  }

  // ==========================================================================
  // 4. Parameter Formatting & Throttled Hardware Writes
  // ==========================================================================
  let paramWriteTimer = null;
  let pendingParamArgs = null;

  function queueSetEffectParam(fxPos, trueIndex, floatVal) {
    app.presetData.effectList[fxPos].effectParamVal[trueIndex] = floatVal;
    if (app.demoMode || !app.usbStatus) return;
    pendingParamArgs = [fxPos, trueIndex, floatVal];
    if (!paramWriteTimer) {
      paramWriteTimer = setTimeout(async () => {
        const args = pendingParamArgs;
        paramWriteTimer = null;
        pendingParamArgs = null;
        if (args) await ipc.invoke("set-effect-param", ...args);
      }, 40);
    }
  }

  function getVisibleParams(fx, tpl) {
    if (!tpl || !tpl.effect_param_list) return [];
    let params = tpl.effect_param_list.map((p, idx) => ({ ...p, trueIndex: idx })).filter((p) => !p.hidden);

    if (tpl.effect_index === 1500) {
      params = app.acSubTab === "amp" ? params.slice(0, 6) : params.slice(6);
    }

    if (tpl.effect_group === "G_DELAY") {
      const hookLabels = ["G_DELAY_REPEAT_RATE", "G_DELAY_TIME"];
      const hookIdx = tpl.effect_param_list.findIndex((p) => hookLabels.includes(p.label));
      const divIdx = tpl.effect_param_list.findIndex((p) => p.label === "G_DELAY_BPM_DIV");
      const bpmIdx = tpl.effect_param_list.findIndex((p) => p.label === "G_DELAY_BPM");
      if (hookIdx > -1 && divIdx > -1 && bpmIdx > -1) {
        const bpmSyncOn = fx.effectParamVal[bpmIdx] > 0;
        const hPos = params.findIndex((p) => p.trueIndex === hookIdx);
        const dPos = params.findIndex((p) => p.trueIndex === divIdx);
        if (hPos > -1 && dPos > -1) {
          if (bpmSyncOn) {
            params[hPos] = { ...params[dPos], label: params[hPos].label };
          }
          params.splice(dPos, 1);
        }
      }
    } else if (tpl.effect_group === "G_FX") {
      const hookLabels = ["G_FX_SPEED", "G_FX_RATE", "G_FX_ROTOR_SPEED"];
      const hookIdx = tpl.effect_param_list.findIndex((p) => hookLabels.includes(p.label));
      const divIdx = tpl.effect_param_list.findIndex((p) => p.label === "G_FX_BPM_DIV");
      const bpmIdx = tpl.effect_param_list.findIndex((p) => p.label === "G_FX_BPM");
      if (hookIdx > -1 && divIdx > -1 && bpmIdx > -1) {
        const bpmSyncOn = fx.effectParamVal[bpmIdx] > 0;
        const hPos = params.findIndex((p) => p.trueIndex === hookIdx);
        const dPos = params.findIndex((p) => p.trueIndex === divIdx);
        if (hPos > -1 && dPos > -1) {
          if (bpmSyncOn) {
            params[hPos] = { ...params[dPos], label: params[hPos].label };
          }
          params.splice(dPos, 1);
        }
      }
    }
    return params;
  }

  function formatParamDisplay(param, floatVal) {
    let raw = param.min + floatVal * (param.max - param.min);
    raw = Math.min(param.max, Math.max(param.min, Number(raw.toFixed(2))));
    const fixed1 = raw.toFixed(1);
    let text = "";

    switch (param.type) {
      case "ratio":
        text = `1:${parseFloat(fixed1).toFixed(1)}`;
        break;
      case "mic": {
        const mIdx = Math.max(0, Math.min(CAT.MIC_TYPE.length - 1, Math.round(raw)));
        text = t(CAT.MIC_TYPE[mIdx].name);
        break;
      }
      case "bpm": {
        const eIdx = Math.max(0, Math.min(param.enum.length - 1, Math.round(raw)));
        text = param.enum[eIdx];
        break;
      }
      case "type": {
        const eIdx = Math.max(0, Math.min(param.enum.length - 1, Math.round(raw)));
        text = t(param.enum[eIdx]);
        break;
      }
      case "mode":
        text = Math.round(raw) === 0 ? t("L_OFF") : t("L_ON");
        break;
      case "ms":
        text = `${Math.round(raw)} MS`;
        break;
      default: {
        const unit = param.unit || "";
        const numStr = param.step === 1 ? String(Math.round(raw)) : fixed1;
        text = `${numStr} ${unit}`.trim();
        break;
      }
    }

    if (param.label === "P_AMP_CAB_LOW_CUT" && Math.round(raw) <= param.min) {
      text = t("L_OFF");
    } else if (param.label === "P_AMP_CAB_HIGH_CUT") {
      if (Math.round(raw) <= param.min) {
        text = t("L_OFF");
      } else {
        const cur = Math.round(raw);
        const inv = cur <= 1500 ? 20000 : cur >= 20000 ? 1500 : 21500 - cur;
        text = `${inv} ${param.unit || "Hz"}`.trim();
      }
    }
    return { numeric: Number(fixed1), text };
  }

  // ==========================================================================
  // 5. IR (.wav) & Neural Amp (.nam / .adt) Browser File Importers
  // ==========================================================================
  function sanitizeHardwareName(orig) {
    let n = orig.replace(/\.(wav|adt|nam)$/i, "");
    n = n.replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
    return (n || "untitled").slice(0, 15);
  }

  async function importIrWavFile(slotIdx, file) {
    if (!file) return;
    if (!app.usbStatus && !app.demoMode) {
      showToast("Connect AME-200 first to import IR.");
      return;
    }
    const name = sanitizeHardwareName(file.name);
    showLoader(t("M_IMPORT_IR"));
    try {
      const ab = await file.arrayBuffer();
      const actx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
      const decoded = await actx.decodeAudioData(ab);
      const ch0 = decoded.getChannelData(0);
      const samples = new Array(2048).fill(0);
      for (let i = 0; i < Math.min(ch0.length, 2048); i++) samples[i] = ch0[i];
      try { actx.close(); } catch {}

      if (app.demoMode) {
        app.irList[slotIdx] = { status: 1, name };
        hideLoader();
        showToast(`${t("M_IMPORT_SUCCESS")}: ${name}`);
        render();
        return;
      }

      const ok = await ipc.invoke("import-ir-to-device", slotIdx, name, samples);
      hideLoader();
      if (ok) {
        app.irList[slotIdx] = { status: 1, name };
        showToast(`${t("M_IMPORT_SUCCESS")}: ${name}`);
        render();
      } else {
        showToast(t("M_IMPORT_FAILED"));
      }
    } catch {
      hideLoader();
      showToast(t("M_IMPORT_FAILED"));
    }
  }

  function parseAdtRiff(ab) {
    try {
      const view = new DataView(ab);
      let pos = 8;
      const fileSize = view.getInt32(pos, true);
      pos += 4;
      if (fileSize <= 0 || fileSize > ab.byteLength) return null;
      const dec = new TextDecoder();
      while (pos < fileSize) {
        const id = dec.decode(new Uint8Array(ab, pos, 4)).toUpperCase();
        pos += 4;
        const sz = view.getInt32(pos, true);
        pos += 4;
        if (sz < 0 || pos + sz > ab.byteLength) return null;
        if (id === "DATA") return Array.from(new Uint8Array(ab, pos, sz));
        pos += sz;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function importAdtOrNamFile(slotIdx, file) {
    if (!file) return;
    if (!app.usbStatus && !app.demoMode) {
      showToast("Connect AME-200 first to import NAM / ADT.");
      return;
    }
    const name = sanitizeHardwareName(file.name);
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();

    if (app.demoMode) {
      app.adtList[slotIdx] = { status: 1, name };
      showToast(`${t("M_IMPORT_SUCCESS")} (Demo): ${name}`);
      render();
      return;
    }

    if (ext === ".nam") {
      showLoader(t("M_IMPORTING_NAM", { progress: 0 }));
      const onProg = (_e, d) => showLoader(t("M_IMPORTING_NAM", { progress: Math.round(d.progress) }));
      ipc.on("nam-convert-progress", onProg);
      try {
        const bytes = [...new Uint8Array(await file.arrayBuffer())];
        const res = await ipc.invoke("convert-nam-to-adt", bytes, slotIdx, name);
        ipc.removeAllListeners("nam-convert-progress");
        hideLoader();
        if (res && res.success) {
          app.adtList[slotIdx] = { status: 1, name };
          showToast(`${t("M_IMPORT_SUCCESS")}: ${name}`);
          render();
        } else {
          showToast(t("M_NAM_CONVERT_FAILED"));
        }
      } catch {
        ipc.removeAllListeners("nam-convert-progress");
        hideLoader();
        showToast(t("M_NAM_CONVERT_FAILED"));
      }
      return;
    }

    showLoader(t("M_IMPORT_ADT"));
    try {
      const data = parseAdtRiff(await file.arrayBuffer());
      if (!data) {
        hideLoader();
        showToast(t("M_ADT_PARSE_FAILED"));
        return;
      }
      const ok = await ipc.invoke("import-adt-to-device", slotIdx, name, data);
      hideLoader();
      if (ok) {
        app.adtList[slotIdx] = { status: 1, name };
        showToast(`${t("M_IMPORT_SUCCESS")}: ${name}`);
        render();
      } else {
        showToast(t("M_IMPORT_FAILED"));
      }
    } catch {
      hideLoader();
      showToast(t("M_ADT_PARSE_FAILED"));
    }
  }

  // ==========================================================================
  // 6. Theme & UI Mode Switching (Modern Studio / Stage Live / Classic UI)
  // ==========================================================================
  function applyTheme(themeId) {
    app.theme = themeId;
    localStorage.setItem("ame200_theme", themeId);
    document.documentElement.setAttribute("data-ame-theme", themeId);
  }

  function switchUiMode(mode) {
    localStorage.setItem("ame200_ui_mode", mode);
    if (mode === "classic") {
      location.href = `${location.pathname}?ui=classic`;
      return;
    }
    app.uiMode = mode;
    if (mode === "stage") {
      app.activeTab = "stage";
    } else if (app.activeTab === "stage") {
      app.activeTab = "tone";
    }
    render();
  }

  function openUiAndThemeModal() {
    const existing = document.getElementById("m-ui-modal");
    if (existing) {
      existing.remove();
      return;
    }
    const wrap = document.createElement("div");
    wrap.id = "m-ui-modal";
    wrap.className = "m-modal-backdrop";
    wrap.innerHTML = `
      <div class="m-modal-box">
        <div class="m-card-head">
          <div class="m-card-title">${ICONS.UI.palette} <span>Choose UI Style &amp; Theme</span></div>
          <button type="button" class="m-mini-btn" id="m-uim-close">${ICONS.UI.close}</button>
        </div>
        <div class="m-modal-body">
          <div style="font-size:11.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">
            1. Select Interface Layout
          </div>
          <div class="m-ui-option-grid">
            <button type="button" class="m-ui-card ${app.uiMode === "modern" && app.activeTab !== "stage" ? "active" : ""}" data-pick-ui="modern">
              <div class="m-ui-card-title">${ICONS.UI.sliders} Modern Studio</div>
              <div class="m-ui-card-desc">Mobile-first responsive editor with touch sliders, tabs &amp; modern vector icons.</div>
            </button>
            <button type="button" class="m-ui-card ${app.activeTab === "stage" ? "active" : ""}" data-pick-ui="stage">
              <div class="m-ui-card-title">${ICONS.UI.stage} Stage Live</div>
              <div class="m-ui-card-desc">Big A/B/C/D footswitch pads &amp; stompboxes for iPad/phone on a music stand.</div>
            </button>
            <button type="button" class="m-ui-card" data-pick-ui="classic">
              <div class="m-ui-card-title">${ICONS.UI.layout} Classic Desktop</div>
              <div class="m-ui-card-desc">Original 1280&times;720 desktop AME-200 Studio layout upgraded with modern SVG icons.</div>
            </button>
          </div>

          <div style="font-size:11.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">
            2. Select Color Theme
          </div>
          <div class="m-theme-grid">
            ${THEMES.map(
              (th) => `
              <button type="button" class="m-theme-btn ${app.theme === th.id ? "active" : ""}" data-pick-theme="${th.id}">
                <span class="m-theme-swatch" style="background:${th.color};box-shadow:0 0 10px ${th.color}66;"></span>
                <span>${th.name}</span>
              </button>`
            ).join("")}
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);

    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) wrap.remove();
    });
    wrap.querySelector("#m-uim-close").addEventListener("click", () => wrap.remove());

    wrap.querySelectorAll("[data-pick-ui]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.pickUi;
        wrap.remove();
        switchUiMode(mode);
      });
    });

    wrap.querySelectorAll("[data-pick-theme]").forEach((btn) => {
      btn.addEventListener("click", () => {
        applyTheme(btn.dataset.pickTheme);
        wrap.remove();
        openUiAndThemeModal();
      });
    });
  }

  window.openAmeUiSwitcher = openUiAndThemeModal;

  // Expose live rig inspection & automation hooks for Song Timeline Auto-Switcher
  window.__ame200ModernApp = {
    getPresetList: () =>
      app.devicePresetList.map((name, idx) => ({
        index: idx,
        code: getSlotCode(idx),
        name: name || "Empty"
      })),
    getCurrentPresetIndex: () => app.currentPresetIndex,
    getActiveChainBlocks: () =>
      app.presetData.effectList.slice(0, app.presetData.effectNum).map((fx, idx) => {
        const { name: grpKey } = CAT.findGroupIndexByEffectIndex(fx.effectIndex);
        return {
          pos: idx,
          groupLabel: t(grpKey),
          modelLabel: getEffectDisplayModelName(fx),
          status: fx.effectStatus
        };
      }),
    selectPresetFromAutomation: async (idx, cueLabel = "") => {
      const clamped = Math.max(0, Math.min(199, Math.trunc(Number(idx) || 0)));
      const slotCode = getSlotCode(clamped);
      const pName = app.devicePresetList[clamped] || "Empty";
      if (app.usbStatus) {
        const ok = await ipc.invoke("set-current-preset-index", clamped);
        if (ok) {
          app.currentPresetIndex = clamped;
          await refreshCurrentPreset();
        }
      } else {
        app.currentPresetIndex = clamped;
        app.presetData.presetName = pName;
      }
      showToast(`Auto-Switch${cueLabel ? ` (${cueLabel})` : ""} → ${slotCode} ${pName}`);
      render();
      return true;
    },
    setEffectStatusFromAutomation: async (fxPos, status, cueLabel = "") => {
      const pos = Math.max(0, Math.min(11, Math.trunc(Number(fxPos) || 0)));
      const fx = app.presetData.effectList[pos];
      if (!fx || pos >= app.presetData.effectNum) return false;
      const next = status ? 1 : 0;
      fx.effectStatus = next;
      if (app.usbStatus) {
        await ipc.invoke("set-effect-status", pos, next);
      }
      const { name: grpKey } = CAT.findGroupIndexByEffectIndex(fx.effectIndex);
      showToast(
        `Auto-Stomp${cueLabel ? ` (${cueLabel})` : ""} → #${pos + 1} ${t(grpKey)} ${next ? "ON" : "OFF"}`
      );
      render();
      return true;
    }
  };

  // ==========================================================================
  // 7. Add Effect Module Modal
  // ==========================================================================
  function openAddEffectModal() {
    if (!app.usbStatus && !app.demoMode) {
      showToast("Connect AME-200 or tap Try Demo Mode first.");
      return;
    }
    if (app.presetData.effectNum >= 12) {
      showToast("Maximum 12 effect blocks reached.");
      return;
    }

    let selGroup = 0;
    const wrap = document.createElement("div");
    wrap.className = "m-modal-backdrop";

    const renderAddContent = () => {
      const groupKeys = CAT.group_list.slice(0, 10);
      const templates = CAT.effect_list[selGroup] || [];

      wrap.innerHTML = `
        <div class="m-modal-box" style="width:660px;">
          <div class="m-card-head">
            <div class="m-card-title">${ICONS.UI.plus} <span>Add Effect Block (${app.presetData.effectNum}/12)</span></div>
            <button type="button" class="m-mini-btn" id="m-addfx-close">${ICONS.UI.close}</button>
          </div>
          <div class="m-modal-body" style="display:grid;grid-template-columns:135px 1fr;gap:12px;max-height:70dvh;">
            <div style="display:flex;flex-direction:column;gap:4px;overflow-y:auto;border-right:1px solid var(--border-subtle);padding-right:8px;">
              ${groupKeys
                .map(
                  (gk, idx) => `
                <button type="button" class="m-model-item ${selGroup === idx ? "active" : ""}" data-add-grp="${idx}">
                  <span style="display:inline-flex;align-items:center;gap:7px;">
                    <span style="color:${ICONS.moduleColor(gk)};display:inline-flex;">${ICONS.moduleIcon(gk)}</span>
                    <span>${escapeHtml(t(gk))}</span>
                  </span>
                </button>`
                )
                .join("")}
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;overflow-y:auto;">
              ${templates
                .map((tpl, idx) => {
                  const cpu = calcTotalCpu(tpl);
                  const disabled = cpu >= 95;
                  return `
                  <button type="button" class="m-model-item ${disabled ? "disabled" : ""}" data-add-tpl="${idx}" ${
                    disabled ? "disabled" : ""
                  }>
                    <span><strong>${String(idx + 1).padStart(2, "0")}.</strong> ${escapeHtml(t(tpl.effect_name))}</span>
                    <span style="font-size:11px;color:${disabled ? "var(--danger)" : "var(--text-muted)"};">CPU ${cpu}%</span>
                  </button>`;
                })
                .join("")}
            </div>
          </div>
        </div>
      `;

      wrap.querySelector("#m-addfx-close").addEventListener("click", () => wrap.remove());
      wrap.querySelectorAll("[data-add-grp]").forEach((b) => {
        b.addEventListener("click", () => {
          selGroup = Number(b.dataset.addGrp);
          renderAddContent();
        });
      });
      wrap.querySelectorAll("[data-add-tpl]").forEach((b) => {
        b.addEventListener("click", async () => {
          const tpl = templates[Number(b.dataset.addTpl)];
          if (!tpl) return;
          const buf = templateToEffectBuffer(tpl, 1);
          if (app.demoMode) {
            app.presetData.effectList[app.presetData.effectNum] = parseEffectBytes(buf);
            app.selectedFxPos = app.presetData.effectNum;
            app.presetData.effectNum++;
            wrap.remove();
            render();
            return;
          }
          showLoader(t("M_CHANGE_EFFECT"));
          const ok = await ipc.invoke("add-new-effect", buf);
          hideLoader();
          if (ok) {
            app.presetData.effectList[app.presetData.effectNum] = parseEffectBytes(buf);
            app.selectedFxPos = app.presetData.effectNum;
            app.presetData.effectNum++;
            wrap.remove();
            render();
          } else {
            showToast(t("L_ERROR"));
          }
        });
      });
    };

    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) wrap.remove();
    });
    document.body.appendChild(wrap);
    renderAddContent();
  }

  // ==========================================================================
  // 8. Section Renderers (Tone Editor, Presets, Stage View, System)
  // ==========================================================================
  function buildPresetsPanelHtml() {
    const isDev = app.presetSourceTab === "device";
    const q = app.presetSearch.trim().toLowerCase();

    let rowsHtml = "";
    if (isDev) {
      const filtered = [];
      for (let i = 0; i < app.devicePresetList.length; i++) {
        const bankIdx = Math.floor(i / 40); // 40 presets = 10 banks (01A-10D)
        if (app.presetBankGroup !== -1 && bankIdx !== app.presetBankGroup) continue;
        const code = getSlotCode(i);
        const name = app.devicePresetList[i] || "Empty";
        if (q && !code.toLowerCase().includes(q) && !name.toLowerCase().includes(q)) continue;
        filtered.push({ index: i, code, name });
      }

      rowsHtml = filtered
        .map(
          (item) => `
          <div class="m-preset-row ${item.index === app.currentPresetIndex ? "active" : ""}" data-load-preset="${item.index}">
            <span class="m-preset-slot">${item.code}</span>
            <span class="m-preset-title">${escapeHtml(item.name)}</span>
            ${
              item.index === app.currentPresetIndex
                ? `<span style="font-size:11px;color:var(--accent);font-weight:700;">ACTIVE</span>`
                : ""
            }
          </div>`
        )
        .join("");
    } else {
      const filtered = app.localPresetList.filter((x) => !q || x.name.toLowerCase().includes(q));
      rowsHtml =
        filtered.length === 0
          ? `<div style="padding:26px 14px;text-align:center;color:var(--text-muted);font-size:13px;">
               No local .ame200 presets found.<br/>Tap <strong>Save to PC</strong> above or <strong>Upload / Manage</strong> to add .ame200 files.
             </div>`
          : filtered
              .map(
                (item, idx) => `
              <div class="m-preset-row" style="cursor:default;">
                <span class="m-preset-slot">${String(idx + 1).padStart(2, "0")}</span>
                <span class="m-preset-title">${escapeHtml(item.name)}</span>
                <div class="m-slot-actions">
                  <button type="button" class="m-icon-btn" style="height:28px;font-size:11.5px;padding:0 8px;" data-import-local="${escapeHtml(
                    item.path
                  )}" title="Load into current slot ${getSlotCode(app.currentPresetIndex)}">
                    Load &rarr; ${getSlotCode(app.currentPresetIndex)}
                  </button>
                  <button type="button" class="m-mini-btn" data-del-local="${escapeHtml(item.path)}" title="Delete">${ICONS.UI.trash}</button>
                </div>
              </div>`
              )
              .join("");
    }

    const bankLabels = [
      { id: -1, label: "All (01-50)" },
      { id: 0, label: "01-10" },
      { id: 1, label: "11-20" },
      { id: 2, label: "21-30" },
      { id: 3, label: "31-40" },
      { id: 4, label: "41-50" }
    ];

    return `
      <div class="m-card">
        <div class="m-card-head">
          <div class="m-seg-tabs" style="width:100%;">
            <button type="button" class="m-seg-btn ${isDev ? "active" : ""}" data-pset-src="device">
              ${t("L_PRESET")} (200)
            </button>
            <button type="button" class="m-seg-btn ${!isDev ? "active" : ""}" data-pset-src="local">
              ${t("L_PC")} (${app.localPresetList.length})
            </button>
          </div>
        </div>

        <div class="m-preset-toolbar">
          <div class="m-model-search" style="background:var(--bg-input);border:1px solid var(--border-subtle);border-radius:8px;">
            ${ICONS.UI.search}
            <input type="text" id="m-preset-search" placeholder="Search preset or slot (e.g. 01A)..." value="${escapeHtml(app.presetSearch)}" />
          </div>

          ${
            isDev
              ? `<div class="m-bank-chips">
                   ${bankLabels
                     .map(
                       (b) =>
                         `<button type="button" class="m-bank-chip ${app.presetBankGroup === b.id ? "active" : ""}" data-bank-grp="${b.id}">${b.label}</button>`
                     )
                     .join("")}
                 </div>
                 <div style="display:flex;gap:6px;flex-wrap:wrap;">
                   <button type="button" class="m-icon-btn" style="flex:1;height:32px;font-size:11.5px;" id="m-act-copy">
                     ${ICONS.UI.copy} ${t("L_COPY")}
                   </button>
                   <button type="button" class="m-icon-btn" style="flex:1;height:32px;font-size:11.5px;${
                     app.copiedPresetIndex === -1 ? "opacity:0.45;" : ""
                   }" id="m-act-paste" ${app.copiedPresetIndex === -1 ? "disabled" : ""}>
                     ${ICONS.UI.paste} ${t("L_PASTE")}
                   </button>
                   <button type="button" class="m-icon-btn" style="flex:1;height:32px;font-size:11.5px;" id="m-act-savelocal" title="Export active preset to Local PC list">
                     ${ICONS.UI.download} To PC
                   </button>
                   <button type="button" class="m-icon-btn danger" style="height:32px;font-size:11.5px;" id="m-act-clear" title="Clear active preset">
                     ${ICONS.UI.eraser}
                   </button>
                 </div>`
              : `<div style="display:flex;gap:6px;">
                   <button type="button" class="m-icon-btn primary" style="flex:1;height:34px;" id="m-act-openlocal">
                     ${ICONS.UI.upload} Upload / Download .ame200
                   </button>
                   <button type="button" class="m-icon-btn" style="height:34px;" id="m-act-reflocal" title="Refresh">
                     ${ICONS.UI.refresh}
                   </button>
                 </div>`
          }
        </div>

        <div class="m-preset-list" id="m-preset-scroll">
          ${rowsHtml}
        </div>
      </div>
    `;
  }

  function buildToneEditorHtml() {
    const activeCount = app.presetData.effectNum;
    const activeList = app.presetData.effectList.slice(0, activeCount);
    const totalCpu = calcTotalCpu();

    const chainCards = activeList
      .map((fx, idx) => {
        const { name: grpKey } = CAT.findGroupIndexByEffectIndex(fx.effectIndex);
        const color = ICONS.moduleColor(grpKey);
        const isOn = fx.effectStatus === 1;
        const modelName = getEffectDisplayModelName(fx);
        return `
          <div class="m-fx-node ${idx === app.selectedFxPos ? "selected" : ""} ${!isOn ? "bypassed" : ""}" style="--mod-color:${color};" data-sel-fx="${idx}">
            <div class="m-fx-top">
              <span>#${idx + 1}</span>
              <button type="button" class="m-fx-power ${isOn ? "on" : ""}" data-toggle-fx="${idx}" title="Bypass / Engage">
                ${ICONS.UI.power}
              </button>
            </div>
            <div class="m-fx-icon-badge">${ICONS.moduleIcon(grpKey)}</div>
            <div class="m-fx-group-lbl">${escapeHtml(t(grpKey))}</div>
            <div class="m-fx-model-lbl" title="${escapeHtml(modelName)}">${escapeHtml(modelName)}</div>
          </div>
        `;
      })
      .join("");

    const addBtnHtml =
      activeCount < 12
        ? `<button type="button" class="m-fx-add-card" id="m-btn-add-fx">${ICONS.UI.plus}<span>Add Block</span></button>`
        : "";

    const curFx = activeCount > 0 ? app.presetData.effectList[app.selectedFxPos] : null;
    const curTpl = curFx ? CAT.findEffectTemplateByIndex(curFx.effectIndex) : null;

    let editorBodyHtml = "";
    if (!curFx || !curTpl) {
      editorBodyHtml = `
        <div style="padding:42px 20px;text-align:center;color:var(--text-muted);">
          <div style="margin-bottom:12px;opacity:0.65;">${ICONS.UI.sliders}</div>
          <div style="font-weight:700;font-size:15px;color:var(--text-primary);margin-bottom:6px;">No Active Effect Blocks</div>
          <div style="font-size:13px;margin-bottom:16px;">Tap <strong>+ Add Block</strong> in the signal chain above, or connect your AME-200 / start Demo Mode.</div>
          <button type="button" class="m-icon-btn primary" id="m-empty-add-fx">${ICONS.UI.plus} Add Effect Block</button>
        </div>
      `;
    } else {
      const { group: grpIdx, name: grpKey } = CAT.findGroupIndexByEffectIndex(curFx.effectIndex);
      const isAC = curTpl.effect_name === "E_AMP_CAB";
      const isAmp = curTpl.effect_name === "E_AMP" || (isAC && app.acSubTab === "amp");
      const isCab = curTpl.effect_name === "E_CAB" || (isAC && app.acSubTab === "cab");

      // Build Model Selection List
      let modelItems = [];
      let selectedModelIdx = 0;

      if (isAmp) {
        const amps = getAmpNamesList();
        selectedModelIdx = Math.round((curFx.effectParamVal[0] || 0) * (amps.length - 1));
        modelItems = amps.map((nm, i) => ({
          index: i,
          label: i >= CAT.AMP_TYPE_LIST.length ? `ADT${String(i - CAT.AMP_TYPE_LIST.length + 1).padStart(2, "0")}. ${nm}` : `${String(i + 1).padStart(2, "0")}. ${t(nm)}`,
          canUse: true,
          isAdtSlot: i >= CAT.AMP_TYPE_LIST.length,
          adtIdx: i - CAT.AMP_TYPE_LIST.length
        }));
      } else if (isCab) {
        const cabs = getCabNamesList();
        const paramSlot = isAC ? 7 : 0;
        selectedModelIdx = Math.round((curFx.effectParamVal[paramSlot] || 0) * (cabs.length - 1));
        modelItems = cabs.map((nm, i) => ({
          index: i,
          label: i >= CAT.CAB_TYPE.length ? `IR${String(i - CAT.CAB_TYPE.length + 1).padStart(2, "0")}. ${nm}` : `${String(i + 1).padStart(2, "0")}. ${t(nm)}`,
          canUse: true,
          isIrSlot: i >= CAT.CAB_TYPE.length,
          irIdx: i - CAT.CAB_TYPE.length
        }));
      } else {
        const groupTemplates = CAT.effect_list[grpIdx] || [];
        selectedModelIdx = groupTemplates.findIndex((x) => x.effect_index === curTpl.effect_index);
        const curLoop = curTpl.effect_cpu_while_use || 0;
        const curIt = curTpl.effect_cpu_break_use || 0;
        modelItems = groupTemplates.map((tplItem, i) => {
          const nextCpu = calcTotalCpu(tplItem, curLoop, curIt);
          return {
            index: i,
            label: `${String(i + 1).padStart(2, "0")}. ${t(tplItem.effect_name)}`,
            canUse: nextCpu <= 95
          };
        });
      }

      const mq = app.modelSearch.trim().toLowerCase();
      const filteredModels = modelItems.filter((m) => !mq || m.label.toLowerCase().includes(mq));

      // Build Visible Parameters
      const visParams = getVisibleParams(curFx, curTpl);
      const paramsHtml = visParams
        .map((p) => {
          const fVal = curFx.effectParamVal[p.trueIndex] || 0;
          const disp = formatParamDisplay(p, fVal);

          if (p.type === "mode") {
            const isOn = Math.round(disp.numeric) !== 0;
            return `
              <div class="m-param-card">
                <div class="m-param-top">
                  <span class="m-param-lbl">${escapeHtml(t(p.label))}</span>
                  <button type="button" class="m-switch ${isOn ? "on" : ""}" data-mode-param="${p.trueIndex}" data-next-val="${isOn ? 0 : 1}"></button>
                </div>
              </div>`;
          }

          if (p.type === "mic") {
            const curMicIdx = Math.max(0, Math.min(CAT.MIC_TYPE.length - 1, Math.round(disp.numeric)));
            return `
              <div class="m-param-card" style="grid-column: 1 / -1;">
                <div class="m-param-top">
                  <span class="m-param-lbl">${escapeHtml(t(p.label))}</span>
                  <span class="m-param-val">${escapeHtml(disp.text)}</span>
                </div>
                <div class="m-choice-pills">
                  ${CAT.MIC_TYPE.map(
                    (m, mi) =>
                      `<button type="button" class="m-choice-pill ${mi === curMicIdx ? "active" : ""}" data-mic-idx="${mi}" data-param-idx="${p.trueIndex}">${escapeHtml(t(m.name))}</button>`
                  ).join("")}
                </div>
              </div>`;
          }

          if (p.type === "type") {
            const curEnumIdx = Math.max(0, Math.min(p.enum.length - 1, Math.round(disp.numeric)));
            return `
              <div class="m-param-card" style="grid-column: 1 / -1;">
                <div class="m-param-top">
                  <span class="m-param-lbl">${escapeHtml(t(p.label))}</span>
                  <span class="m-param-val">${escapeHtml(disp.text)}</span>
                </div>
                <div class="m-choice-pills">
                  ${p.enum
                    .map(
                      (enLbl, ei) =>
                        `<button type="button" class="m-choice-pill ${ei === curEnumIdx ? "active" : ""}" data-enum-val="${ei}" data-param-idx="${p.trueIndex}">${escapeHtml(t(enLbl))}</button>`
                    )
                    .join("")}
                </div>
              </div>`;
          }

          const step = p.step || 0.1;
          return `
            <div class="m-param-card">
              <div class="m-param-top">
                <span class="m-param-lbl">${escapeHtml(t(p.label))}</span>
                <span class="m-param-val" id="m-pval-${p.trueIndex}">${escapeHtml(disp.text)}</span>
              </div>
              <div class="m-slider-row">
                <button type="button" class="m-step-btn" data-step-param="${p.trueIndex}" data-step-dir="-1">${ICONS.UI.minus}</button>
                <input type="range" class="m-range" data-range-param="${p.trueIndex}" min="${p.min}" max="${p.max}" step="${step}" value="${disp.numeric}" />
                <button type="button" class="m-step-btn" data-step-param="${p.trueIndex}" data-step-dir="1">${ICONS.UI.plus}</button>
              </div>
            </div>`;
        })
        .join("");

      editorBodyHtml = `
        <div class="m-card-head">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span style="color:${ICONS.moduleColor(grpKey)};display:inline-flex;">${ICONS.moduleIcon(grpKey)}</span>
            <span style="font-weight:800;font-size:15px;">#${app.selectedFxPos + 1} ${escapeHtml(t(grpKey))}</span>
            <span style="color:var(--text-secondary);font-size:13px;">&bull; ${escapeHtml(getEffectDisplayModelName(curFx))}</span>
            ${
              isAC
                ? `<div class="m-seg-tabs" style="margin-left:6px;">
                     <button type="button" class="m-seg-btn ${app.acSubTab === "amp" ? "active" : ""}" data-ac-tab="amp">AMP</button>
                     <button type="button" class="m-seg-btn ${app.acSubTab === "cab" ? "active" : ""}" data-ac-tab="cab">CAB</button>
                   </div>`
                : ""
            }
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:12px;color:var(--text-secondary);">${curFx.effectStatus === 1 ? "ACTIVE" : "BYPASSED"}</span>
            <button type="button" class="m-switch ${curFx.effectStatus === 1 ? "on" : ""}" data-toggle-fx="${app.selectedFxPos}"></button>
          </div>
        </div>

        <div class="m-editor-grid">
          <div class="m-model-pane">
            <div class="m-model-search">
              ${ICONS.UI.search}
              <input type="text" id="m-model-search" placeholder="Filter models / NAM / IR..." value="${escapeHtml(app.modelSearch)}" />
            </div>
            <div class="m-model-list">
              ${filteredModels
                .map((m) => {
                  let slotBtns = "";
                  if (m.isAdtSlot) {
                    const hasAdt = app.adtList[m.adtIdx]?.status === 1;
                    slotBtns = `
                      <span class="m-slot-actions" onclick="event.stopPropagation()">
                        <button type="button" class="m-mini-btn" data-upload-adt="${m.adtIdx}" title="Import .nam or .adt">${ICONS.UI.upload}</button>
                        ${hasAdt ? `<button type="button" class="m-mini-btn" data-remove-adt="${m.adtIdx}" title="Remove ADT">${ICONS.UI.trash}</button>` : ""}
                      </span>`;
                  } else if (m.isIrSlot) {
                    const hasIr = app.irList[m.irIdx]?.status === 1;
                    slotBtns = `
                      <span class="m-slot-actions" onclick="event.stopPropagation()">
                        <button type="button" class="m-mini-btn" data-upload-ir="${m.irIdx}" title="Import .wav IR">${ICONS.UI.upload}</button>
                        ${hasIr ? `<button type="button" class="m-mini-btn" data-remove-ir="${m.irIdx}" title="Remove IR">${ICONS.UI.trash}</button>` : ""}
                      </span>`;
                  }
                  return `
                    <div class="m-model-item ${m.index === selectedModelIdx ? "active" : ""} ${!m.canUse ? "disabled" : ""}" data-pick-model="${m.index}">
                      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(m.label)}</span>
                      ${slotBtns}
                    </div>`;
                })
                .join("")}
            </div>
          </div>

          <div class="m-params-grid">
            ${paramsHtml}
          </div>
        </div>
      `;
    }

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="m-card">
          <div class="m-card-head">
            <div class="m-card-title">${ICONS.UI.sparkles} <span>Signal Chain (${activeCount}/12 Blocks)</span></div>
            <div class="m-cpu-pill">
              ${ICONS.UI.cpu}
              <span>DSP ${totalCpu}%</span>
              <div class="m-cpu-bar"><div class="m-cpu-fill" style="width:${Math.min(100, totalCpu)}%;${
      totalCpu > 85 ? "background:var(--danger);" : ""
    }"></div></div>
            </div>
          </div>

          <div class="m-chain-scroll">
            ${chainCards}
            ${addBtnHtml}
          </div>

          ${
            activeCount > 0
              ? `<div class="m-chain-toolbar">
                   <div style="display:flex;gap:6px;flex-wrap:wrap;">
                     <button type="button" class="m-icon-btn" style="height:32px;" id="m-fx-left" ${
                       app.selectedFxPos <= 0 ? "disabled style='height:32px;opacity:0.4;'" : ""
                     }>
                       ${ICONS.UI.chevronLeft} Move Left
                     </button>
                     <button type="button" class="m-icon-btn" style="height:32px;" id="m-fx-right" ${
                       app.selectedFxPos >= activeCount - 1 ? "disabled style='height:32px;opacity:0.4;'" : ""
                     }>
                       Move Right ${ICONS.UI.chevronRight}
                     </button>
                   </div>
                   <button type="button" class="m-icon-btn danger" style="height:32px;" id="m-fx-delete">
                     ${ICONS.UI.trash} Remove Block
                   </button>
                 </div>`
              : ""
          }
        </div>

        <div class="m-card">
          ${editorBodyHtml}
        </div>
      </div>
    `;
  }

  function buildStageLiveHtml() {
    const curBank = Math.floor(app.currentPresetIndex / 4); // 0..49
    const bankNumStr = String(curBank + 1).padStart(2, "0");
    const letters = ["A", "B", "C", "D"];
    const activeBlocks = app.presetData.effectList.slice(0, app.presetData.effectNum);

    return `
      <div class="m-stage-wrap">
        <div class="m-stage-hero">
          <div class="m-stage-current">
            <span class="m-stage-big-code">BANK ${bankNumStr} &bull; PATCH ${getSlotCode(app.currentPresetIndex)}</span>
            <span class="m-stage-big-name">${escapeHtml(app.presetData.presetName)}</span>
          </div>
          <div class="m-stage-bank-nav">
            <button type="button" class="m-stage-bank-btn" id="m-stage-prev-bank">
              ${ICONS.UI.chevronLeft} BANK ${String(((curBank + 49) % 50) + 1).padStart(2, "0")}
            </button>
            <button type="button" class="m-stage-bank-btn" id="m-stage-next-bank">
              BANK ${String(((curBank + 1) % 50) + 1).padStart(2, "0")} ${ICONS.UI.chevronRight}
            </button>
            <button type="button" class="m-stage-bank-btn" id="m-stage-song-btn" style="border-color:var(--accent);color:var(--accent);">
              ${ICONS.UI.timeline} AUTO-CUE
            </button>
            <button type="button" class="m-stage-bank-btn" id="m-stage-tuner-btn" style="border-color:var(--accent);color:var(--accent);">
              ${ICONS.UI.tuner} TUNER
            </button>
          </div>
        </div>

        <div class="m-footswitch-grid">
          ${letters
            .map((ltr, offset) => {
              const idx = curBank * 4 + offset;
              const isAct = idx === app.currentPresetIndex;
              return `
                <button type="button" class="m-footswitch-pad ${isAct ? "active" : ""}" data-load-preset="${idx}">
                  <div style="width:100%;display:flex;justify-content:space-between;align-items:center;">
                    <span class="m-fs-letter">${bankNumStr}${ltr}</span>
                    <span style="width:12px;height:12px;border-radius:50%;background:${
                      isAct ? "var(--accent)" : "var(--border-strong)"
                    };${isAct ? "box-shadow:0 0 12px var(--accent);" : ""}"></span>
                  </div>
                  <div class="m-fs-patchname">${escapeHtml(app.devicePresetList[idx] || "Empty")}</div>
                </button>`;
            })
            .join("")}
        </div>

        <div class="m-card">
          <div class="m-card-head">
            <div class="m-card-title">${ICONS.UI.sliders} <span>Live Stompboxes (Tap to Toggle Bypass)</span></div>
            <button type="button" class="m-icon-btn" style="height:30px;font-size:12px;" id="m-stage-to-editor">
              Edit Parameters &rarr;
            </button>
          </div>
          ${
            activeBlocks.length === 0
              ? `<div style="padding:24px;text-align:center;color:var(--text-muted);">No blocks in this preset.</div>`
              : `<div class="m-stomp-grid">
                   ${activeBlocks
                     .map((fx, idx) => {
                       const { name: grpKey } = CAT.findGroupIndexByEffectIndex(fx.effectIndex);
                       const isOn = fx.effectStatus === 1;
                       const col = ICONS.moduleColor(grpKey);
                       return `
                         <button type="button" class="m-stomp-pad ${isOn ? "on" : "off"}" style="--mod-color:${col};" data-toggle-fx="${idx}">
                           <div style="width:100%;display:flex;justify-content:space-between;align-items:center;">
                             <span style="color:${col};display:inline-flex;">${ICONS.moduleIcon(grpKey)}</span>
                             <span style="font-size:10.5px;font-weight:800;color:${isOn ? col : "var(--text-muted)"};">${
                         isOn ? "ON" : "OFF"
                       }</span>
                           </div>
                           <div>
                             <div style="font-weight:800;font-size:13px;">${escapeHtml(t(grpKey))}</div>
                             <div style="font-size:11px;color:var(--text-secondary);">${escapeHtml(
                               getEffectDisplayModelName(fx)
                             )}</div>
                           </div>
                         </button>`;
                     })
                     .join("")}
                 </div>`
          }
        </div>
      </div>
    `;
  }

  function buildSystemHtml() {
    const canFwUpdate =
      app.usbStatus &&
      app.deviceVersion !== "0.0.0" &&
      app.deviceVersion.toUpperCase() !== app.firmwareVersion.toUpperCase();

    return `
      <div class="m-sys-grid">
        <div class="m-card">
          <div class="m-card-head">
            <div class="m-card-title">${ICONS.UI.settings} <span>Global Hardware Settings</span></div>
          </div>
          <div class="m-sys-row">
            <div>
              <div style="font-weight:700;font-size:13.5px;">${t("L_GLOBAL_CAB")}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">Enable/bypass speaker cabinet globally</div>
            </div>
            <button type="button" class="m-switch ${app.cabSw ? "on" : ""}" id="m-sys-cab"></button>
          </div>
          <div class="m-sys-row">
            <div>
              <div style="font-weight:700;font-size:13.5px;">${t("L_GLOBAL_BPM")}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">Share master tempo across all presets</div>
            </div>
            <button type="button" class="m-switch ${app.globalBpmStatus ? "on" : ""}" id="m-sys-gbpm"></button>
          </div>
          <div class="m-sys-row">
            <div style="font-weight:700;font-size:13.5px;">${t("L_LANGUAGE")}</div>
            <div class="m-seg-tabs" style="width:170px;">
              <button type="button" class="m-seg-btn ${app.locale === "en" ? "active" : ""}" data-set-lang="en">English</button>
              <button type="button" class="m-seg-btn ${app.locale === "zh" ? "active" : ""}" data-set-lang="zh">中文</button>
            </div>
          </div>
          <div class="m-sys-row">
            <div>
              <div style="font-weight:700;font-size:13.5px;">Interface &amp; Theme</div>
              <div style="font-size:11.5px;color:var(--text-muted);">Switch Modern, Stage, or Classic UI</div>
            </div>
            <button type="button" class="m-icon-btn" id="m-sys-open-ui">${ICONS.UI.palette} Choose UI</button>
          </div>
        </div>

        <div class="m-card">
          <div class="m-card-head">
            <div class="m-card-title">${ICONS.UI.usb} <span>${t("L_USB_AUDIO")} Levels</span></div>
          </div>
          <div style="padding:14px;display:flex;flex-direction:column;gap:12px;">
            ${[
              { id: "recL", label: `${t("L_AUDIO_RECORD")} — ${t("L_LEFT_CHANNEL")}`, val: app.usbAudioWetL },
              { id: "recR", label: `${t("L_AUDIO_RECORD")} — ${t("L_RIGHT_CHANNEL")}`, val: app.usbAudioWetR },
              { id: "playL", label: `${t("L_AUDIO_PLAY")} — ${t("L_LEFT_CHANNEL")}`, val: app.usbAudioPlaybackL },
              { id: "playR", label: `${t("L_AUDIO_PLAY")} — ${t("L_RIGHT_CHANNEL")}`, val: app.usbAudioPlaybackR }
            ]
              .map(
                (ch) => `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
                  <span style="color:var(--text-secondary);font-weight:600;">${escapeHtml(ch.label)}</span>
                  <strong style="color:var(--accent);" id="m-usblbl-${ch.id}">${ch.val}%</strong>
                </div>
                <input type="range" class="m-range" style="width:100%;" data-usb-vol="${ch.id}" min="0" max="100" step="1" value="${ch.val}" />
              </div>`
              )
              .join("")}
          </div>
        </div>

        <div class="m-card">
          <div class="m-card-head">
            <div class="m-card-title">${ICONS.UI.folder} <span>Maintenance &amp; Firmware</span></div>
          </div>
          <div class="m-sys-row">
            <div>
              <div style="font-weight:700;font-size:13.5px;">${t("L_BACKUP_RESTORE")}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">Full 200-preset + IR + NAM (.amebk)</div>
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="m-icon-btn" id="m-sys-backup">${ICONS.UI.download} ${t("L_BACKUP")}</button>
              <button type="button" class="m-icon-btn" id="m-sys-restore">${ICONS.UI.upload} ${t("L_RESTORE")}</button>
            </div>
          </div>
          <div class="m-sys-row">
            <div>
              <div style="font-weight:700;font-size:13.5px;">${t("L_DEVICE_UPDATE")}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">Device: ${escapeHtml(app.deviceVersion)} &bull; Bundled: ${escapeHtml(app.firmwareVersion)}</div>
            </div>
            <button type="button" class="m-icon-btn ${canFwUpdate ? "primary" : ""}" id="m-sys-fwupdate">
              ${ICONS.UI.sparkles} Update
            </button>
          </div>
          <div class="m-sys-row">
            <div>
              <div style="font-weight:700;font-size:13.5px;">${t("L_RESET")}</div>
              <div style="font-size:11.5px;color:var(--text-muted);">Restore pedal to factory defaults</div>
            </div>
            <button type="button" class="m-icon-btn danger" id="m-sys-reset">${t("L_RESET")}</button>
          </div>
          <div class="m-sys-row">
            <span style="color:var(--text-secondary);font-size:12.5px;">${t("L_VERSION")}</span>
            <strong style="font-size:13px;">v${escapeHtml(app.appVersion)} Web</strong>
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // 9. Master DOM Render & Event Binding
  // ==========================================================================
  let rootEl = null;
  let overlayRoot = null;

  function renderOverlays() {
    if (!overlayRoot) return;
    overlayRoot.innerHTML = `
      ${
        app.loaderText
          ? `<div class="m-loader-overlay"><div class="m-loader-card"><div class="m-spinner"></div><span>${escapeHtml(
              app.loaderText
            )}</span></div></div>`
          : ""
      }
      ${app.toastText ? `<div class="m-toast">${escapeHtml(app.toastText)}</div>` : ""}
    `;
  }

  function renderHeaderOnly() {
    const bpmSpan = document.getElementById("m-hdr-bpm-val");
    if (bpmSpan) bpmSpan.textContent = `${getActiveBpm()} BPM`;
  }

  function dockSharedToolbarPills() {
    const slot = document.getElementById("m-docked-pills");
    if (!slot) return;
    const metroBar = document.getElementById("ame-metro-bar");
    const tunerPill = document.getElementById("ame-tuner-pill");
    const songPill = document.getElementById("ame-song-pill");
    const wifiPill = document.getElementById("ame-wireless-pill");
    if (metroBar && metroBar.parentElement !== slot) {
      slot.appendChild(metroBar);
      metroBar.addEventListener("click", () => {
        const r = metroBar.getBoundingClientRect();
        document.documentElement.style.setProperty("--metro-pop-left", `${Math.round(r.left)}px`);
      });
    }
    if (tunerPill && tunerPill.parentElement !== slot) {
      slot.appendChild(tunerPill);
    }
    if (songPill && songPill.parentElement !== slot) {
      slot.appendChild(songPill);
    }
    if (wifiPill && wifiPill.parentElement !== slot) {
      slot.appendChild(wifiPill);
    }
  }

  function render() {
    if (!rootEl) return;

    // Preserve external pills before replacing innerHTML
    const metroBar = document.getElementById("ame-metro-bar");
    const tunerPill = document.getElementById("ame-tuner-pill");
    const songPill = document.getElementById("ame-song-pill");
    const wifiPill = document.getElementById("ame-wireless-pill");
    if (metroBar && rootEl.contains(metroBar)) document.body.appendChild(metroBar);
    if (tunerPill && rootEl.contains(tunerPill)) document.body.appendChild(tunerPill);
    if (songPill && rootEl.contains(songPill)) document.body.appendChild(songPill);
    if (wifiPill && rootEl.contains(wifiPill)) document.body.appendChild(wifiPill);

    const isWideDesktop = window.innerWidth >= 1024;
    const isSplitStudio = isWideDesktop && (app.activeTab === "tone" || app.activeTab === "presets");
    const connClass = app.usbStatus ? "connected" : app.demoMode ? "demo" : "";
    const connText = app.usbStatus ? t("L_CONNECT") : app.demoMode ? "Demo Mode" : t("L_DISCONNECT");

    let mainContentHtml = "";
    if (app.activeTab === "tuner") {
      mainContentHtml = `<div id="m-inline-tuner-host"></div>`;
    } else if (app.activeTab === "songs") {
      mainContentHtml = `<div id="m-inline-song-host"></div>`;
    } else if (app.activeTab === "stage") {
      mainContentHtml = buildStageLiveHtml();
    } else if (app.activeTab === "system") {
      mainContentHtml = buildSystemHtml();
    } else if (isSplitStudio) {
      mainContentHtml = `${buildPresetsPanelHtml()}${buildToneEditorHtml()}`;
    } else if (app.activeTab === "presets") {
      mainContentHtml = buildPresetsPanelHtml();
    } else {
      mainContentHtml = buildToneEditorHtml();
    }

    rootEl.innerHTML = `
      <div class="m-shell">
        <header class="m-header">
          <div class="m-brand-group">
            <div class="m-logo">${ICONS.UI.logo}</div>
            <div class="m-title-wrap">
              <span class="m-app-name">AME-200 Studio</span>
              <span class="m-fw-sub">${app.usbStatus ? `FW ${escapeHtml(app.deviceVersion)}` : "Web &amp; Wireless Edition"}</span>
            </div>
            <button type="button" class="m-conn-btn ${connClass}" id="m-btn-connect" title="Connect or Disconnect AME-200">
              <span class="m-conn-dot"></span>
              <span>${escapeHtml(connText)}</span>
            </button>
          </div>

          <div class="m-patch-bar">
            <span class="m-patch-code">${getSlotCode(app.currentPresetIndex)}</span>
            <input type="text" class="m-patch-name-input" id="m-patch-name" maxlength="15" value="${escapeHtml(
              app.presetData.presetName
            )}" title="Tap to rename preset" />
            <button type="button" class="m-icon-btn" style="height:30px;padding:0 8px;" id="m-btn-bpm-dec" title="-1 BPM">${ICONS.UI.minus}</button>
            <span id="m-hdr-bpm-val" style="font-size:12px;font-weight:700;min-width:58px;text-align:center;font-variant-numeric:tabular-nums;">${getActiveBpm()} BPM</span>
            <button type="button" class="m-icon-btn" style="height:30px;padding:0 8px;" id="m-btn-bpm-inc" title="+1 BPM">${ICONS.UI.plus}</button>
            <button type="button" class="m-icon-btn primary" style="height:30px;" id="m-btn-save" title="Save Preset to Hardware">
              ${ICONS.UI.save}
            </button>
          </div>

          <div class="m-header-tools">
            <div class="m-desktop-tabs">
              <button type="button" class="m-dtab ${app.activeTab === "tone" || app.activeTab === "presets" ? "active" : ""}" data-nav-tab="tone">
                ${ICONS.UI.sliders} Studio
              </button>
              <button type="button" class="m-dtab ${app.activeTab === "stage" ? "active" : ""}" data-nav-tab="stage">
                ${ICONS.UI.stage} Stage
              </button>
              <button type="button" class="m-dtab ${app.activeTab === "songs" ? "active" : ""}" data-nav-tab="songs">
                ${ICONS.UI.timeline} Auto-Cue
              </button>
              <button type="button" class="m-dtab ${app.activeTab === "tuner" ? "active" : ""}" data-nav-tab="tuner">
                ${ICONS.UI.tuner} Tuner
              </button>
              <button type="button" class="m-dtab ${app.activeTab === "system" ? "active" : ""}" data-nav-tab="system">
                ${ICONS.UI.settings} System
              </button>
            </div>

            <div id="m-docked-pills" style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;"></div>

            <button type="button" class="m-icon-btn" id="m-btn-ui-picker" title="Switch UI Style &amp; Color Theme">
              ${ICONS.UI.palette} <span>UI</span>
            </button>
          </div>
        </header>

        ${
          !app.usbStatus && !app.demoMode
            ? `<div class="m-banner">
                 <span><strong>AME-200 Disconnected</strong> &mdash; Tap <strong>Disconnected</strong> above to connect via Wi-Fi Bridge / WebHID, or preview the responsive editor in Demo Mode.</span>
                 <div class="m-banner-actions">
                   <button type="button" class="m-icon-btn primary" id="m-banner-connect">${ICONS.UI.power} Connect Pedal</button>
                   <button type="button" class="m-icon-btn" id="m-banner-demo">${ICONS.UI.sparkles} Try Interactive Demo</button>
                 </div>
               </div>`
            : app.demoMode
            ? `<div class="m-banner" style="border-color:var(--warning);">
                 <span><strong>Interactive Demo Mode</strong> &mdash; Previewing offline guitar rig. Tap Connect Pedal anytime to link with your real AME-200.</span>
                 <button type="button" class="m-icon-btn primary" id="m-banner-connect">${ICONS.UI.power} Connect Real Pedal</button>
               </div>`
            : ""
        }

        <main class="m-workspace ${isSplitStudio ? "studio-desktop" : ""}">
          ${mainContentHtml}
        </main>

        <nav class="m-bottom-nav">
          <button type="button" class="m-bnav-btn ${app.activeTab === "tone" ? "active" : ""}" data-nav-tab="tone">
            ${ICONS.UI.sliders}<span>Tone</span>
          </button>
          <button type="button" class="m-bnav-btn ${app.activeTab === "presets" ? "active" : ""}" data-nav-tab="presets">
            ${ICONS.UI.presets}<span>Presets</span>
          </button>
          <button type="button" class="m-bnav-btn ${app.activeTab === "stage" ? "active" : ""}" data-nav-tab="stage">
            ${ICONS.UI.stage}<span>Stage</span>
          </button>
          <button type="button" class="m-bnav-btn ${app.activeTab === "songs" ? "active" : ""}" data-nav-tab="songs">
            ${ICONS.UI.timeline}<span>Auto-Cue</span>
          </button>
          <button type="button" class="m-bnav-btn ${app.activeTab === "tuner" ? "active" : ""}" data-nav-tab="tuner">
            ${ICONS.UI.tuner}<span>Tuner</span>
          </button>
          <button type="button" class="m-bnav-btn ${app.activeTab === "system" ? "active" : ""}" data-nav-tab="system">
            ${ICONS.UI.settings}<span>System</span>
          </button>
        </nav>
      </div>
    `;

    dockSharedToolbarPills();
    if (app.activeTab === "tuner" && window.__ame200Tuner) {
      window.__ame200Tuner.mountInline(document.getElementById("m-inline-tuner-host"));
    }
    if (app.activeTab === "songs" && window.__ame200SongTimeline) {
      window.__ame200SongTimeline.mountInline(document.getElementById("m-inline-song-host"));
    }
    bindRenderedEvents();
  }

  function bindRenderedEvents() {
    // Header & Navigation
    rootEl.querySelector("#m-btn-connect")?.addEventListener("click", toggleConnection);
    rootEl.querySelector("#m-banner-connect")?.addEventListener("click", toggleConnection);
    rootEl.querySelector("#m-banner-demo")?.addEventListener("click", activateDemoMode);
    rootEl.querySelector("#m-btn-ui-picker")?.addEventListener("click", openUiAndThemeModal);

    rootEl.querySelectorAll("[data-nav-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        const nextTab = b.dataset.navTab;
        if (app.activeTab === "tuner" && nextTab !== "tuner") {
          window.__ame200Tuner?.stopReferenceTone(true);
        }
        app.activeTab = nextTab;
        render();
      });
    });

    // Preset Name & Save & BPM
    const nameInput = rootEl.querySelector("#m-patch-name");
    if (nameInput) {
      nameInput.addEventListener("change", async () => {
        const clean = nameInput.value.replace(/[^\x20-\x7E]/g, "").slice(0, 15).trim() || app.presetData.presetName;
        nameInput.value = clean;
        app.presetData.presetName = clean;
        app.devicePresetList[app.currentPresetIndex] = clean;
        if (app.usbStatus) await ipc.invoke("set-preset-name", app.currentPresetIndex, clean);
        render();
      });
    }

    const nudgeBpm = (delta) => {
      const next = Math.max(40, Math.min(260, getActiveBpm() + delta));
      const fl = bpmToFloat(next);
      if (app.globalBpmStatus) {
        app.globalBpmFloat = fl;
        if (app.usbStatus) ipc.send("set-device-setting-global-bpm", fl);
      } else {
        app.presetData.presetBpm = fl;
        if (app.usbStatus) ipc.send("set-preset-bpm", fl);
      }
      if (window.__ame200Metronome?.getState().syncPedal) {
        window.__ame200Metronome.setBpm(next);
      }
      renderHeaderOnly();
    };
    rootEl.querySelector("#m-btn-bpm-dec")?.addEventListener("click", () => nudgeBpm(-1));
    rootEl.querySelector("#m-btn-bpm-inc")?.addEventListener("click", () => nudgeBpm(1));

    rootEl.querySelector("#m-btn-save")?.addEventListener("click", async () => {
      if (app.demoMode) {
        app.devicePresetList[app.currentPresetIndex] = app.presetData.presetName;
        showToast(`${t("M_SAVE_SUCCESS")} (Demo)`);
        render();
        return;
      }
      if (!app.usbStatus) {
        showToast("Connect AME-200 first to save.");
        return;
      }
      showLoader(t("M_SAVE_LOADING"));
      const ok = await ipc.invoke("save-preset", app.currentPresetIndex, app.presetData.presetName);
      hideLoader();
      showToast(ok ? t("M_SAVE_SUCCESS") : t("M_SAVE_FAILED"));
    });

    // Signal Chain Interactions
    rootEl.querySelectorAll("[data-sel-fx]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-toggle-fx]")) return;
        app.selectedFxPos = Number(card.dataset.selFx);
        app.modelSearch = "";
        render();
      });
    });

    rootEl.querySelectorAll("[data-toggle-fx]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.toggleFx);
        const fx = app.presetData.effectList[idx];
        if (!fx) return;
        const next = fx.effectStatus === 1 ? 0 : 1;
        fx.effectStatus = next;
        if (app.usbStatus) await ipc.invoke("set-effect-status", idx, next);
        render();
      });
    });

    rootEl.querySelector("#m-btn-add-fx")?.addEventListener("click", openAddEffectModal);
    rootEl.querySelector("#m-empty-add-fx")?.addEventListener("click", openAddEffectModal);

    const moveSelectedFx = async (delta) => {
      const from = app.selectedFxPos;
      const to = from + delta;
      if (to < 0 || to >= app.presetData.effectNum) return;
      if (app.usbStatus) {
        const ok = await ipc.invoke("set-effect-position", from, to);
        if (!ok) return;
      }
      const list = app.presetData.effectList;
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      app.selectedFxPos = to;
      render();
    };
    rootEl.querySelector("#m-fx-left")?.addEventListener("click", () => moveSelectedFx(-1));
    rootEl.querySelector("#m-fx-right")?.addEventListener("click", () => moveSelectedFx(1));

    rootEl.querySelector("#m-fx-delete")?.addEventListener("click", async () => {
      const idx = app.selectedFxPos;
      if (idx < 0 || idx >= app.presetData.effectNum) return;
      if (app.usbStatus) {
        const ok = await ipc.invoke("delete-effect", idx);
        if (!ok) return;
      }
      app.presetData.effectList.splice(idx, 1);
      app.presetData.effectList.push({
        effectIndex: 0,
        effectParamNum: 0,
        effectStatus: 0,
        effectSubStatus: 0,
        effectParamVal: new Array(15).fill(0)
      });
      app.presetData.effectNum--;
      app.selectedFxPos = Math.max(0, Math.min(app.selectedFxPos, app.presetData.effectNum - 1));
      render();
    });

    // AMP/CAB sub-tab
    rootEl.querySelectorAll("[data-ac-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        app.acSubTab = b.dataset.acTab;
        app.modelSearch = "";
        render();
      });
    });

    // Model Search & Selection
    const mSearch = rootEl.querySelector("#m-model-search");
    if (mSearch) {
      mSearch.addEventListener("input", () => {
        const pos = mSearch.selectionStart;
        app.modelSearch = mSearch.value;
        render();
        const nextInput = rootEl.querySelector("#m-model-search");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    rootEl.querySelectorAll("[data-pick-model]").forEach((row) => {
      row.addEventListener("click", async () => {
        if (row.classList.contains("disabled")) return;
        const listIndex = Number(row.dataset.pickModel);
        const curFx = app.presetData.effectList[app.selectedFxPos];
        const curTpl = CAT.findEffectTemplateByIndex(curFx.effectIndex);
        if (!curFx || !curTpl) return;

        const isAC = curTpl.effect_name === "E_AMP_CAB";
        const isAmp = curTpl.effect_name === "E_AMP" || (isAC && app.acSubTab === "amp");
        const isCab = curTpl.effect_name === "E_CAB" || (isAC && app.acSubTab === "cab");

        if (isAmp) {
          const ampTpl = CAT.AMP_TYPE_LIST[listIndex] || CAT.AMP_TYPE_LIST[0];
          curFx.effectParamVal[0] = listIndex / (CAT.AMP_TYPE_LIST.length + 10 - 1);
          curFx.effectParamVal[1] = ampTpl.gain / 10;
          curFx.effectParamVal[2] = ampTpl.bass / 10;
          curFx.effectParamVal[3] = ampTpl.middle / 10;
          curFx.effectParamVal[4] = ampTpl.treble / 10;
          curFx.effectParamVal[5] = ampTpl.presence / 10;
          curFx.effectParamVal[6] = ampTpl.vonlume / 10;
          if (isAC) curFx.effectParamVal[7] = ampTpl.cab_type / 75;
          if (app.usbStatus) {
            showLoader(t("M_CHANGE_EFFECT"));
            await ipc.invoke("change-amp-mode", app.selectedFxPos, effectToBuffer(curFx));
            hideLoader();
          }
          render();
          return;
        }

        if (isCab) {
          const totalCabs = CAT.CAB_TYPE.length + app.irList.length;
          const norm = listIndex / (totalCabs - 1);
          const pIdx = isAC ? 7 : 0;
          curFx.effectParamVal[pIdx] = norm;
          if (app.usbStatus) {
            showLoader(t("M_CHANGE_EFFECT"));
            await ipc.invoke("change-cab-mode", app.selectedFxPos, pIdx, norm);
            hideLoader();
          }
          render();
          return;
        }

        const { group: grpIdx } = CAT.findGroupIndexByEffectIndex(curFx.effectIndex);
        const newTpl = (CAT.effect_list[grpIdx] || [])[listIndex];
        if (!newTpl) return;
        const buf = templateToEffectBuffer(newTpl, curFx.effectStatus);
        if (app.usbStatus) {
          showLoader(t("M_CHANGE_EFFECT"));
          const ok = await ipc.invoke("change-effect", app.selectedFxPos, newTpl.effect_index, buf);
          hideLoader();
          if (!ok) return;
        }
        app.presetData.effectList[app.selectedFxPos] = parseEffectBytes(buf);
        render();
      });
    });

    // IR & NAM/ADT Slot Upload / Remove
    rootEl.querySelectorAll("[data-upload-ir]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slot = Number(btn.dataset.uploadIr);
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".wav,audio/wav";
        inp.onchange = () => importIrWavFile(slot, inp.files?.[0]);
        inp.click();
      });
    });

    rootEl.querySelectorAll("[data-remove-ir]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const slot = Number(btn.dataset.removeIr);
        if (app.usbStatus && !(await ipc.invoke("remove-ir", slot))) return;
        app.irList[slot] = { status: 0, name: `3rd_${slot + 1} empty` };
        render();
      });
    });

    rootEl.querySelectorAll("[data-upload-adt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slot = Number(btn.dataset.uploadAdt);
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".nam,.adt";
        inp.onchange = () => importAdtOrNamFile(slot, inp.files?.[0]);
        inp.click();
      });
    });

    rootEl.querySelectorAll("[data-remove-adt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const slot = Number(btn.dataset.removeAdt);
        if (app.usbStatus && !(await ipc.invoke("remove-adt", slot))) return;
        app.adtList[slot] = { status: 0, name: "Empty" };
        render();
      });
    });

    // Parameter Sliders, Steppers, Switches, Mic & Enum Pills
    const curFx = app.presetData.effectNum > 0 ? app.presetData.effectList[app.selectedFxPos] : null;
    const curTpl = curFx ? CAT.findEffectTemplateByIndex(curFx.effectIndex) : null;

    if (curFx && curTpl) {
      rootEl.querySelectorAll("[data-range-param]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const pIdx = Number(inp.dataset.rangeParam);
          const pDef = curTpl.effect_param_list[pIdx];
          if (!pDef) return;
          const numVal = Number(inp.value);
          const fl = Math.max(0, Math.min(1, (numVal - pDef.min) / (pDef.max - pDef.min)));
          queueSetEffectParam(app.selectedFxPos, pIdx, fl);
          const lblEl = document.getElementById(`m-pval-${pIdx}`);
          if (lblEl) lblEl.textContent = formatParamDisplay(pDef, fl).text;
        });
      });

      rootEl.querySelectorAll("[data-step-param]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pIdx = Number(btn.dataset.stepParam);
          const dir = Number(btn.dataset.stepDir);
          const pDef = curTpl.effect_param_list[pIdx];
          if (!pDef) return;
          const curDisp = formatParamDisplay(pDef, curFx.effectParamVal[pIdx] || 0);
          const step = pDef.step || 0.1;
          const nextNum = Math.max(pDef.min, Math.min(pDef.max, Number((curDisp.numeric + dir * step).toFixed(2))));
          const fl = Math.max(0, Math.min(1, (nextNum - pDef.min) / (pDef.max - pDef.min)));
          queueSetEffectParam(app.selectedFxPos, pIdx, fl);
          render();
        });
      });

      rootEl.querySelectorAll("[data-mode-param]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pIdx = Number(btn.dataset.modeParam);
          const nextVal = Number(btn.dataset.nextVal);
          const pDef = curTpl.effect_param_list[pIdx];
          const fl = (nextVal - pDef.min) / (pDef.max - pDef.min);
          queueSetEffectParam(app.selectedFxPos, pIdx, fl);
          render();
        });
      });

      rootEl.querySelectorAll("[data-enum-val]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pIdx = Number(btn.dataset.paramIdx);
          const enumVal = Number(btn.dataset.enumVal);
          const pDef = curTpl.effect_param_list[pIdx];
          const fl = (enumVal - pDef.min) / (pDef.max - pDef.min);
          queueSetEffectParam(app.selectedFxPos, pIdx, fl);
          render();
        });
      });

      rootEl.querySelectorAll("[data-mic-idx]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const micIdx = Number(btn.dataset.micIdx);
          const pIdx = Number(btn.dataset.paramIdx);
          const fl = micIdx / (CAT.MIC_TYPE.length - 1);
          curFx.effectParamVal[pIdx] = fl;
          if (app.usbStatus) await ipc.invoke("change-mic", app.selectedFxPos, pIdx, fl);
          render();
        });
      });
    }

    // Presets Panel & Stage Footswitch Events
    rootEl.querySelectorAll("[data-pset-src]").forEach((b) => {
      b.addEventListener("click", () => {
        app.presetSourceTab = b.dataset.psetSrc;
        render();
      });
    });

    const pSearch = rootEl.querySelector("#m-preset-search");
    if (pSearch) {
      pSearch.addEventListener("input", () => {
        const pos = pSearch.selectionStart;
        app.presetSearch = pSearch.value;
        render();
        const nextInp = rootEl.querySelector("#m-preset-search");
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(pos, pos);
        }
      });
    }

    rootEl.querySelectorAll("[data-bank-grp]").forEach((b) => {
      b.addEventListener("click", () => {
        app.presetBankGroup = Number(b.dataset.bankGrp);
        render();
      });
    });

    rootEl.querySelectorAll("[data-load-preset]").forEach((el) => {
      el.addEventListener("click", async () => {
        const idx = Number(el.dataset.loadPreset);
        if (app.demoMode) {
          app.currentPresetIndex = idx;
          app.presetData.presetName = app.devicePresetList[idx] || "Empty";
          render();
          return;
        }
        if (!app.usbStatus) {
          showToast("Connect AME-200 or tap Try Demo Mode first.");
          return;
        }
        showLoader(t("M_LOADING_PRESET"));
        const ok = await ipc.invoke("set-current-preset-index", idx);
        if (ok) {
          app.currentPresetIndex = idx;
          await refreshCurrentPreset();
        }
        hideLoader();
        render();
      });
    });

    rootEl.querySelector("#m-act-copy")?.addEventListener("click", () => {
      app.copiedPresetIndex = app.currentPresetIndex;
      showToast(`Copied ${getSlotCode(app.currentPresetIndex)} — select target slot and tap Paste.`);
      render();
    });

    rootEl.querySelector("#m-act-paste")?.addEventListener("click", async () => {
      if (app.copiedPresetIndex === -1) return;
      if (!window.confirm(t("M_OVERWRITE_PRESET"))) return;
      if (app.demoMode) {
        app.devicePresetList[app.currentPresetIndex] = app.devicePresetList[app.copiedPresetIndex];
        app.presetData.presetName = app.devicePresetList[app.currentPresetIndex];
        app.copiedPresetIndex = -1;
        showToast(t("M_IMPORT_SUCCESS"));
        render();
        return;
      }
      if (!app.usbStatus) return;
      showLoader(t("M_IMPORTING_PRESET"));
      const ok = await ipc.invoke("paste-preset-by-index", app.copiedPresetIndex, app.currentPresetIndex);
      app.copiedPresetIndex = -1;
      await refreshCurrentPreset();
      hideLoader();
      showToast(ok ? t("M_IMPORT_SUCCESS") : t("M_IMPORT_FAILED"));
      render();
    });

    rootEl.querySelector("#m-act-clear")?.addEventListener("click", async () => {
      if (!window.confirm(t("M_CLEAR_PRESET"))) return;
      if (app.demoMode) {
        app.presetData.effectNum = 0;
        app.presetData.presetName = "Empty";
        app.devicePresetList[app.currentPresetIndex] = "Empty";
        render();
        return;
      }
      if (!app.usbStatus) return;
      showLoader(t("M_DEVICE_PROCESSING"));
      const ok = await ipc.invoke("import-preset", app.currentPresetIndex, serializeEmptyPreset());
      await refreshCurrentPreset();
      hideLoader();
      showToast(ok ? t("M_CLEAR_SUCCESS") : t("M_CLEAR_FAILED"));
      render();
    });

    rootEl.querySelector("#m-act-savelocal")?.addEventListener("click", async () => {
      if (!app.usbStatus) {
        showToast("Connect AME-200 first to export preset to PC.");
        return;
      }
      showLoader(t("M_SAVE_LOADING"));
      const res = await ipc.invoke("save-preset-to-local", app.currentPresetIndex);
      await refreshLocalPresets();
      hideLoader();
      showToast(res && res.status ? `${t("M_EXPORT_SUCCESS")}: ${res.name}` : t("M_EXPORT_FAILED"));
    });

    rootEl.querySelector("#m-act-openlocal")?.addEventListener("click", () => ipc.invoke("open-local-preset-dir"));
    rootEl.querySelector("#m-act-reflocal")?.addEventListener("click", refreshLocalPresets);

    rootEl.querySelectorAll("[data-import-local]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!app.usbStatus) {
          showToast("Connect AME-200 first to load preset into hardware.");
          return;
        }
        if (!window.confirm(t("M_OVERWRITE_PRESET"))) return;
        showLoader(t("M_IMPORTING_PRESET"));
        const res = await ipc.invoke("import-local-preset", btn.dataset.importLocal, app.currentPresetIndex);
        await refreshCurrentPreset();
        hideLoader();
        showToast(res && res.status ? t("M_IMPORT_SUCCESS") : t("M_IMPORT_FAILED"));
      });
    });

    rootEl.querySelectorAll("[data-del-local]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!window.confirm(t("M_DELETE_FILE"))) return;
        const ok = await ipc.invoke("delete-file", btn.dataset.delLocal);
        if (ok) await refreshLocalPresets();
        showToast(ok ? t("M_DELETE_SUCCESS") : t("M_DELETE_FAILED"));
      });
    });

    // Stage Bank Switchers
    rootEl.querySelector("#m-stage-prev-bank")?.addEventListener("click", async () => {
      const curBank = Math.floor(app.currentPresetIndex / 4);
      const nextSlot = ((curBank + 49) % 50) * 4;
      if (app.usbStatus) {
        showLoader(t("M_LOADING_PRESET"));
        await ipc.invoke("set-current-preset-index", nextSlot);
        app.currentPresetIndex = nextSlot;
        await refreshCurrentPreset();
        hideLoader();
      } else {
        app.currentPresetIndex = nextSlot;
        app.presetData.presetName = app.devicePresetList[nextSlot] || "Empty";
      }
      render();
    });

    rootEl.querySelector("#m-stage-next-bank")?.addEventListener("click", async () => {
      const curBank = Math.floor(app.currentPresetIndex / 4);
      const nextSlot = ((curBank + 1) % 50) * 4;
      if (app.usbStatus) {
        showLoader(t("M_LOADING_PRESET"));
        await ipc.invoke("set-current-preset-index", nextSlot);
        app.currentPresetIndex = nextSlot;
        await refreshCurrentPreset();
        hideLoader();
      } else {
        app.currentPresetIndex = nextSlot;
        app.presetData.presetName = app.devicePresetList[nextSlot] || "Empty";
      }
      render();
    });

    rootEl.querySelector("#m-stage-to-editor")?.addEventListener("click", () => {
      app.activeTab = "tone";
      render();
    });

    rootEl.querySelector("#m-stage-tuner-btn")?.addEventListener("click", () => {
      app.activeTab = "tuner";
      render();
    });

    rootEl.querySelector("#m-stage-song-btn")?.addEventListener("click", () => {
      app.activeTab = "songs";
      render();
    });

    // System Tab Events
    rootEl.querySelector("#m-sys-cab")?.addEventListener("click", async () => {
      app.cabSw = !app.cabSw;
      if (app.usbStatus) await ipc.invoke("set-device-setting-global-cab", app.cabSw ? 1 : 0);
      render();
    });

    rootEl.querySelector("#m-sys-gbpm")?.addEventListener("click", async () => {
      app.globalBpmStatus = !app.globalBpmStatus;
      if (app.usbStatus) await ipc.invoke("set-device-setting-global-bpm-status", app.globalBpmStatus ? 1 : 0);
      render();
    });

    rootEl.querySelectorAll("[data-set-lang]").forEach((b) => {
      b.addEventListener("click", async () => {
        app.locale = b.dataset.setLang;
        localStorage.setItem("locale", app.locale);
        if (app.usbStatus) await ipc.invoke("set-device-setting-language", app.locale === "zh" ? 0 : 1);
        render();
      });
    });

    rootEl.querySelector("#m-sys-open-ui")?.addEventListener("click", openUiAndThemeModal);

    rootEl.querySelectorAll("[data-usb-vol]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const key = inp.dataset.usbVol;
        const val = Number(inp.value);
        const lbl = document.getElementById(`m-usblbl-${key}`);
        if (lbl) lbl.textContent = `${val}%`;
      });
      inp.addEventListener("change", async () => {
        const key = inp.dataset.usbVol;
        const val = Number(inp.value);
        const map = {
          recL: ["usbAudioWetL", "set-device-setting-usb-record-left-volume"],
          recR: ["usbAudioWetR", "set-device-setting-usb-record-right-volume"],
          playL: ["usbAudioPlaybackL", "set-device-setting-usb-playback-left-volume"],
          playR: ["usbAudioPlaybackR", "set-device-setting-usb-playback-right-volume"]
        };
        const [prop, ch] = map[key];
        app[prop] = val;
        if (app.usbStatus) await ipc.invoke(ch, val);
      });
    });

    rootEl.querySelector("#m-sys-backup")?.addEventListener("click", async () => {
      if (!app.usbStatus) {
        showToast("Connect AME-200 first to export backup.");
        return;
      }
      const d = new Date();
      const stamp = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-${d.getHours()}-${d.getMinutes()}`;
      const saveRes = await ipc.invoke("show-save-dialog", `AME200-BACKUP-${stamp}`, "AME200 BACKUP FILE", ["amebk"]);
      if (!saveRes || saveRes.canceled) return;
      showLoader(t("M_EXPORT_BACKUP"));
      const ok = await ipc.invoke("export-backup", saveRes.filePath);
      hideLoader();
      showToast(ok ? t("M_EXPORT_SUCCESS") : t("M_EXPORT_FAILED"));
    });

    rootEl.querySelector("#m-sys-restore")?.addEventListener("click", async () => {
      if (!app.usbStatus) {
        showToast("Connect AME-200 first to restore backup.");
        return;
      }
      const pick = await ipc.invoke("show-file-select-dialog", false, [{ name: "AME200 BACKUP", extensions: ["amebk"] }]);
      if (!pick || pick.canceled || !pick.filePaths?.[0]) return;
      showLoader(t("M_IMPORT_BACKUP"));
      const ok = await ipc.invoke("import-backup", pick.filePaths[0]);
      hideLoader();
      showToast(ok ? t("M_IMPORT_SUCCESS") : t("M_IMPORT_FAILED"));
    });

    rootEl.querySelector("#m-sys-fwupdate")?.addEventListener("click", async () => {
      if (!app.usbStatus) {
        showToast("Connect AME-200 first.");
        return;
      }
      if (app.deviceVersion.toUpperCase() === app.firmwareVersion.toUpperCase()) {
        showToast(t("M_IS_LAST_VERSION"));
        return;
      }
      if (
        window.confirm(
          t("M_UPDATE_CONFIRM", { device_version: app.deviceVersion, fimware_version: app.firmwareVersion })
        )
      ) {
        await ipc.invoke("toggle-device-status");
        await ipc.invoke("close-device");
        app.usbStatus = false;
        showLoader(t("M_UPDATE_LOADING", { progress: "0.00" }));
        setTimeout(() => startFirmwareUpdate(), 2000);
      }
    });

    rootEl.querySelector("#m-sys-reset")?.addEventListener("click", async () => {
      if (!app.usbStatus) {
        showToast("Connect AME-200 first.");
        return;
      }
      if (window.confirm(t("M_RESET_CONFIRM"))) {
        showLoader(t("M_RESET_LOADING"));
        await ipc.invoke("reset-device");
        setTimeout(() => hideLoader(), 2500);
      }
    });
  }

  // ==========================================================================
  // 10. Boot Modern UI
  // ==========================================================================
  async function bootModernUI() {
    document.body.classList.add("ame-modern-body");
    applyTheme(app.theme);

    rootEl = document.getElementById("app");
    overlayRoot = document.createElement("div");
    overlayRoot.id = "m-overlays";
    document.body.appendChild(overlayRoot);

    registerHardwareEvents();

    // Responsive layout re-evaluation across mobile <-> desktop breakpoint
    let lastWide = window.innerWidth >= 1024;
    window.addEventListener("resize", () => {
      const nowWide = window.innerWidth >= 1024;
      if (nowWide !== lastWide) {
        lastWide = nowWide;
        render();
      }
    });

    render();

    // Load firmware version & local presets silently in background
    ipc.invoke("get-fimware-version").then((v) => {
      if (v) app.firmwareVersion = v;
    });
    refreshLocalPresets();
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", bootModernUI);
  } else {
    bootModernUI();
  }
})();
