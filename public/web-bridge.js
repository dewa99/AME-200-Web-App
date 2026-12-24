/**
 * AME-200 Studio — Dual-Mode Browser Bridge (WebSocket Wireless + Direct WebHID)
 * Replaces Electron's preload `window.electron.ipcRenderer` without modifying the Vue bundle.
 */
(function () {
  "use strict";

  // ============================================================================
  // 1. CRC16 & AME-200 Binary Packet Framing (1:1 port of out/main/index.js)
  // ============================================================================
  const CRC_TABLE = [
    0, 4129, 8258, 12387, 16516, 20645, 24774, 28903, 33032, 37161, 41290, 45419, 49548, 53677, 57806, 61935,
    4657, 528, 12915, 8786, 21173, 17044, 29431, 25302, 37689, 33560, 45947, 41818, 54205, 50076, 62463, 58334,
    9314, 13379, 1056, 5121, 25830, 29895, 17572, 21637, 42346, 46411, 34088, 38153, 58862, 62927, 50604, 54669,
    13907, 9842, 5649, 1584, 30423, 26358, 22165, 18100, 46939, 42874, 38681, 34616, 63455, 59390, 55197, 51132,
    18628, 22757, 26758, 30887, 2112, 6241, 10242, 14371, 51660, 55789, 59790, 63919, 35144, 39273, 43274, 47403,
    23285, 19156, 31415, 27286, 6769, 2640, 14899, 10770, 56317, 52188, 64447, 60318, 39801, 35672, 47931, 43802,
    27814, 31879, 19684, 23749, 11298, 15363, 3168, 7233, 60846, 64911, 52716, 56781, 44330, 48395, 36200, 40265,
    32407, 28342, 24277, 20212, 15891, 11826, 7761, 3696, 65439, 61374, 57309, 53244, 48923, 44858, 40793, 36728,
    37256, 33193, 45514, 41451, 53516, 49453, 61774, 57711, 4224, 161, 12482, 8419, 20484, 16421, 28742, 24679,
    33721, 37784, 41979, 46042, 49981, 54044, 58239, 62302, 689, 4752, 8947, 13010, 16949, 21012, 25207, 29270,
    46570, 42443, 38312, 34185, 62830, 58703, 54572, 50445, 13538, 9411, 5280, 1153, 29798, 25671, 21540, 17413,
    42971, 47098, 34713, 38840, 59231, 63358, 50973, 55100, 9939, 14066, 1681, 5808, 26199, 30326, 17941, 22068,
    55628, 51565, 63758, 59695, 39368, 35305, 47498, 43435, 22596, 18533, 30726, 26663, 6336, 2273, 14466, 10403,
    52093, 56156, 60223, 64286, 35833, 39896, 43963, 48026, 19061, 23124, 27191, 31254, 2801, 6864, 10931, 14994,
    64814, 60687, 56684, 52557, 48554, 44427, 40424, 36297, 31782, 27655, 23652, 19525, 15522, 11395, 7392, 3265,
    61215, 65342, 53085, 57212, 44955, 49082, 36825, 40952, 28183, 32310, 20053, 24180, 11923, 16050, 3793, 7920
  ];

  function getCRC(data) {
    let crc = 0;
    for (let i = 0; i < data.length; i++) {
      crc = (CRC_TABLE[((crc >> 8) ^ data[i]) & 255] ^ (crc << 8)) & 65535;
    }
    crc = crc ^ 65535;
    return [(crc >> 8) & 255, crc & 255];
  }

  function packingCommand(cmd, data = [], id = -1) {
    const cmdArr = typeof cmd === "number" ? [cmd] : [...cmd];
    let buffer = [...cmdArr, ...data];
    if (id !== -1) buffer = [id, ...buffer];
    buffer = [buffer.length & 255, (buffer.length >> 8) & 255, ...buffer];
    return [170, 85, ...buffer, ...getCRC(new Uint8Array(buffer))];
  }

  function packingCommandForPC(cmd, data = []) {
    return packingCommand(cmd, data, 11);
  }

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  function hexArrayToString(array) {
    let name = "";
    for (let i = 0; i < array.length; i++) {
      if (array[i] === 0) break;
      name += String.fromCharCode(array[i]);
    }
    return name;
  }

  function asciiBytes(str, fixedLen) {
    const out = new Uint8Array(fixedLen);
    for (let i = 0; i < Math.min(str.length, fixedLen); i++) {
      out[i] = str.charCodeAt(i) & 0x7f;
    }
    return out;
  }

  function float32Bytes(val) {
    const b = new ArrayBuffer(4);
    new DataView(b).setFloat32(0, val, true);
    return [...new Uint8Array(b)];
  }

  function readFloat32LE(u8, offset) {
    return new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getFloat32(offset, true);
  }

  function readUInt16LE(u8, offset) {
    return new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint16(offset, true);
  }

  function readUInt32LE(u8, offset) {
    return new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(offset, true);
  }

  const scaleFloatToNumber = (val, min, max) => Math.round(val * (max - min) + min);
  const DEFINE = {
    MAX_BPM: 260,
    MIN_BPM: 40,
    DEFAULT_VALUE_MIN: 0,
    DEFAULT_VALUE_MAX: 100,
    DRUM_STYLE_MIN: 0,
    DRUM_STYLE_MAX: 50,
    LOOP_STATUS: ["NONE", "REC", "PLAY", "DUB", "STOP", "CLEAR"]
  };

  // Device -> Renderer spontaneous event decoders
  const RENDER_EVENT_MAP = {
    1: {
      event: "preset-save",
      process: (d) => ({ index: d[0], name: hexArrayToString(d.subarray(1, 29)) })
    },
    2: { event: "current-preset-index-change", process: (d) => d[0] },
    3: { event: "device-setting-save", process: () => true },
    4: { event: "current-preset-effect-add", process: (d) => [...d] },
    5: { event: "current-preset-effect-status-change", process: (d) => ({ index: d[0], status: d[1] }) },
    6: { event: "current-preset-effect-remove", process: (d) => d[0] },
    7: { event: "current-preset-effect-position-change", process: (d) => ({ from: d[0], to: d[1] }) },
    8: {
      event: "current-preset-effect-param-change",
      process: (d) => ({ index: d[0], param_index: d[1], param_value: readFloat32LE(d, 4) })
    },
    9: {
      event: "current-preset-effect-replace",
      process: (d) => ({ index: d[0], effect_type: readUInt16LE(d, 2), effect_struct: d.subarray(4) })
    },
    10: {
      event: "current-preset-effect-amp-mode-change",
      process: (d) => ({ index: d[0], effect_struct: [...d.subarray(4)] })
    },
    11: {
      event: "current-preset-effect-cab-mode-change",
      process: (d) => ({ index: d[0], param_index: d[1], param_value: readFloat32LE(d, 4) })
    },
    12: {
      event: "current-preset-effect-mic-mode-change",
      process: (d) => ({ index: d[0], param_index: d[1], param_value: readFloat32LE(d, 4) })
    },
    13: {
      event: "device-setting-global-bpm-value-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), DEFINE.MIN_BPM, DEFINE.MAX_BPM)
    },
    14: {
      event: "device-drummer-bpm-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), DEFINE.MIN_BPM, DEFINE.MAX_BPM)
    },
    15: {
      event: "device-drummer-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    17: { event: "device-drummer-status-change", process: (d) => readFloat32LE(d, 0) },
    19: {
      event: "device-drummer-style-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), DEFINE.DRUM_STYLE_MIN, DEFINE.DRUM_STYLE_MAX)
    },
    20: {
      event: "device-looper-status-change",
      process: (d) => ({ rawStatus: d[0], status: DEFINE.LOOP_STATUS[d[0]] })
    },
    21: {
      event: "device-looper-playback-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    22: {
      event: "device-looper-record-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    24: {
      event: "device-setting-usb-record-left-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    25: {
      event: "device-setting-usb-record-right-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    28: {
      event: "device-setting-usb-playback-left-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    29: {
      event: "device-setting-usb-playback-right-volume-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), 0, 100)
    },
    32: { event: "device-volume-change", process: (d) => readUInt16LE(d, 0) },
    37: {
      event: "device-bpm-change",
      process: (d) => scaleFloatToNumber(readFloat32LE(d, 0), DEFINE.MIN_BPM, DEFINE.MAX_BPM)
    },
    38: { event: "device-setting-global-bpm-status-change", process: (d) => d[0] },
    39: { event: "device-setting-global-cab-change", process: (d) => d[0] },
    53: { event: "device-setting-language-change", process: (d) => d[0] },
    67: { event: "device-status-change", process: (d) => d[0] },
    69: {
      event: "current-preset-effect-exp-param-change",
      process: (d) => ({ index: d[0], param_index: d[1], param_value: readFloat32LE(d, 4) })
    }
  };

  class PacketParser {
    constructor() {
      this.reset();
    }
    reset() {
      this.cache = new Uint8Array(0);
    }
    pushFrame(reportBytes) {
      if (!reportBytes || reportBytes.length === 0) return [];
      const validLen = reportBytes[0];
      if (validLen === 0 || validLen + 1 > reportBytes.length) return [];
      const frame = reportBytes.subarray(1, validLen + 1);
      const merged = new Uint8Array(this.cache.length + frame.length);
      merged.set(this.cache, 0);
      merged.set(frame, this.cache.length);
      this.cache = merged;
      return this.extractPackets();
    }
    extractPackets() {
      const packets = [];
      while (this.cache.length >= 8) {
        let head = -1;
        for (let i = 0; i < this.cache.length - 1; i++) {
          if (this.cache[i] === 0xaa && this.cache[i + 1] === 0x55) {
            head = i;
            break;
          }
        }
        if (head === -1) {
          // Keep trailing 0xAA in case 0x55 arrives next frame
          if (this.cache[this.cache.length - 1] === 0xaa) {
            this.cache = this.cache.subarray(this.cache.length - 1);
          } else {
            this.cache = new Uint8Array(0);
          }
          break;
        }
        if (head > 0) {
          this.cache = this.cache.subarray(head);
        }
        if (this.cache.length < 4) break;
        const pktLen = readUInt16LE(this.cache, 2);
        const totalLen = 2 + 2 + pktLen + 2;
        if (this.cache.length < totalLen) break;

        const checkSlice = this.cache.subarray(2, 2 + 2 + pktLen);
        const crc = getCRC(checkSlice);
        const crcHi = this.cache[2 + 2 + pktLen];
        const crcLo = this.cache[2 + 2 + pktLen + 1];

        if (crc[0] === crcHi && crc[1] === crcLo) {
          const identify = this.cache[4];
          const fn = this.cache[5];
          const dataLen = pktLen - 2;
          const data = dataLen > 0 ? this.cache.slice(6, 6 + dataLen) : new Uint8Array(0);
          packets.push({ identify, function: fn, data });
          this.cache = this.cache.subarray(totalLen);
        } else {
          // Bad CRC: advance past marker and keep scanning
          this.cache = this.cache.subarray(2);
        }
      }
      return packets;
    }
  }

  // ============================================================================
  // 2. IndexedDB Storage for Offline / Direct WebHID Local Presets (.ame200)
  // ============================================================================
  const IDB_NAME = "ame200_studio_web";
  const IDB_STORE = "local_presets";

  function openPresetDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "path" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbListPresets() {
    const db = await openPresetDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetPreset(pathKey) {
    const db = await openPresetDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(pathKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPutPreset(name, bytes) {
    const items = await idbListPresets();
    let finalName = name;
    let count = 1;
    while (items.some((x) => x.path === `idb://${finalName}.ame200`)) {
      finalName = `${name}_${count++}`;
    }
    const record = {
      path: `idb://${finalName}.ame200`,
      name: finalName.slice(0, 28),
      data: Array.from(bytes),
      mtime: Date.now()
    };
    const db = await openPresetDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return record;
  }

  async function idbDeletePreset(pathKey) {
    const db = await openPresetDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(pathKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  }

  // ============================================================================
  // 3. Browser File Picker & Blob Download Helpers (Backup / Restore / Presets)
  // ============================================================================
  const uploadedFiles = new Map();
  let uploadTokenSeq = 1;

  function pickFilesInBrowser(multiple, acceptExts) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = !!multiple;
      if (acceptExts && acceptExts.length) {
        input.accept = acceptExts.map((e) => (e.startsWith(".") ? e : `.${e}`)).join(",");
      }
      input.style.display = "none";
      document.body.appendChild(input);

      let settled = false;
      const finish = (res) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(res);
      };

      input.addEventListener("change", async () => {
        if (!input.files || input.files.length === 0) {
          finish({ canceled: true, filePaths: [] });
          return;
        }
        const paths = [];
        for (const f of input.files) {
          const buf = new Uint8Array(await f.arrayBuffer());
          const token = `__BROWSER_UPLOAD__:${uploadTokenSeq++}:${f.name}`;
          uploadedFiles.set(token, { name: f.name, data: buf });
          paths.push(token);
        }
        finish({ canceled: false, filePaths: paths });
      });

      input.addEventListener("cancel", () => finish({ canceled: true, filePaths: [] }));
      input.click();
    });
  }

  function triggerBrowserDownload(filename, bytes, mime = "application/octet-stream") {
    const blob = new Blob([bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 2000);
  }

  // ============================================================================
  // 4. Preset Migration & Firmware Parser Helpers (Shared with Direct WebHID)
  // ============================================================================
  const PRESET_DATA_SIZE = 852;
  const PRESET_VERSION = 1;
  const OLD_AMP_DENOM = 98;
  const NEW_AMP_DENOM = 108;
  const FX_INDEX_AMP_CAB = 1500;
  const FX_INDEX_AMP = 1501;
  const EFFECT_SIZE = 68;
  const EFFECT_OFFSET = 36;
  const EFFECT_PARAM0_OFFSET = 8;

  function migrateOldPreset(dataArr) {
    const buf = new Uint8Array(dataArr);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const effectNum = buf[32];
    for (let i = 0; i < 12 && i < effectNum; i++) {
      const effectOffset = EFFECT_OFFSET + i * EFFECT_SIZE;
      const effectIndex = view.getUint16(effectOffset, true);
      if (effectIndex !== FX_INDEX_AMP_CAB && effectIndex !== FX_INDEX_AMP) continue;
      const paramOffset = effectOffset + EFFECT_PARAM0_OFFSET;
      const oldFloat = view.getFloat32(paramOffset, true);
      const oldIndex = Math.round(oldFloat * OLD_AMP_DENOM);
      view.setFloat32(paramOffset, oldIndex / NEW_AMP_DENOM, true);
    }
    return [...buf];
  }

  function processPresetData(data, version) {
    return version === 0 ? migrateOldPreset(data) : [...data];
  }

  function parsePresetBuffer(u8) {
    if (u8.length === PRESET_DATA_SIZE) {
      return { data: [...u8], version: 0 };
    } else if (u8.length === PRESET_DATA_SIZE + 4) {
      const version = readUInt32LE(u8, PRESET_DATA_SIZE);
      return { data: [...u8.subarray(0, PRESET_DATA_SIZE)], version };
    }
    return null;
  }

  function parseGnrFile(u8) {
    try {
      let pos = 8;
      const fileSize = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getInt32(pos, true);
      pos += 4;
      if (fileSize <= 0 || fileSize > u8.length) return null;
      const dec = new TextDecoder("ascii");
      while (pos < fileSize) {
        const chunkID = dec.decode(u8.subarray(pos, pos + 4)).toUpperCase();
        pos += 4;
        const chunkSize = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getInt32(pos, true);
        pos += 4;
        if (chunkSize < 0 || pos + chunkSize > u8.length) return null;
        if (chunkID === "DATA") {
          return Array.from(u8.subarray(pos, pos + chunkSize));
        }
        pos += chunkSize;
      }
      return null;
    } catch {
      return null;
    }
  }

  function parseFirmwareBytes(u8) {
    const dec = new TextDecoder("ascii");
    const head = u8.subarray(0, 128);
    const fileTag = {
      TAG: dec.decode(head.subarray(0, 9)),
      PRODUCT_TAG: dec.decode(head.subarray(9, 41)).replace(/\0/g, ""),
      SEND_CMD: head[41],
      REC_CMD: head[42],
      TIMEOUT: readUInt32LE(head, 43),
      UPDATE_BLOCK: head[47],
      UPDATE_ADDR: head.subarray(48, 52),
      VERSION: head[52]
    };
    const blocks = [];
    let offset = 128;
    for (let i = 0; i < fileTag.UPDATE_BLOCK; i++) {
      const btag = u8.subarray(offset, offset + 512);
      offset += 512;
      const blockSize = readUInt32LE(btag, 17);
      const sendCmd = btag[21];
      const tag = {
        BAR_TAG: dec.decode(btag.subarray(0, 9)),
        START_ADDR: btag.subarray(9, 13),
        STOP_ADDR: btag.subarray(13, 17),
        BLOCK_SIZE: btag.subarray(17, 21),
        SEND_CMD: sendCmd,
        REC_CMD: btag[22],
        TIME_OUT: readUInt32LE(btag, 23),
        START_PAGE: btag.subarray(27, 31),
        ROM_ID: btag[31]
      };
      const data = u8.subarray(offset, offset + blockSize);
      offset += blockSize;
      blocks.push({ TAG: tag, DATA: data, DATA_SIZE: blockSize, isNewPort: !!(sendCmd >> 7) });
    }
    return { fileTag, blocks };
  }

  // ============================================================================
  // 5. Renderer Event Bus (ipcRenderer.on / removeAllListeners)
  // ============================================================================
  const rendererListeners = new Map();
  let onRendererEventHook = null;

  function emitToRenderer(channel, payload, skipHook = false) {
    if (!skipHook && onRendererEventHook) {
      try { onRendererEventHook(channel, payload); } catch {}
    }
    const list = rendererListeners.get(channel);
    if (!list || list.length === 0) return;
    const fakeEvent = { sender: null };
    for (const fn of [...list]) {
      try {
        fn(fakeEvent, payload);
      } catch (err) {
        console.error(`[web-bridge] Listener error on ${channel}:`, err);
      }
    }
  }

  // ============================================================================
  // 6. Direct Browser WebHID Engine (100% Client-Side USB HID in Chrome/Edge)
  // ============================================================================
  class DirectWebHidEngine {
    constructor() {
      this.VID = 0x0483;
      this.PID = 0x0002;
      this.BOOT_PID = 0x5703;
      this.device = null;
      this.parser = new PacketParser();
      this.waiters = new Map();
      this.writeChain = Promise.resolve();
      this.boundInput = this.onInputReport.bind(this);

      if (navigator.hid) {
        navigator.hid.addEventListener("disconnect", (e) => {
          if (this.device && e.device === this.device) {
            this.resetDevice();
            emitToRenderer("usb-error", "disconnect");
          }
        });
      }
    }

    isSupported() {
      return typeof navigator !== "undefined" && !!navigator.hid;
    }

    async findAuthorized(pid) {
      if (!this.isSupported()) return null;
      const list = await navigator.hid.getDevices();
      return list.find((d) => d.vendorId === this.VID && d.productId === pid) || null;
    }

    async requestIfNeeded() {
      if (!this.isSupported()) return null;
      let dev = (await this.findAuthorized(this.PID)) || (await this.findAuthorized(this.BOOT_PID));
      if (dev) return dev;
      try {
        const picked = await navigator.hid.requestDevice({
          filters: [
            { vendorId: this.VID, productId: this.PID },
            { vendorId: this.VID, productId: this.BOOT_PID }
          ]
        });
        return picked && picked[0] ? picked[0] : null;
      } catch (err) {
        console.warn("[WebHID] requestDevice canceled or blocked:", err);
        return null;
      }
    }

    onInputReport(event) {
      const u8 = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
      const packets = this.parser.pushFrame(u8);
      for (const pkt of packets) {
        const queue = this.waiters.get(pkt.function);
        if (queue && queue.length > 0) {
          const waiter = queue.shift();
          waiter(pkt.data);
        } else {
          const handler = RENDER_EVENT_MAP[pkt.function];
          if (handler) {
            emitToRenderer(handler.event, handler.process(pkt.data));
          }
        }
      }
    }

    waitEvent(fnId, timeoutMs = 6000) {
      return new Promise((resolve, reject) => {
        let timer = null;
        const cb = (data) => {
          if (timer) clearTimeout(timer);
          resolve(data);
        };
        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            const q = this.waiters.get(fnId);
            if (q) {
              const idx = q.indexOf(cb);
              if (idx >= 0) q.splice(idx, 1);
            }
            reject(new Error(`WebHID timeout waiting for 0x${fnId.toString(16)}`));
          }, timeoutMs);
        }
        if (!this.waiters.has(fnId)) this.waiters.set(fnId, []);
        this.waiters.get(fnId).push(cb);
      });
    }

    async writePacket(data, targetDevice = null) {
      const dev = targetDevice || this.device;
      if (!dev || !dev.opened) throw new Error("WebHID device not open");
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);

      const sendTask = async () => {
        const totalFrames = Math.max(1, Math.ceil(bytes.length / 63));
        for (let i = 0; i < totalFrames; i++) {
          const slice = bytes.subarray(i * 63, (i + 1) * 63);
          const report = new Uint8Array(64);
          report[0] = slice.length;
          report.set(slice, 1);
          await dev.sendReport(0, report);
        }
      };

      this.writeChain = this.writeChain.then(sendTask, sendTask);
      return this.writeChain;
    }

    resetDevice() {
      if (this.device) {
        try {
          this.device.removeEventListener("inputreport", this.boundInput);
          if (this.device.opened) this.device.close();
        } catch {}
        this.device = null;
      }
      this.parser.reset();
      this.waiters.clear();
    }

    async getPresetByIndex(index) {
      const p = this.waitEvent(45);
      await this.writePacket(packingCommandForPC(129, [index & 0xff]));
      const data = await p;
      return [...data.subarray(4)];
    }

    async importPreset(index, data) {
      const p = this.waitEvent(65, 8000);
      await this.writePacket(packingCommandForPC(59, [index & 0xff, 0, 0, 0, ...data]));
      await p;
      return true;
    }

    async getIrNameByIndex(index) {
      try {
        const p = this.waitEvent(137, 4000);
        await this.writePacket(packingCommandForPC(137, [index & 0xff]));
        const res = await p;
        return { status: true, ir: { status: res[1], name: hexArrayToString(res.subarray(2, 28)) } };
      } catch {
        return { status: false, ir: { name: "", status: 0 } };
      }
    }

    async getIRData(index, frameCount = 16) {
      try {
        let name = "";
        const raw = [];
        const start = frameCount === 16 ? 0 : 18;
        for (let i = 0; i < frameCount + 1; i++) {
          const p = this.waitEvent(58, 6000);
          await this.writePacket(packingCommandForPC(58, [index, i + start]));
          const res = await p;
          await delay(150);
          if (i === 0) {
            name = hexArrayToString(res.subarray(1));
          } else {
            raw.push(...res);
          }
        }
        const u8 = new Uint8Array(raw);
        const floats = [];
        for (let i = 0; i + 4 <= u8.length; i += 4) {
          floats.push(readFloat32LE(u8, i));
        }
        return { status: name === "Empty" ? 0 : 1, name, data: floats, rawBytes: raw };
      } catch {
        return { status: 0, name: "Empty", data: [], rawBytes: [] };
      }
    }

    async importIrToDevice(position, name, floatArray) {
      try {
        const buf = new ArrayBuffer(floatArray.length * 4);
        const view = new DataView(buf);
        for (let i = 0; i < floatArray.length; i++) view.setFloat32(i * 4, floatArray[i], true);
        const floatBytes = new Uint8Array(buf);
        const nameBytes = asciiBytes(name, 28);
        const cmds = [packingCommandForPC(56, [0, position, ...nameBytes])];
        const total = Math.ceil(floatBytes.length / 512);
        for (let i = 0; i < total; i++) {
          cmds.push(packingCommandForPC(56, [i + 1, position, ...floatBytes.subarray(i * 512, (i + 1) * 512)]));
        }
        cmds.push(packingCommandForPC(56, [cmds.length, position]));
        for (const cmd of cmds) {
          const p = this.waitEvent(56, 8000);
          await this.writePacket(cmd);
          await p;
          await delay(180);
        }
        return true;
      } catch {
        return false;
      }
    }

    async importAdtToDevice(position, name, dataBytes) {
      try {
        const adtBuf = new Uint8Array(dataBytes);
        const nameBytes = asciiBytes(name, 28);
        const cmds = [packingCommandForPC(56, [18, 20 + position, ...nameBytes])];
        const total = Math.ceil(adtBuf.length / 512);
        for (let i = 0; i < total; i++) {
          cmds.push(packingCommandForPC(56, [18 + i + 1, 20 + position, ...adtBuf.subarray(i * 512, (i + 1) * 512)]));
        }
        cmds.push(packingCommandForPC(56, [18 + cmds.length, 20 + position]));
        for (let i = 0; i < cmds.length; i++) {
          const isLast = i === cmds.length - 1;
          const p = this.waitEvent(56, isLast ? 15000 : 6000);
          await this.writePacket(cmds[i]);
          await p;
          await delay(180);
        }
        return true;
      } catch {
        return false;
      }
    }

    async invoke(channel, args) {
      switch (channel) {
        case "find-boot-device": {
          await this.requestIfNeeded();
          const boot = await this.findAuthorized(this.BOOT_PID);
          return boot ? "webhid://0483:5703" : null;
        }
        case "find-device": {
          await this.requestIfNeeded();
          const dev = await this.findAuthorized(this.PID);
          return dev ? "webhid://0483:0002" : null;
        }
        case "get-device-list": {
          if (!this.isSupported()) return [];
          const devs = await navigator.hid.getDevices();
          return devs.map((d) => ({ vendorId: d.vendorId, productId: d.productId, product: d.productName }));
        }
        case "open-device": {
          const dev = await this.findAuthorized(this.PID);
          if (!dev) return false;
          this.resetDevice();
          if (!dev.opened) await dev.open();
          this.device = dev;
          this.device.addEventListener("inputreport", this.boundInput);
          return true;
        }
        case "close-device": {
          this.resetDevice();
          emitToRenderer("usb-error", "close-device");
          return true;
        }
        case "render-is-ready": {
          try {
            await this.writePacket(packingCommandForPC(68, [0]));
            await delay(200);
            return true;
          } catch {
            return false;
          }
        }
        case "get-device-version-info": {
          try {
            const p = this.waitEvent(135, 4000);
            await this.writePacket(packingCommandForPC(135, []));
            return hexArrayToString(await p);
          } catch {
            return "0.0.0";
          }
        }
        case "get-app-version":
          return "1.2.6";
        case "get-fimware-version": {
          try {
            const res = await fetch("./resources/version.txt");
            const json = await res.json();
            return json.version || "0.0.0";
          } catch {
            return "V1.2.6";
          }
        }
        case "get-cpu-occupancy-rate": {
          try {
            const p = this.waitEvent(51, 3000);
            await this.writePacket(packingCommandForPC(51, [0]));
            return (await p)[0] || 0;
          } catch {
            return 0;
          }
        }
        case "get-device-preset-list": {
          const list = [];
          for (let i = 0; i < 200; i++) {
            const p = this.waitEvent(47, 4000);
            await this.writePacket(packingCommandForPC(131, [i]));
            const d = await p;
            list.push(hexArrayToString(d.subarray(1)));
          }
          return list;
        }
        case "get-device-setting": {
          try {
            const p = this.waitEvent(130, 4000);
            await this.writePacket(packingCommandForPC(130, []));
            return [...(await p)];
          } catch {
            return [];
          }
        }
        case "get-current-preset": {
          const p = this.waitEvent(128, 5000);
          await this.writePacket(packingCommandForPC(128, []));
          return [...(await p)];
        }
        case "get-preset-by-index":
          return await this.getPresetByIndex(args[0]);
        case "set-current-preset-index": {
          try {
            await this.writePacket(packingCommandForPC(2, [args[0]]));
            return true;
          } catch {
            return false;
          }
        }
        case "get-ir-name-by-index":
          return await this.getIrNameByIndex(args[0]);
        case "get-ir-list": {
          const list = [];
          for (let i = 0; i < 20; i++) {
            const r = await this.getIrNameByIndex(i);
            if (!r.status) return { status: false, list: [] };
            list.push(r.ir);
          }
          return { status: true, list };
        }
        case "get-adt-list": {
          const list = [];
          for (let i = 20; i < 30; i++) {
            const r = await this.getIrNameByIndex(i);
            if (!r.status) return { status: false, list: [] };
            list.push(r.ir);
          }
          return { status: true, list };
        }
        case "set-effect-param": {
          try {
            const [fxIdx, paramIdx, val] = args;
            await this.writePacket(packingCommandForPC(8, [fxIdx, paramIdx, 0, 0, ...float32Bytes(val)]));
            return true;
          } catch {
            return false;
          }
        }
        case "set-effect-status": {
          try {
            await this.writePacket(packingCommandForPC(5, [args[0], args[1]]));
            return true;
          } catch {
            return false;
          }
        }
        case "set-effect-position": {
          try {
            await this.writePacket(packingCommandForPC(7, [args[0], args[1]]));
            return true;
          } catch {
            return false;
          }
        }
        case "add-new-effect": {
          try {
            await this.writePacket(packingCommandForPC(4, args[0]));
            return true;
          } catch {
            return false;
          }
        }
        case "delete-effect": {
          try {
            await this.writePacket(packingCommandForPC(6, [args[0]]));
            return true;
          } catch {
            return false;
          }
        }
        case "change-effect": {
          try {
            const [index, effectIndex, effectBuf] = args;
            const idxLo = effectIndex & 0xff;
            const idxHi = (effectIndex >> 8) & 0xff;
            await this.writePacket(packingCommandForPC(9, [index, 0, idxLo, idxHi, ...effectBuf]));
            return true;
          } catch {
            return false;
          }
        }
        case "change-amp-mode": {
          try {
            await this.writePacket(packingCommandForPC(10, [args[0], 0, 0, 0, ...args[1]]));
            return true;
          } catch {
            return false;
          }
        }
        case "change-cab-mode": {
          try {
            const [index, paramIndex, val] = args;
            await this.writePacket(packingCommandForPC(11, [index, paramIndex, 0, 0, ...float32Bytes(val)]));
            return true;
          } catch {
            return false;
          }
        }
        case "change-mic": {
          try {
            const [index, paramIndex, val] = args;
            await this.writePacket(packingCommandForPC(12, [index, paramIndex, 0, 0, ...float32Bytes(val)]));
            return true;
          } catch {
            return false;
          }
        }
        case "save-preset": {
          try {
            await this.writePacket(packingCommandForPC(1, [args[0], ...asciiBytes(args[1], 28)]));
            return true;
          } catch {
            return false;
          }
        }
        case "set-preset-name": {
          try {
            await this.writePacket(packingCommandForPC(47, [args[0], ...asciiBytes(args[1], 28)]));
            return true;
          } catch {
            return false;
          }
        }
        case "import-preset":
          try {
            return await this.importPreset(args[0], args[1]);
          } catch {
            return false;
          }
        case "paste-preset-by-index": {
          try {
            const fromData = await this.getPresetByIndex(args[0]);
            return await this.importPreset(args[1], fromData);
          } catch {
            return false;
          }
        }
        case "import-ir-to-device":
          return await this.importIrToDevice(args[0], args[1], args[2]);
        case "remove-ir": {
          try {
            await this.writePacket(packingCommandForPC(55, [args[0]]));
            return true;
          } catch {
            return false;
          }
        }
        case "import-adt-to-device":
          return await this.importAdtToDevice(args[0], args[1], args[2]);
        case "remove-adt": {
          try {
            await this.writePacket(packingCommandForPC(55, [20 + args[0]]));
            return true;
          } catch {
            return false;
          }
        }
        case "convert-nam-to-adt": {
          // Try calling optional local converter endpoint /api/convert-nam if reachable
          const [namBuffer, position, name] = args;
          try {
            emitToRenderer("nam-convert-progress", { phase: "converting", progress: 15 });
            const resp = await fetch("/api/convert-nam", {
              method: "POST",
              headers: { "Content-Type": "application/octet-stream" },
              body: new Uint8Array(namBuffer)
            });
            if (!resp.ok) return { success: false, errorCode: resp.status };
            const gnrBytes = new Uint8Array(await resp.arrayBuffer());
            emitToRenderer("nam-convert-progress", { phase: "converting", progress: 50 });
            const data = parseGnrFile(gnrBytes);
            if (!data) return { success: false, errorCode: 50 };

            const adtBuf = new Uint8Array(data);
            const nameBytes = asciiBytes(name, 28);
            const cmds = [packingCommandForPC(56, [18, 20 + position, ...nameBytes])];
            const total = Math.ceil(adtBuf.length / 512);
            for (let i = 0; i < total; i++) {
              cmds.push(packingCommandForPC(56, [18 + i + 1, 20 + position, ...adtBuf.subarray(i * 512, (i + 1) * 512)]));
            }
            cmds.push(packingCommandForPC(56, [18 + cmds.length, 20 + position]));
            for (let i = 0; i < cmds.length; i++) {
              const p = this.waitEvent(56, i === cmds.length - 1 ? 15000 : 6000);
              await this.writePacket(cmds[i]);
              await p;
              emitToRenderer("nam-convert-progress", {
                phase: "importing",
                progress: 50 + ((i + 1) / cmds.length) * 50
              });
              await delay(180);
            }
            return { success: true };
          } catch (err) {
            console.error("[WebHID] NAM convert error:", err);
            return { success: false, errorCode: 99 };
          }
        }
        case "set-device-setting-usb-record-left-volume": {
          try {
            await this.writePacket(packingCommandForPC(24, float32Bytes(args[0] / 100)));
            return true;
          } catch {
            return false;
          }
        }
        case "set-device-setting-usb-record-right-volume": {
          try {
            await this.writePacket(packingCommandForPC(25, float32Bytes(args[0] / 100)));
            return true;
          } catch {
            return false;
          }
        }
        case "set-device-setting-usb-playback-left-volume": {
          try {
            await this.writePacket(packingCommandForPC(28, float32Bytes(args[0] / 100)));
            return true;
          } catch {
            return false;
          }
        }
        case "set-device-setting-usb-playback-right-volume": {
          try {
            await this.writePacket(packingCommandForPC(29, float32Bytes(args[0] / 100)));
            return true;
          } catch {
            return false;
          }
        }
        case "set-device-setting-language": {
          try {
            await this.writePacket(packingCommandForPC(53, [args[0]]));
            return true;
          } catch {
            return false;
          }
        }
        case "set-device-setting-global-cab": {
          try {
            await this.writePacket(packingCommandForPC(39, [args[0] ? 1 : 0]));
            return true;
          } catch {
            return false;
          }
        }
        case "set-device-setting-global-bpm-status": {
          try {
            await this.writePacket(packingCommandForPC(38, [args[0] ? 1 : 0]));
            return true;
          } catch {
            return false;
          }
        }
        case "lock-device":
          try {
            await this.writePacket(packingCommandForPC(67, [0]));
            return true;
          } catch {
            return false;
          }
        case "unlock-device":
          try {
            await this.writePacket(packingCommandForPC(67, [1]));
            return true;
          } catch {
            return false;
          }
        case "reset-device":
          try {
            await this.writePacket(packingCommandForPC(42, [0]));
            return true;
          } catch {
            return false;
          }
        case "toggle-device-status":
          try {
            await this.writePacket(packingCommandForPC(136, [1]));
            return true;
          } catch {
            return false;
          }

        // Local Presets (IndexedDB in Direct WebHID Mode)
        case "get-local-preset-list": {
          const items = await idbListPresets();
          return items.map((x) => ({ name: x.name, path: x.path }));
        }
        case "save-preset-to-local": {
          try {
            const data = await this.getPresetByIndex(args[0]);
            if (!data || data.length < PRESET_DATA_SIZE) return { status: false, path: "", name: "" };
            const name = hexArrayToString(data.slice(0, 28)) || "untitled";
            const saveBuf = new Uint8Array(PRESET_DATA_SIZE + 4);
            saveBuf.set(data.slice(0, PRESET_DATA_SIZE), 0);
            new DataView(saveBuf.buffer).setUint32(PRESET_DATA_SIZE, PRESET_VERSION, true);
            const rec = await idbPutPreset(name, saveBuf);
            return { status: true, path: rec.path, name: rec.name };
          } catch {
            return { status: false, path: "", name: "" };
          }
        }
        case "import-local-preset": {
          try {
            const [pathKey, presetIndex] = args;
            const rec = await idbGetPreset(pathKey);
            if (!rec) return { status: false, fileName: "" };
            const u8 = new Uint8Array(rec.data);
            const parsed = parsePresetBuffer(u8);
            if (!parsed) return { status: false, fileName: "" };
            let fileName = rec.name.slice(0, 15).replace(/[^\x20-\x7E]/g, " ").trim() || "untitled";
            const processed = processPresetData(parsed.data, parsed.version);
            const outBuf = new Uint8Array(processed);
            outBuf.fill(0, 0, 28);
            outBuf.set(asciiBytes(fileName, 28), 0);
            const ok = await this.importPreset(presetIndex, [...outBuf]);
            return ok ? { status: true, fileName } : { status: false, fileName: "" };
          } catch {
            return { status: false, fileName: "" };
          }
        }
        case "delete-file":
          return await idbDeletePreset(args[0]);
        case "open-local-preset-dir":
          openPresetManagerModal();
          return true;

        // Backup & Restore in Browser
        case "show-save-dialog": {
          const [fileName, , exts] = args;
          const ext = exts && exts[0] ? `.${exts[0]}` : ".amebk";
          return { canceled: false, filePath: `__BROWSER_DOWNLOAD__:${fileName}${ext}` };
        }
        case "show-file-select-dialog": {
          const [multiple, fileTypes] = args;
          const exts = (fileTypes || []).flatMap((f) => f.extensions || []);
          return await pickFilesInBrowser(multiple, exts);
        }
        case "export-backup": {
          try {
            const targetName = String(args[0] || "AME200-BACKUP.amebk").replace("__BROWSER_DOWNLOAD__:", "");
            await this.invoke("lock-device", []);
            const BG = { version: 1, presetList: [], irList: [], adtList: [], config: [] };
            for (let i = 0; i < 200; i++) {
              const preset = await this.getPresetByIndex(i);
              await delay(60);
              BG.presetList.push([...preset]);
            }
            for (let i = 0; i < 20; i++) {
              const ir = await this.getIRData(i, 16);
              BG.irList.push({ status: ir.status, buffer: ir.data, name: ir.name });
            }
            for (let i = 0; i < 10; i++) {
              const adt = await this.getIRData(20 + i, 20);
              BG.adtList.push({ status: adt.status, buffer: adt.rawBytes, name: adt.name });
            }
            BG.config.push(...(await this.invoke("get-device-setting", [])));
            await this.invoke("unlock-device", []);
            triggerBrowserDownload(targetName, new TextEncoder().encode(JSON.stringify(BG)), "application/json");
            return true;
          } catch (err) {
            console.error("[WebHID] export-backup failed:", err);
            return false;
          }
        }
        case "import-backup": {
          try {
            const uploaded = uploadedFiles.get(args[0]);
            if (!uploaded) return false;
            const data = JSON.parse(new TextDecoder().decode(uploaded.data));
            const isOld = data.version === undefined;
            await this.invoke("lock-device", []);
            for (let i = 0; i < data.presetList.length; i++) {
              await this.importPreset(i, processPresetData(data.presetList[i], isOld ? 0 : 1));
            }
            for (let i = 0; i < data.irList.length; i++) {
              await this.importIrToDevice(i, data.irList[i].name, data.irList[i].buffer);
            }
            if (Array.isArray(data.adtList)) {
              for (let i = 0; i < data.adtList.length; i++) {
                if (data.adtList[i].status === 1) {
                  await this.importAdtToDevice(i, data.adtList[i].name, data.adtList[i].buffer);
                }
              }
            }
            const p = this.waitEvent(66, 8000);
            await this.writePacket(packingCommandForPC(60, [...data.config]));
            await p;
            await this.writePacket(packingCommandForPC(61, []));
            return true;
          } catch (err) {
            console.error("[WebHID] import-backup failed:", err);
            return false;
          }
        }
        case "window-get-state":
          return !!document.fullscreenElement;
        case "tuner-list-host-inputs":
          return [];
        case "tuner-start-host-input":
          return { ok: false, error: "Host PC audio bridge requires Wireless Server mode." };
        case "tuner-stop-host-input":
          return { ok: true };
        case "tuner-get-host-status":
          return { supported: false, running: false };
        default:
          console.warn("[WebHID] Unhandled invoke:", channel);
          return null;
      }
    }

    async send(channel, args) {
      switch (channel) {
        case "set-device-setting-global-bpm":
          await this.writePacket(packingCommandForPC(13, float32Bytes(args[0]))).catch(() => {});
          break;
        case "set-preset-bpm":
          await this.writePacket(packingCommandForPC(37, float32Bytes(args[0]))).catch(() => {});
          break;
        case "update-firmware":
          this.updateFirmware();
          break;
      }
    }

    async updateFirmware() {
      let bootDev = await this.findAuthorized(this.BOOT_PID);
      if (!bootDev && this.isSupported()) {
        // Bootloader has a separate USB PID (0x5703), so request user click if needed
        bootDev = await promptBootloaderDevice(this.VID, this.BOOT_PID);
      }
      if (!bootDev) {
        emitToRenderer("update-error", "boot device not found");
        return;
      }
      try {
        if (!bootDev.opened) await bootDev.open();
        const readOneReport = () =>
          new Promise((resolve, reject) => {
            const t = setTimeout(() => {
              bootDev.removeEventListener("inputreport", handler);
              reject(new Error("bootloader read timeout"));
            }, 15000);
            const handler = (ev) => {
              clearTimeout(t);
              bootDev.removeEventListener("inputreport", handler);
              resolve(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength));
            };
            bootDev.addEventListener("inputreport", handler);
          });

        const fwResp = await fetch("./resources/AME-200.mr");
        const fwBytes = new Uint8Array(await fwResp.arrayBuffer());
        const fw = parseFirmwareBytes(fwBytes);

        let p = readOneReport();
        await this.writePacket(packingCommand(0, [0]), bootDev);
        await p;

        const eraseCmd =
          fw.fileTag.VERSION === 0
            ? packingCommand(fw.fileTag.SEND_CMD, [...fw.fileTag.UPDATE_ADDR])
            : packingCommand(
                fw.fileTag.SEND_CMD,
                fw.blocks.flatMap((b) => [b.TAG.ROM_ID, ...b.TAG.START_PAGE, ...b.TAG.BLOCK_SIZE])
              );

        p = readOneReport();
        await this.writePacket(eraseCmd, bootDev);
        const eraseRes = await p;
        // Note: in WebHID inputreport, reportId 0 is stripped so offsets shift by 0 vs node-hid
        if (eraseRes && eraseRes[5] !== 3 && eraseRes[4] !== 3) {
          throw new Error("erase failed");
        }

        const totalSize = fw.blocks.reduce((acc, b) => acc + b.DATA_SIZE, 0);
        let written = 0;
        let lastEmit = 0;

        for (const blk of fw.blocks) {
          const chunkSize = blk.isNewPort ? 1024 : 512;
          const basePage = readUInt32LE(blk.TAG.START_PAGE, 0);
          let page = 0;
          for (let off = 0; off < blk.DATA.length; off += chunkSize) {
            const slice = blk.DATA.subarray(off, off + chunkSize);
            const pageNum = basePage + page;
            const pageHi = (pageNum >> 8) & 0xff;
            const pageLo = pageNum & 0xff;
            const sendCmd = packingCommand(blk.TAG.SEND_CMD, [pageHi, pageLo, ...slice]);
            p = readOneReport();
            await this.writePacket(sendCmd, bootDev);
            await p;
            written += slice.length;
            const now = Date.now();
            if (now - lastEmit > 400) {
              lastEmit = now;
              emitToRenderer("update-progress", ((written / totalSize) * 100).toFixed(2));
            }
            page++;
          }
        }

        await this.writePacket(packingCommand(255, [0]), bootDev);
        await bootDev.close();
        emitToRenderer("update-complete");
      } catch (err) {
        emitToRenderer("update-error", err.message || String(err));
      }
    }
  }

  function promptBootloaderDevice(vid, bootPid) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.style.cssText =
        "position:fixed;inset:0;z-index:99999;background:rgba(15,18,22,0.88);display:flex;align-items:center;justify-content:center;";
      overlay.innerHTML = `
        <div style="background:#1d2329;border:1px solid #00ffb8;border-radius:8px;padding:24px;max-width:400px;text-align:center;color:#fff;font-family:sans-serif;">
          <h3 style="color:#00ffb8;margin-bottom:10px;">Authorize Bootloader (WebHID)</h3>
          <p style="font-size:13px;color:#cbd5e1;margin-bottom:18px;">
            Your AME-200 rebooted into Firmware Update mode. Click below and select the bootloader device in your browser prompt.
          </p>
          <button id="ame-boot-btn" style="background:#00ffb8;color:#111;border:none;padding:9px 20px;border-radius:4px;font-weight:700;cursor:pointer;">
            Select Bootloader
          </button>
        </div>`;
      document.body.appendChild(overlay);
      overlay.querySelector("#ame-boot-btn").addEventListener("click", async () => {
        try {
          const picked = await navigator.hid.requestDevice({ filters: [{ vendorId: vid, productId: bootPid }] });
          overlay.remove();
          resolve(picked && picked[0] ? picked[0] : null);
        } catch {
          overlay.remove();
          resolve(null);
        }
      });
    });
  }

  // ============================================================================
  // 7. Wireless Wi-Fi WebSocket Engine (Connects any Phone / Tablet / Browser)
  // ============================================================================
  class WirelessSocketEngine {
    constructor() {
      this.ws = null;
      this.connected = false;
      this.reqId = 1;
      this.pending = new Map();
      this.serverInfo = null;
      this.connectPromise = null;
    }

    ensureConnected() {
      if (this.connected && this.ws && this.ws.readyState === WebSocket.OPEN) {
        return Promise.resolve(true);
      }
      if (this.connectPromise) return this.connectPromise;

      this.connectPromise = new Promise((resolve) => {
        try {
          const proto = location.protocol === "https:" ? "wss:" : "ws:";
          const wsUrl = `${proto}//${location.host}/ws`;
          const ws = new WebSocket(wsUrl);
          const timer = setTimeout(() => {
            try { ws.close(); } catch {}
            this.connected = false;
            this.connectPromise = null;
            resolve(false);
          }, 2500);

          ws.onopen = () => {
            clearTimeout(timer);
            this.ws = ws;
            this.connected = true;
            this.connectPromise = null;
            updateFloatingBadge();
            resolve(true);
          };

          ws.onmessage = (ev) => {
            try {
              const msg = JSON.parse(ev.data);
              if (msg.type === "res") {
                const p = this.pending.get(msg.id);
                if (p) {
                  this.pending.delete(msg.id);
                  if (msg.error) p.reject(new Error(msg.error));
                  else p.resolve(msg.result);
                }
              } else if (msg.type === "event") {
                emitToRenderer(msg.channel, msg.data);
              } else if (msg.type === "server-info") {
                this.serverInfo = msg.data;
                updateFloatingBadge();
              }
            } catch (e) {
              console.error("[WirelessWS] Parse error:", e);
            }
          };

          ws.onclose = () => {
            clearTimeout(timer);
            const wasConnected = this.connected;
            this.connected = false;
            this.ws = null;
            this.connectPromise = null;
            for (const [, p] of this.pending) p.reject(new Error("WebSocket closed"));
            this.pending.clear();
            updateFloatingBadge();
            if (wasConnected && currentMode === "wireless") {
              emitToRenderer("usb-error", "ws-disconnect");
              setTimeout(() => {
                if (currentMode === "wireless") this.ensureConnected();
              }, 2000);
            }
            resolve(false);
          };

          ws.onerror = () => {
            clearTimeout(timer);
          };
        } catch {
          this.connectPromise = null;
          resolve(false);
        }
      });

      return this.connectPromise;
    }

    async rpc(method, channel, args) {
      const ok = await this.ensureConnected();
      if (!ok) throw new Error("Wireless bridge server unreachable");
      const id = this.reqId++;
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        this.ws.send(JSON.stringify({ id, method, channel, args }));
      });
    }

    async invoke(channel, args) {
      // Intercept browser-side dialogs so phone/tablet backup & restore download/upload natively
      if (channel === "show-save-dialog") {
        const [fileName, , exts] = args;
        const ext = exts && exts[0] ? `.${exts[0]}` : ".amebk";
        return { canceled: false, filePath: `__BROWSER_DOWNLOAD__:${fileName}${ext}` };
      }
      if (channel === "show-file-select-dialog") {
        const [multiple, fileTypes] = args;
        const exts = (fileTypes || []).flatMap((f) => f.extensions || []);
        return await pickFilesInBrowser(multiple, exts);
      }
      if (channel === "export-backup" && String(args[0] || "").startsWith("__BROWSER_DOWNLOAD__:")) {
        const fileName = String(args[0]).replace("__BROWSER_DOWNLOAD__:", "");
        const res = await this.rpc("invoke", "export-backup-browser", [fileName]);
        if (res && res.ok && res.json) {
          triggerBrowserDownload(fileName, new TextEncoder().encode(res.json), "application/json");
          return true;
        }
        return false;
      }
      if (channel === "import-backup" && String(args[0] || "").startsWith("__BROWSER_UPLOAD__:")) {
        const uploaded = uploadedFiles.get(args[0]);
        if (!uploaded) return false;
        const jsonStr = new TextDecoder().decode(uploaded.data);
        return await this.rpc("invoke", "import-backup-browser", [jsonStr]);
      }
      if (channel === "open-local-preset-dir") {
        openPresetManagerModal();
        return true;
      }
      if (channel === "window-get-state") {
        return !!document.fullscreenElement;
      }
      return await this.rpc("invoke", channel, args);
    }

    send(channel, args) {
      this.rpc("send", channel, args).catch(() => {});
    }
  }

  // ============================================================================
  // 8. Mode Router + window.electron Polyfill
  // ============================================================================
  const webHidEngine = new DirectWebHidEngine();
  const wirelessEngine = new WirelessSocketEngine();

  // Default mode: "wireless" if served over HTTP/HTTPS with WS server, else "webhid"
  let currentMode = localStorage.getItem("ame200_transport_mode") || "wireless";
  let mobileScaleEnabled = localStorage.getItem("ame200_mobile_fit") !== "0";

  async function initTransportMode() {
    if (currentMode === "wireless") {
      const wsOk = await wirelessEngine.ensureConnected();
      if (!wsOk && webHidEngine.isSupported()) {
        currentMode = "webhid";
      }
    } else if (currentMode === "webhid" && !webHidEngine.isSupported()) {
      currentMode = "wireless";
      await wirelessEngine.ensureConnected();
    }
    updateFloatingBadge();
  }

  function handleWindowChannel(channel) {
    if (channel === "window-maximize" || channel === "window-restore") {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().then(() => {
          emitToRenderer("window-state-change", true);
        }).catch(() => {});
      } else {
        document.exitFullscreen?.().then(() => {
          emitToRenderer("window-state-change", false);
        }).catch(() => {});
      }
      return true;
    }
    if (channel === "window-minimize" || channel === "window-close") {
      return true;
    }
    return false;
  }

  // Track pedal USB & Global BPM + Tuner calibration status for bidirectional sync
  let bridgeUsbOpen = false;
  let bridgeGlobalBpmActive = false;
  let bridgeTunerSettings = { baseFreq: 440, volume: 0, fromHardware: false };
  const bpmSyncCallbacks = new Set();
  const tunerSyncCallbacks = new Set();

  function notifyBpmListeners(bpm) {
    const rounded = Math.round(Number(bpm));
    if (!Number.isFinite(rounded) || rounded < 30 || rounded > 300) return;
    for (const cb of bpmSyncCallbacks) {
      try { cb(rounded); } catch {}
    }
  }

  function notifyTunerListeners(settings) {
    for (const cb of tunerSyncCallbacks) {
      try { cb({ ...settings }); } catch {}
    }
  }

  onRendererEventHook = (channel, payload) => {
    if (channel === "usb-error") bridgeUsbOpen = false;
    if (channel === "device-setting-global-bpm-status-change") bridgeGlobalBpmActive = payload === 1;
    if (channel === "device-bpm-change" && !bridgeGlobalBpmActive) notifyBpmListeners(payload);
    if (channel === "device-setting-global-bpm-value-change" && bridgeGlobalBpmActive) notifyBpmListeners(payload);
  };

  const ipcRenderer = {
    invoke: async (channel, ...args) => {
      let res;
      const isHostTunerChannel =
        channel === "tuner-list-host-inputs" ||
        channel === "tuner-start-host-input" ||
        channel === "tuner-stop-host-input" ||
        channel === "tuner-get-host-status";

      if (currentMode === "webhid" && !isHostTunerChannel) {
        res = await webHidEngine.invoke(channel, args);
      } else {
        try {
          res = await wirelessEngine.invoke(channel, args);
        } catch (err) {
          if (!isHostTunerChannel) {
            console.warn(`[web-bridge] Wireless invoke(${channel}) failed:`, err.message);
          }
          if (channel === "get-local-preset-list" || channel === "tuner-list-host-inputs") return [];
          if (channel === "tuner-start-host-input") return { ok: false, error: err.message };
          if (channel === "tuner-stop-host-input") return { ok: true };
          if (channel === "tuner-get-host-status") return { supported: false, running: false };
          if (channel === "get-fimware-version") return "V1.2.6";
          if (channel === "get-app-version") return "1.2.6";
          return false;
        }
      }
      if (channel === "open-device" && res) bridgeUsbOpen = true;
      if (channel === "close-device") bridgeUsbOpen = false;
      if (channel === "set-device-setting-global-bpm-status" && res) bridgeGlobalBpmActive = !!args[0];
      if (channel === "get-device-setting" && Array.isArray(res) && res.length >= 8) {
        const u8 = new Uint8Array(res);
        bridgeGlobalBpmActive = u8[2] === 1;
        if (bridgeGlobalBpmActive) {
          const gFloat = readFloat32LE(u8, 4);
          notifyBpmListeners(Math.round(gFloat * 220 + 40));
        }
        if (u8.length >= 91) {
          const tVol = u8[72];
          const tFreq = readUInt16LE(u8, 89);
          bridgeTunerSettings = {
            baseFreq: tFreq >= 430 && tFreq <= 450 ? tFreq : 440,
            volume: Math.min(100, Math.max(0, tVol)),
            fromHardware: true
          };
          notifyTunerListeners(bridgeTunerSettings);
        }
      }
      if (channel === "get-current-preset" && Array.isArray(res) && res.length >= 36 && !bridgeGlobalBpmActive) {
        const u8 = new Uint8Array(res);
        const pFloat = readFloat32LE(u8, 28);
        notifyBpmListeners(Math.round(pFloat * 220 + 40));
      }
      return res;
    },
    send: (channel, ...args) => {
      if (handleWindowChannel(channel)) return;
      if (channel === "set-preset-bpm" || channel === "set-device-setting-global-bpm") {
        notifyBpmListeners(Math.round(Number(args[0]) * 220 + 40));
      }
      if (currentMode === "webhid") {
        webHidEngine.send(channel, args);
      } else {
        wirelessEngine.send(channel, args);
      }
    },
    on: (channel, listener) => {
      if (!rendererListeners.has(channel)) rendererListeners.set(channel, []);
      rendererListeners.get(channel).push(listener);
      return () => {
        const arr = rendererListeners.get(channel);
        if (!arr) return;
        const idx = arr.indexOf(listener);
        if (idx >= 0) arr.splice(idx, 1);
      };
    },
    removeAllListeners: (channel) => {
      rendererListeners.delete(channel);
    }
  };

  window.electron = { ipcRenderer };
  window.api = {};
  window.__ame200Bridge = {
    isUsbConnected: () => bridgeUsbOpen,
    isGlobalBpm: () => bridgeGlobalBpmActive,
    getTransportMode: () => currentMode,
    isWirelessConnected: () => wirelessEngine.connected,
    isHostTunerSupported: () => !!wirelessEngine.serverInfo?.hostTunerSupported,
    getTunerSettings: () => ({ ...bridgeTunerSettings }),
    onPedalTunerSettingChange: (cb) => {
      tunerSyncCallbacks.add(cb);
      return () => tunerSyncCallbacks.delete(cb);
    },
    onPedalBpmChange: (cb) => {
      bpmSyncCallbacks.add(cb);
      return () => bpmSyncCallbacks.delete(cb);
    },
    triggerAutoPresetSwitch: async (presetIndex) => {
      const idx = Math.max(0, Math.min(199, Math.trunc(Number(presetIndex) || 0)));
      if (window.__ame200ModernApp?.selectPresetFromAutomation) {
        return await window.__ame200ModernApp.selectPresetFromAutomation(idx);
      }
      if (bridgeUsbOpen) {
        await ipcRenderer.invoke("set-current-preset-index", idx);
      }
      emitToRenderer("current-preset-index-change", idx);
      return true;
    },
    triggerAutoEffectStatus: async (fxPos, status) => {
      const pos = Math.max(0, Math.min(11, Math.trunc(Number(fxPos) || 0)));
      const st = status ? 1 : 0;
      if (window.__ame200ModernApp?.setEffectStatusFromAutomation) {
        return await window.__ame200ModernApp.setEffectStatusFromAutomation(pos, st);
      }
      if (bridgeUsbOpen) {
        await ipcRenderer.invoke("set-effect-status", pos, st);
      }
      emitToRenderer("current-preset-effect-status-change", { index: pos, status: st });
      return true;
    },
    setPedalBpm: (bpm) => {
      const clamped = Math.max(40, Math.min(260, Math.round(Number(bpm))));
      const floatVal = (clamped - 40) / 220;
      if (bridgeGlobalBpmActive) {
        emitToRenderer("device-setting-global-bpm-value-change", clamped, true);
        if (bridgeUsbOpen) {
          if (currentMode === "webhid") webHidEngine.send("set-device-setting-global-bpm", [floatVal]);
          else wirelessEngine.send("set-device-setting-global-bpm", [floatVal]);
        }
      } else {
        emitToRenderer("device-bpm-change", clamped, true);
        if (bridgeUsbOpen) {
          if (currentMode === "webhid") webHidEngine.send("set-preset-bpm", [floatVal]);
          else wirelessEngine.send("set-preset-bpm", [floatVal]);
        }
      }
    }
  };

  document.addEventListener("fullscreenchange", () => {
    emitToRenderer("window-state-change", !!document.fullscreenElement);
  });

  // ============================================================================
  // 9. Preset Manager Modal (Upload / Download .ame200 Presets from any Device)
  // ============================================================================
  async function openPresetManagerModal() {
    const existing = document.getElementById("ame-preset-modal");
    if (existing) existing.remove();

    const list = (await ipcRenderer.invoke("get-local-preset-list")) || [];

    const overlay = document.createElement("div");
    overlay.id = "ame-preset-modal";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99998;background:rgba(12,15,18,0.82);display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.innerHTML = `
      <div style="background:#1d2329;border:1px solid rgba(0,255,184,0.45);border-radius:8px;width:500px;max-width:95vw;max-height:82vh;display:flex;flex-direction:column;color:#fff;font-family:Inter,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
        <div style="padding:14px 18px;border-bottom:1px solid #2c343a;display:flex;justify-content:space-between;align-items:center;">
          <div style="font-weight:600;color:#00ffb8;font-size:15px;">Local Presets (.ame200) — ${
            currentMode === "wireless" ? "Synced with Host PC" : "Browser Storage"
          }</div>
          <button id="ame-pm-close" style="background:transparent;border:none;color:#94a3b8;font-size:20px;cursor:pointer;line-height:1;">&times;</button>
        </div>
        <div style="padding:14px 18px;border-bottom:1px solid #2c343a;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button id="ame-pm-upload" style="background:#00ffb8;color:#111;border:none;padding:7px 14px;border-radius:4px;font-weight:600;font-size:13px;cursor:pointer;">
            + Upload .ame200 Files
          </button>
          <span style="font-size:12px;color:#94a3b8;">Tip: Drag presets between Device &amp; PC lists in the main UI.</span>
        </div>
        <div id="ame-pm-list" style="padding:10px 18px;overflow-y:auto;flex:1;min-height:140px;">
          ${
            list.length === 0
              ? '<div style="color:#64748b;font-size:13px;padding:24px 0;text-align:center;">No local .ame200 presets yet. Drag a preset from the left Device list to PC, or upload .ame200 files above.</div>'
              : list
                  .map(
                    (item, idx) => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 6px;border-bottom:1px solid #262d34;font-size:13px;">
                <span>${String(idx + 1).padStart(2, "0")}. <strong>${item.name}</strong></span>
                <button class="ame-pm-dl" data-index="${idx}" style="background:#293139;color:#00ffb8;border:1px solid #3c4854;padding:4px 10px;border-radius:4px;font-size:12px;cursor:pointer;">
                  Download
                </button>
              </div>`
                  )
                  .join("")
          }
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
    overlay.querySelector("#ame-pm-close").addEventListener("click", () => overlay.remove());

    overlay.querySelector("#ame-pm-upload").addEventListener("click", async () => {
      const picked = await pickFilesInBrowser(true, ["ame200"]);
      if (picked.canceled) return;
      for (const token of picked.filePaths) {
        const entry = uploadedFiles.get(token);
        if (!entry) continue;
        const baseName = entry.name.replace(/\.ame200$/i, "").slice(0, 28) || "untitled";
        if (currentMode === "webhid") {
          await idbPutPreset(baseName, entry.data);
        } else {
          await wirelessEngine.rpc("invoke", "upload-local-preset-browser", [baseName, Array.from(entry.data)]);
        }
      }
      // Trigger UI refresh button if mounted
      document.querySelector(".local_preset-list .ref")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      overlay.remove();
      openPresetManagerModal();
    });

    overlay.querySelectorAll(".ame-pm-dl").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = list[Number(btn.dataset.index)];
        if (!item) return;
        if (currentMode === "webhid") {
          const rec = await idbGetPreset(item.path);
          if (rec) triggerBrowserDownload(`${rec.name}.ame200`, new Uint8Array(rec.data));
        } else {
          const res = await wirelessEngine.rpc("invoke", "read-file-buffer", [item.path]);
          if (res && res.status) triggerBrowserDownload(`${item.name}.ame200`, new Uint8Array(res.data));
        }
      });
    });
  }

  // ============================================================================
  // 10. Wireless & WebHID Control Pill + Mobile Touch & Viewport Adapter
  // ============================================================================
  let badgeEl = null;

  function applyResponsiveScale() {
    const activeUi = localStorage.getItem("ame200_ui_mode") || "modern";
    if (activeUi !== "classic") return;
    const vpMeta = document.querySelector('meta[name="viewport"]');
    if (vpMeta) {
      vpMeta.setAttribute(
        "content",
        mobileScaleEnabled ? "width=1280, user-scalable=yes" : "width=device-width, initial-scale=1.0, user-scalable=yes"
      );
    }
  }

  function updateFloatingBadge() {
    if (!badgeEl) return;
    const isWireless = currentMode === "wireless";
    const wsOk = wirelessEngine.connected;
    const hidSupported = webHidEngine.isSupported();
    const lanUrls = wirelessEngine.serverInfo?.lanUrls || [];

    const dotColor = isWireless ? (wsOk ? "#00ffb8" : "#f59e0b") : hidSupported ? "#38bdf8" : "#ef4444";
    const label = isWireless
      ? wsOk
        ? "Wi-Fi Bridge Ready"
        : "Wi-Fi Bridge Offline"
      : hidSupported
      ? "Direct WebHID Mode"
      : "WebHID Unsupported";

    badgeEl.querySelector("#ame-mode-dot").style.background = dotColor;
    badgeEl.querySelector("#ame-mode-text").textContent = label;
    badgeEl.dataset.lan = lanUrls.join(" , ");
  }

  function openWirelessModal() {
    const existing = document.getElementById("ame-wireless-modal");
    if (existing) {
      existing.remove();
      return;
    }
    const lanUrls = wirelessEngine.serverInfo?.lanUrls || [location.origin];
    const hidSupported = webHidEngine.isSupported();
    const hidConnected = !!wirelessEngine.serverInfo?.hidOpen;

    const overlay = document.createElement("div");
    overlay.id = "ame-wireless-modal";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:rgba(12,15,18,0.82);display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.innerHTML = `
      <div style="background:#1d2329;border:1px solid rgba(0,255,184,0.5);border-radius:8px;width:460px;max-width:95vw;padding:20px;color:#fff;font-family:Inter,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,0.65);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div style="font-weight:700;font-size:16px;color:#00ffb8;">AME-200 Web &amp; Wireless Control</div>
          <button id="ame-wm-close" style="background:transparent;border:none;color:#94a3b8;font-size:20px;cursor:pointer;">&times;</button>
        </div>

        <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.05em;">Connection Transport</div>
        <div style="display:flex;gap:8px;margin-bottom:16px;">
          <button id="ame-mode-ws" style="flex:1;padding:10px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;border:1px solid ${
            currentMode === "wireless" ? "#00ffb8" : "#38424b"
          };background:${currentMode === "wireless" ? "rgba(0,255,184,0.14)" : "#16191c"};color:${
      currentMode === "wireless" ? "#00ffb8" : "#cbd5e1"
    };">
            Wi-Fi Bridge (All Browsers &amp; Phones)
          </button>
          <button id="ame-mode-hid" ${hidSupported ? "" : "disabled"} style="flex:1;padding:10px;border-radius:6px;cursor:${
      hidSupported ? "pointer" : "not-allowed"
    };font-weight:600;font-size:13px;border:1px solid ${
      currentMode === "webhid" ? "#38bdf8" : "#38424b"
    };background:${currentMode === "webhid" ? "rgba(56,189,248,0.14)" : "#16191c"};color:${
      !hidSupported ? "#475569" : currentMode === "webhid" ? "#38bdf8" : "#cbd5e1"
    };">
            Direct WebHID ${hidSupported ? "(Chrome/Edge)" : "(Desktop Chrome Only)"}
          </button>
        </div>

        <div style="background:#16191c;border:1px solid #2c343a;border-radius:6px;padding:12px;margin-bottom:14px;">
          <div style="font-size:12px;color:#00ffb8;font-weight:600;margin-bottom:6px;">Open Wirelessly on Phone / Tablet (Same Wi-Fi):</div>
          ${lanUrls
            .map(
              (u) =>
                `<div style="font-family:monospace;font-size:14px;color:#f8fafc;padding:4px 0;user-select:text;-webkit-user-select:text;">${u}</div>`
            )
            .join("")}
          <div style="font-size:11px;color:#94a3b8;margin-top:6px;">
            Note: Disconnect USB inside the desktop Electron app first so only one controller drives the pedal at a time.
            ${hidConnected ? '<span style="color:#00ffb8;">(Host USB currently active)</span>' : ""}
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px solid #2c343a;">
          <label style="font-size:13px;color:#cbd5e1;display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="ame-fit-toggle" ${mobileScaleEnabled ? "checked" : ""} />
            Auto-fit layout on mobile screens (&lt;1280px)
          </label>
          <button id="ame-open-presets" style="background:#293139;color:#fff;border:1px solid #475569;padding:6px 12px;border-radius:4px;font-size:12px;cursor:pointer;">
            Presets (.ame200)
          </button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
    overlay.querySelector("#ame-wm-close").addEventListener("click", () => overlay.remove());

    overlay.querySelector("#ame-mode-ws").addEventListener("click", async () => {
      if (currentMode !== "wireless") {
        webHidEngine.resetDevice();
        emitToRenderer("usb-error", "switch-mode");
        currentMode = "wireless";
        localStorage.setItem("ame200_transport_mode", "wireless");
        await wirelessEngine.ensureConnected();
        updateFloatingBadge();
      }
      overlay.remove();
    });

    overlay.querySelector("#ame-mode-hid").addEventListener("click", () => {
      if (!hidSupported) return;
      if (currentMode !== "webhid") {
        emitToRenderer("usb-error", "switch-mode");
        currentMode = "webhid";
        localStorage.setItem("ame200_transport_mode", "webhid");
        updateFloatingBadge();
      }
      overlay.remove();
    });

    overlay.querySelector("#ame-fit-toggle").addEventListener("change", (e) => {
      mobileScaleEnabled = e.target.checked;
      localStorage.setItem("ame200_mobile_fit", mobileScaleEnabled ? "1" : "0");
      applyResponsiveScale();
    });

    overlay.querySelector("#ame-open-presets").addEventListener("click", () => {
      overlay.remove();
      openPresetManagerModal();
    });
  }

  // Touch -> Mouse bridge for Vue Sliders & Long-press context menu on Mobile/Tablet
  function installTouchAdapters() {
    let activeSliderTouch = false;

    document.addEventListener(
      "touchstart",
      (e) => {
        const slider = e.target.closest?.(".slider");
        if (slider && e.touches.length === 1) {
          activeSliderTouch = true;
          const t = e.touches[0];
          slider.dispatchEvent(
            new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY })
          );
          slider.dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY })
          );
          e.preventDefault();
        }
      },
      { passive: false }
    );

    window.addEventListener(
      "touchmove",
      (e) => {
        if (!activeSliderTouch || e.touches.length === 0) return;
        const t = e.touches[0];
        window.dispatchEvent(
          new MouseEvent("mousemove", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY })
        );
        e.preventDefault();
      },
      { passive: false }
    );

    const endTouch = (e) => {
      if (!activeSliderTouch) return;
      activeSliderTouch = false;
      const t = (e.changedTouches && e.changedTouches[0]) || { clientX: 0, clientY: 0 };
      window.dispatchEvent(
        new MouseEvent("mouseup", { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY })
      );
    };
    window.addEventListener("touchend", endTouch);
    window.addEventListener("touchcancel", endTouch);
  }

  window.addEventListener("DOMContentLoaded", () => {
    // Inject pill in top TitleBar area
    badgeEl = document.createElement("button");
    badgeEl.id = "ame-wireless-pill";
    badgeEl.type = "button";
    badgeEl.innerHTML = `<span id="ame-mode-dot" style="width:8px;height:8px;border-radius:50%;background:#00ffb8;display:inline-block;"></span><span id="ame-mode-text">Connecting...</span>`;
    badgeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      openWirelessModal();
    });
    document.body.appendChild(badgeEl);

    installTouchAdapters();
    applyResponsiveScale();
    window.addEventListener("resize", applyResponsiveScale);
    initTransportMode();
  });
})();
