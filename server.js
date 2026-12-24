"use strict";

/**
 * AME-200 Studio — Zero-Dependency Wi-Fi WebSocket & HTTP Server
 * - Serves the Vue 3 Web App to desktop, iOS, iPadOS, and Android browsers over LAN/Wi-Fi
 * - Bridges WebSocket RPC <-> USB HID (node-hid) for full wireless control
 * - Executes native `nam_to_adt_cli.exe` for .nam -> ADT amp capture imports
 */

const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");
const childProcess = require("child_process");
const { EventEmitter } = require("events");
const Module = require("module");

// Optional local app.asar reader so a clean GitHub clone (without proprietary files)
// can serve Classic UI assets & pkg-prebuilds directly from the user's installed desktop app
class LocalAsarReader {
  constructor(asarFilePath) {
    this.asarPath = asarFilePath;
    this.header = null;
    this.baseOffset = 0;
    this.loadHeader();
  }

  loadHeader() {
    try {
      if (!fs.existsSync(this.asarPath)) return;
      const fd = fs.openSync(this.asarPath, "r");
      try {
        const prefix = Buffer.alloc(16);
        if (fs.readSync(fd, prefix, 0, 16, 0) !== 16) return;
        const headerSize = prefix.readUInt32LE(4);
        const jsonLen = prefix.readUInt32LE(12);
        if (jsonLen <= 0 || jsonLen > 16 * 1024 * 1024) return;
        const jsonBuf = Buffer.alloc(jsonLen);
        if (fs.readSync(fd, jsonBuf, 0, jsonLen, 16) !== jsonLen) return;
        this.header = JSON.parse(jsonBuf.toString("utf8"));
        this.baseOffset = 8 + headerSize;
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      this.header = null;
    }
  }

  isAvailable() {
    return !!this.header;
  }

  findEntry(virtualPath) {
    if (!this.header) return null;
    const parts = virtualPath.replace(/^\/+/, "").split("/").filter(Boolean);
    let node = this.header;
    for (const part of parts) {
      if (!node || !node.files || !node.files[part]) return null;
      node = node.files[part];
    }
    return node;
  }

  readFile(virtualPath) {
    const entry = this.findEntry(virtualPath);
    if (!entry || entry.files || entry.unpacked || entry.offset === undefined) return null;
    const size = Number(entry.size);
    const offset = this.baseOffset + Number(entry.offset);
    if (!Number.isFinite(size) || size < 0) return null;
    const fd = fs.openSync(this.asarPath, "r");
    try {
      const out = Buffer.alloc(size);
      fs.readSync(fd, out, 0, size, offset);
      return out;
    } finally {
      fs.closeSync(fd);
    }
  }

  extractSubtree(virtualDir, targetDir) {
    const rootNode = this.findEntry(virtualDir);
    if (!rootNode || !rootNode.files) return false;
    const walk = (node, curVirt, curDest) => {
      fs.mkdirSync(curDest, { recursive: true });
      for (const [name, child] of Object.entries(node.files || {})) {
        const nextVirt = `${curVirt}/${name}`;
        const nextDest = path.join(curDest, name);
        if (child.files) {
          walk(child, nextVirt, nextDest);
        } else if (!child.unpacked && child.offset !== undefined) {
          const buf = this.readFile(nextVirt);
          if (buf) fs.writeFileSync(nextDest, buf);
        }
      }
    };
    walk(rootNode, virtualDir.replace(/^\/+/, ""), targetDir);
    return true;
  }
}

const LOCAL_ASAR = new LocalAsarReader(path.join(__dirname, "..", "resources", "app.asar"));

// Allow bundled or auto-extracted vendor/pkg-prebuilds to resolve without `npm install`
const vendorDir = path.join(__dirname, "vendor");
if (!fs.existsSync(path.join(vendorDir, "pkg-prebuilds")) && LOCAL_ASAR.isAvailable()) {
  try {
    LOCAL_ASAR.extractSubtree("node_modules/pkg-prebuilds", path.join(vendorDir, "pkg-prebuilds"));
  } catch {}
}
if (fs.existsSync(vendorDir)) {
  process.env.NODE_PATH = process.env.NODE_PATH
    ? `${vendorDir}${path.delimiter}${process.env.NODE_PATH}`
    : vendorDir;
  Module._initPaths();
}

function loadNodeHid() {
  const candidates = [
    "node-hid",
    path.join(__dirname, "..", "resources", "app.asar.unpacked", "node_modules", "node-hid")
  ];
  for (const modPath of candidates) {
    try {
      return require(modPath);
    } catch {}
  }
  throw new Error(
    "Could not load node-hid. Ensure resources/app.asar.unpacked/node_modules/node-hid exists or run `npm install node-hid`."
  );
}

const nodeHid = loadNodeHid();

const PORT = Number(process.env.PORT || 3200);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const INSTALL_ROOT = path.resolve(__dirname, "..");

const FIRMWARE_PATH = [
  path.join(PUBLIC_DIR, "resources", "AME-200.mr"),
  path.join(INSTALL_ROOT, "resources", "app.asar.unpacked", "resources", "AME-200.mr")
].find((p) => fs.existsSync(p));

const VERSION_TXT_PATH = [
  path.join(PUBLIC_DIR, "resources", "version.txt"),
  path.join(INSTALL_ROOT, "resources", "app.asar.unpacked", "resources", "version.txt")
].find((p) => fs.existsSync(p));

const CLI_NAME = process.platform === "win32" ? "nam_to_adt_cli.exe" : "nam_to_adt_cli";
const NAM_CLI_PATH = [
  path.join(INSTALL_ROOT, CLI_NAME),
  path.join(__dirname, CLI_NAME)
].find((p) => fs.existsSync(p));

const APP_DATA_DIR =
  process.platform === "win32" && process.env.APPDATA
    ? process.env.APPDATA
    : path.join(os.homedir(), ".ame200-studio");

const LOCAL_PRESET_DIR = path.join(APP_DATA_DIR, "local_preset");
fs.mkdirSync(LOCAL_PRESET_DIR, { recursive: true });

// ============================================================================
// 1. Network Helpers
// ============================================================================
function getLanUrls(port) {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const fam = typeof net.family === "string" ? net.family : String(net.family);
      if (fam === "IPv4" && !net.internal && !net.address.startsWith("169.254.")) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  if (urls.length === 0) urls.push(`http://localhost:${port}`);
  return urls;
}

// ============================================================================
// 2. Minimal RFC 6455 WebSocket Server (Supports 7/16/64-bit frames & fragments)
// ============================================================================
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

class WsConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.closed = false;

    socket.setNoDelay(true);
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("close", () => this.onClose());
    socket.on("error", () => this.onClose());
  }

  onClose() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close");
  }

  sendText(str) {
    if (this.closed) return;
    const payload = Buffer.from(str, "utf8");
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x81; // FIN + text
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this.onClose();
    }
  }

  sendPong(payload) {
    if (this.closed) return;
    const len = Math.min(payload.length, 125);
    const header = Buffer.from([0x8a, len]);
    try {
      this.socket.write(Buffer.concat([header, payload.subarray(0, len)]));
    } catch {}
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(64 * 1024 * 1024)) {
          this.socket.destroy();
          return;
        }
        len = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + len) return;

      let payload = Buffer.from(this.buffer.subarray(offset + maskLen, offset + maskLen + len));
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i & 3];
        }
      }
      this.buffer = this.buffer.subarray(offset + maskLen + len);

      if (opcode === 0x08) {
        // Close
        try {
          this.socket.end(Buffer.from([0x88, 0x00]));
        } catch {}
        this.onClose();
        return;
      } else if (opcode === 0x09) {
        this.sendPong(payload);
      } else if (opcode === 0x0a) {
        // Pong
      } else if (opcode === 0x01 || opcode === 0x02 || opcode === 0x00) {
        this.fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragments);
          this.fragments = [];
          this.emit("message", full.toString("utf8"));
        }
      }
    }
  }
}

// ============================================================================
// 3. AME-200 Binary Protocol & USB HID Controller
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
  for (let index = 0; index < data.length; index++) {
    crc = (CRC_TABLE[((crc >> 8) ^ data[index]) & 255] ^ (crc << 8)) & 65535;
  }
  crc = crc ^ 65535;
  return [(crc >> 8) & 255, crc & 255];
}

function packingCommand(cmd, data = [], id = -1) {
  if (typeof cmd === "number") cmd = [cmd];
  let buffer = [...cmd, ...data];
  if (id !== -1) buffer = [id, ...buffer];
  buffer = [buffer.length & 255, (buffer.length >> 8) & 255, ...buffer];
  return [170, 85, ...buffer, ...getCRC(new Uint8Array(buffer))];
}

function packingCommandForPC(cmd, data = []) {
  return packingCommand(cmd, data, 11);
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const scaleFloatToNumber = (value, min, max) => Math.round(value * (max - min) + min);

function hexArrayToString(array) {
  let name = "";
  for (let i = 0; i < array.length; i++) {
    if (array[i] === 0) break;
    name += String.fromCharCode(array[i]);
  }
  return name;
}

const DEFINE = {
  MAX_BPM: 260,
  MIN_BPM: 40,
  DEFAULT_VALUE_MIN: 0,
  DEFAULT_VALUE_MAX: 100,
  DRUM_STYLE_MIN: 0,
  DRUM_STYLE_MAX: 50,
  LOOP_STATUS: ["NONE", "REC", "PLAY", "DUB", "STOP", "CLEAR"]
};

const RENDER_EVENT_MAP = {
  1: { event: "preset-save", process: (d) => ({ index: d.readUInt8(0), name: hexArrayToString([...d.subarray(1, 29)]) }) },
  2: { event: "current-preset-index-change", process: (d) => d.readUInt8(0) },
  3: { event: "device-setting-save", process: () => true },
  4: { event: "current-preset-effect-add", process: (d) => [...d] },
  5: { event: "current-preset-effect-status-change", process: (d) => ({ index: d.readUInt8(0), status: d.readUInt8(1) }) },
  6: { event: "current-preset-effect-remove", process: (d) => d.readUInt8(0) },
  7: { event: "current-preset-effect-position-change", process: (d) => ({ from: d.readUInt8(0), to: d.readUInt8(1) }) },
  8: {
    event: "current-preset-effect-param-change",
    process: (d) => ({ index: d.readUInt8(0), param_index: d.readUInt8(1), param_value: d.readFloatLE(4) })
  },
  9: {
    event: "current-preset-effect-replace",
    process: (d) => ({ index: d.readUInt8(0), effect_type: d.readUInt16LE(2), effect_struct: [...d.subarray(4)] })
  },
  10: {
    event: "current-preset-effect-amp-mode-change",
    process: (d) => ({ index: d.readUInt8(0), effect_struct: [...d.subarray(4)] })
  },
  11: {
    event: "current-preset-effect-cab-mode-change",
    process: (d) => ({ index: d.readUInt8(0), param_index: d.readUInt8(1), param_value: d.readFloatLE(4) })
  },
  12: {
    event: "current-preset-effect-mic-mode-change",
    process: (d) => ({ index: d.readUInt8(0), param_index: d.readUInt8(1), param_value: d.readFloatLE(4) })
  },
  13: {
    event: "device-setting-global-bpm-value-change",
    process: (d) => scaleFloatToNumber(d.readFloatLE(0), DEFINE.MIN_BPM, DEFINE.MAX_BPM)
  },
  14: {
    event: "device-drummer-bpm-change",
    process: (d) => scaleFloatToNumber(d.readFloatLE(0), DEFINE.MIN_BPM, DEFINE.MAX_BPM)
  },
  15: { event: "device-drummer-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  17: { event: "device-drummer-status-change", process: (d) => d.readFloatLE(0) },
  19: { event: "device-drummer-style-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 50) },
  20: {
    event: "device-looper-status-change",
    process: (d) => ({ rawStatus: d.readUInt8(0), status: DEFINE.LOOP_STATUS[d.readUInt8(0)] })
  },
  21: { event: "device-looper-playback-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  22: { event: "device-looper-record-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  24: { event: "device-setting-usb-record-left-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  25: { event: "device-setting-usb-record-right-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  28: { event: "device-setting-usb-playback-left-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  29: { event: "device-setting-usb-playback-right-volume-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), 0, 100) },
  32: { event: "device-volume-change", process: (d) => d.readUInt16LE(0) },
  37: { event: "device-bpm-change", process: (d) => scaleFloatToNumber(d.readFloatLE(0), DEFINE.MIN_BPM, DEFINE.MAX_BPM) },
  38: { event: "device-setting-global-bpm-status-change", process: (d) => d.readUInt8(0) },
  39: { event: "device-setting-global-cab-change", process: (d) => d.readUInt8(0) },
  53: { event: "device-setting-language-change", process: (d) => d.readUInt8(0) },
  67: { event: "device-status-change", process: (d) => d.readUInt8(0) },
  69: {
    event: "current-preset-effect-exp-param-change",
    process: (d) => ({ index: d.readUInt8(0), param_index: d.readUInt8(1), param_value: d.readFloatLE(4) })
  }
};

class PacketParser {
  constructor() {
    this.cacheBuffer = Buffer.alloc(0);
  }
  reset() {
    this.cacheBuffer = Buffer.alloc(0);
  }
  pushAndParseAll(data) {
    if (!Buffer.isBuffer(data) || data.length === 0) return [];
    const validLen = data[0];
    if (validLen === 0 || validLen + 1 > data.length) return [];
    this.cacheBuffer = Buffer.concat([this.cacheBuffer, data.subarray(1, validLen + 1)]);

    const packets = [];
    const MARKER = Buffer.from([0xaa, 0x55]);
    while (this.cacheBuffer.length >= 8) {
      const head = this.cacheBuffer.indexOf(MARKER);
      if (head === -1) {
        this.cacheBuffer =
          this.cacheBuffer[this.cacheBuffer.length - 1] === 0xaa
            ? this.cacheBuffer.subarray(this.cacheBuffer.length - 1)
            : Buffer.alloc(0);
        break;
      }
      if (head > 0) this.cacheBuffer = this.cacheBuffer.subarray(head);
      if (this.cacheBuffer.length < 4) break;

      const pktLen = this.cacheBuffer.readUInt16LE(2);
      const totalLen = 4 + pktLen + 2;
      if (this.cacheBuffer.length < totalLen) break;

      const crcCalc = getCRC(this.cacheBuffer.subarray(2, 4 + pktLen));
      const crcHi = this.cacheBuffer[4 + pktLen];
      const crcLo = this.cacheBuffer[4 + pktLen + 1];

      if (crcCalc[0] === crcHi && crcCalc[1] === crcLo) {
        const identify = this.cacheBuffer[4];
        const fn = this.cacheBuffer[5];
        const dataLen = pktLen - 2;
        const payload = dataLen > 0 ? Buffer.from(this.cacheBuffer.subarray(6, 6 + dataLen)) : Buffer.alloc(0);
        packets.push({ identify, function: fn, data: payload });
        this.cacheBuffer = this.cacheBuffer.subarray(totalLen);
      } else {
        this.cacheBuffer = this.cacheBuffer.subarray(2);
      }
    }
    return packets;
  }
}

class FirmwareFile {
  constructor(filePath) {
    const data = fs.readFileSync(filePath);
    this.file_tag = this.parseHead(data);
    this.file_blocks = this.parseBlock(data);
  }
  getAllDataSize() {
    return this.file_blocks.reduce((acc, cur) => acc + cur.DATA_SIZE, 0);
  }
  getEraseCmd() {
    if (this.file_tag.VERSION === 0) {
      return packingCommand(this.file_tag.SEND_CMD, [...this.file_tag.UPDATE_ADDR]);
    }
    const eraseData = [];
    for (const blk of this.file_blocks) {
      eraseData.push(blk.TAG.ROM_ID, ...blk.TAG.START_PAGE, ...blk.TAG.BLOCK_SIZE);
    }
    return packingCommand(this.file_tag.SEND_CMD, eraseData);
  }
  *makeBlockIterator() {
    for (let i = 0; i < this.file_blocks.length; i++) {
      const blk = this.file_blocks[i];
      yield { block: blk, data: this.makeBlockDataIterator(i, blk.isNewPort ? 1024 : 512) };
    }
  }
  *makeBlockDataIterator(blockIdx, chunkSize) {
    const buf = this.file_blocks[blockIdx].DATA;
    for (let i = 0; i < buf.length; i += chunkSize) {
      yield buf.subarray(i, i + chunkSize);
    }
  }
  parseHead(data) {
    const h = data.subarray(0, 128);
    return {
      TAG: h.subarray(0, 9).toString(),
      PRODUCT_TAG: h.subarray(9, 41).toString().replace(/\0/g, ""),
      SEND_CMD: h.readUInt8(41),
      REC_CMD: h.readUInt8(42),
      TIMEOUT: h.readUInt32LE(43),
      UPDATE_BLOCK: h.readUInt8(47),
      UPDATE_ADDR: h.subarray(48, 52),
      VERSION: h.readUInt8(52)
    };
  }
  parseBlock(data) {
    const blocks = [];
    let offset = 128;
    for (let i = 0; i < this.file_tag.UPDATE_BLOCK; i++) {
      const b = data.subarray(offset, offset + 512);
      offset += 512;
      const size = b.readUInt32LE(17);
      const sendCmd = b.readUInt8(21);
      const tag = {
        BAR_TAG: b.subarray(0, 9).toString(),
        START_ADDR: b.subarray(9, 13),
        STOP_ADDR: b.subarray(13, 17),
        BLOCK_SIZE: b.subarray(17, 21),
        SEND_CMD: sendCmd,
        REC_CMD: b.readUInt8(22),
        TIME_OUT: b.readUInt32LE(23),
        START_PAGE: b.subarray(27, 31),
        ROM_ID: b.readUInt8(31)
      };
      const blockBuf = data.subarray(offset, offset + size);
      offset += size;
      blocks.push({ TAG: tag, DATA: blockBuf, DATA_SIZE: size, isNewPort: !!(sendCmd >> 7) });
    }
    return blocks;
  }
}

// Execute nam_to_adt_cli.exe and return raw .gnr Buffer
function runNamConverterCli(namBytes, onProgress) {
  return new Promise((resolve, reject) => {
    if (!NAM_CLI_PATH || !fs.existsSync(NAM_CLI_PATH)) {
      reject(new Error("nam_to_adt_cli binary not found"));
      return;
    }
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const tempInput = path.join(os.tmpdir(), `ame200_${stamp}.nam`);
    const tempOutput = path.join(os.tmpdir(), `ame200_${stamp}.gnr`);

    const cleanup = () => {
      try { if (fs.existsSync(tempInput)) fs.unlinkSync(tempInput); } catch {}
      try { if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput); } catch {}
    };

    try {
      fs.writeFileSync(tempInput, Buffer.from(namBytes));
      if (process.platform !== "win32") {
        try { fs.chmodSync(NAM_CLI_PATH, 0o755); } catch {}
      }

      const proc = childProcess.spawn(NAM_CLI_PATH, ["--input", tempInput, "--output", tempOutput]);
      let stdout = "";

      proc.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
        const lines = stdout.split("\n");
        stdout = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const json = JSON.parse(trimmed);
            if (json.progress_percent !== undefined && onProgress) {
              onProgress(json.progress_percent);
            }
            if (json.status === "failure") {
              reject(new Error(String(json.code)));
            }
          } catch {}
        }
      });

      proc.on("error", (err) => {
        cleanup();
        reject(err);
      });

      proc.on("close", (code) => {
        if (stdout.trim()) {
          try {
            const json = JSON.parse(stdout.trim());
            if (json.status === "failure") {
              cleanup();
              reject(new Error(String(json.code)));
              return;
            }
          } catch {}
        }
        if (code === 0 && fs.existsSync(tempOutput)) {
          const gnrBuf = fs.readFileSync(tempOutput);
          cleanup();
          resolve(gnrBuf);
        } else {
          cleanup();
          reject(new Error(String(code ?? 99)));
        }
      });
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

function parseGnrBuffer(buffer) {
  try {
    let pos = 8;
    const fileSize = buffer.readInt32LE(pos);
    pos += 4;
    if (fileSize <= 0 || fileSize > buffer.length) return null;
    while (pos < fileSize) {
      const chunkID = buffer.subarray(pos, pos + 4).toString("ascii").toUpperCase();
      pos += 4;
      const chunkSize = buffer.readInt32LE(pos);
      pos += 4;
      if (chunkSize < 0 || pos + chunkSize > buffer.length) return null;
      if (chunkID === "DATA") {
        return Array.from(buffer.subarray(pos, pos + chunkSize));
      }
      pos += chunkSize;
    }
    return null;
  } catch {
    return null;
  }
}

const HOST_TUNER_SCRIPT = path.join(__dirname, "host-tuner-capture.ps1");

class HostTunerManager {
  constructor(broadcastFn) {
    this.broadcast = broadcastFn;
    this.proc = null;
    this.activeDeviceIndex = -1;
    this.activeDeviceName = "";
    this.stdoutBuf = "";
  }

  isSupported() {
    return process.platform === "win32" && fs.existsSync(HOST_TUNER_SCRIPT);
  }

  getStatus() {
    return {
      supported: this.isSupported(),
      running: !!this.proc,
      deviceIndex: this.activeDeviceIndex,
      deviceName: this.activeDeviceName
    };
  }

  listInputs() {
    return new Promise((resolve) => {
      if (!this.isSupported()) {
        resolve([]);
        return;
      }
      childProcess.execFile(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", HOST_TUNER_SCRIPT, "-Mode", "list"],
        { timeout: 7000, windowsHide: true },
        (err, stdout) => {
          if (err || !stdout) {
            resolve([]);
            return;
          }
          try {
            const parsed = JSON.parse(stdout.trim());
            resolve(Array.isArray(parsed) ? parsed : []);
          } catch {
            resolve([]);
          }
        }
      );
    });
  }

  startCapture(deviceIndex = -1) {
    return new Promise((resolve) => {
      if (!this.isSupported()) {
        resolve({ ok: false, error: "Host audio capture requires Windows PowerShell." });
        return;
      }
      const reqIdx = Number.isFinite(Number(deviceIndex)) ? Math.trunc(Number(deviceIndex)) : -1;
      if (this.proc && reqIdx >= 0 && this.activeDeviceIndex === reqIdx) {
        resolve({
          ok: true,
          deviceIndex: this.activeDeviceIndex,
          deviceName: this.activeDeviceName
        });
        return;
      }

      this.stopCapture(true);

      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(startTimer);
        resolve(payload);
      };

      const proc = childProcess.spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          HOST_TUNER_SCRIPT,
          "-Mode",
          "capture",
          "-DeviceIndex",
          String(reqIdx)
        ],
        { windowsHide: true }
      );

      this.proc = proc;
      this.stdoutBuf = "";

      const startTimer = setTimeout(() => {
        finish({
          ok: !!this.proc,
          deviceIndex: this.activeDeviceIndex,
          deviceName: this.activeDeviceName || "Host Audio Input"
        });
      }, 4500);

      proc.stdout.on("data", (chunk) => {
        this.stdoutBuf += chunk.toString("utf8");
        const lines = this.stdoutBuf.split(/\r?\n/);
        this.stdoutBuf = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed[0] !== "{") continue;
          try {
            const msg = JSON.parse(trimmed);
            if (msg.type === "started") {
              this.activeDeviceIndex = msg.deviceIndex;
              this.activeDeviceName = msg.deviceName || "Host Input";
              this.broadcast("tuner-host-status", this.getStatus());
              finish({
                ok: true,
                deviceIndex: this.activeDeviceIndex,
                deviceName: this.activeDeviceName
              });
            } else if (msg.type === "pitch") {
              this.broadcast("tuner-host-pitch", {
                freq: msg.freq,
                rms: msg.rms,
                confidence: msg.confidence,
                deviceIndex: msg.deviceIndex,
                deviceName: msg.deviceName
              });
            } else if (msg.type === "error") {
              const errText = msg.message || "Audio input error";
              this.stopCapture(true);
              this.broadcast("tuner-host-status", { ...this.getStatus(), error: errText });
              finish({ ok: false, error: errText });
            }
          } catch {}
        }
      });

      proc.on("error", (err) => {
        if (this.proc === proc) {
          this.proc = null;
          this.activeDeviceIndex = -1;
          this.activeDeviceName = "";
        }
        finish({ ok: false, error: err.message });
      });

      proc.on("close", () => {
        if (this.proc === proc) {
          this.proc = null;
          this.activeDeviceIndex = -1;
          this.activeDeviceName = "";
          this.broadcast("tuner-host-status", this.getStatus());
        }
        finish({ ok: false, error: "Host audio capture closed." });
      });
    });
  }

  stopCapture(silent = false) {
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      this.activeDeviceIndex = -1;
      this.activeDeviceName = "";
      try {
        p.kill();
      } catch {}
      if (!silent) {
        this.broadcast("tuner-host-status", this.getStatus());
      }
    }
    return { ok: true };
  }
}

class Ame200UsbBridge {
  constructor(broadcastFn) {
    this.broadcast = broadcastFn;
    this.vendorId = 1155;
    this.productId = 2;
    this.bootVid = 1155;
    this.bootPid = 22275;
    this.MAX_PRESET_COUNT = 200;
    this.PRESET_DATA_SIZE = 852;
    this.PRESET_VERSION = 1;

    this.hid = null;
    this.openedPath = null;
    this.parser = new PacketParser();
    this.waiters = new Map();
  }

  findDevice(vid, pid) {
    return nodeHid.devices().find((d) => d.vendorId === vid && d.productId === pid) || null;
  }

  writeRaw(data, customHid = null) {
    const dev = customHid || this.hid;
    if (!dev) throw new Error("HID device not open");
    if (data.length > 63) {
      const total = Math.ceil(data.length / 63);
      let written = 0;
      for (let i = 0; i < total; i++) {
        const frame = data.slice(i * 63, (i + 1) * 63);
        written += dev.write([0, frame.length, ...frame]);
      }
      return written;
    }
    return dev.write([0, data.length, ...data]);
  }

  waitEvent(fnId, timeout = 6000) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const cb = (data) => {
        if (timer) clearTimeout(timer);
        resolve(data);
      };
      if (timeout > 0) {
        timer = setTimeout(() => {
          const q = this.waiters.get(fnId);
          if (q) {
            const idx = q.indexOf(cb);
            if (idx >= 0) q.splice(idx, 1);
          }
          reject(new Error(`Timeout waiting for device event 0x${fnId.toString(16)}`));
        }, timeout);
      }
      if (!this.waiters.has(fnId)) this.waiters.set(fnId, []);
      this.waiters.get(fnId).push(cb);
    });
  }

  openDevice(devicePath) {
    // If already open to the same device, share across wireless clients cleanly!
    if (this.hid && (!devicePath || this.openedPath === devicePath)) {
      return true;
    }
    this.resetDeviceStatus();
    try {
      const targetPath = devicePath || this.findDevice(this.vendorId, this.productId)?.path;
      if (!targetPath) return false;

      const dev = new nodeHid.HID(targetPath);
      this.hid = dev;
      this.openedPath = targetPath;
      this.parser.reset();

      dev.on("data", (buf) => {
        const packets = this.parser.pushAndParseAll(buf);
        for (const pkt of packets) {
          const q = this.waiters.get(pkt.function);
          if (q && q.length > 0) {
            const waiter = q.shift();
            waiter(pkt.data);
          } else {
            const mapped = RENDER_EVENT_MAP[pkt.function];
            if (mapped) {
              this.broadcast(mapped.event, mapped.process(pkt.data));
            }
          }
        }
      });

      dev.on("error", (err) => {
        console.warn("[AME-200 USB] Device error/disconnect:", err?.message || err);
        this.resetDeviceStatus();
        this.broadcast("usb-error", String(err?.message || err));
      });

      broadcastServerInfo();
      return true;
    } catch (err) {
      console.error("[AME-200 USB] Failed to open HID:", err.message);
      this.resetDeviceStatus();
      return false;
    }
  }

  resetDeviceStatus() {
    if (this.hid) {
      try {
        this.hid.removeAllListeners();
        this.hid.close();
      } catch {}
      this.hid = null;
      this.openedPath = null;
    }
    this.parser.reset();
    this.waiters.clear();
    broadcastServerInfo();
  }

  migrateOldPreset(data) {
    const buf = Buffer.from(data);
    const effectNum = buf.readUInt8(32);
    for (let i = 0; i < 12 && i < effectNum; i++) {
      const effectOffset = 36 + i * 68;
      const effectIndex = buf.readUInt16LE(effectOffset);
      if (effectIndex !== 1500 && effectIndex !== 1501) continue;
      const paramOffset = effectOffset + 8;
      const oldFloat = buf.readFloatLE(paramOffset);
      const oldIndex = Math.round(oldFloat * 98);
      buf.writeFloatLE(oldIndex / 108, paramOffset);
    }
    return [...buf];
  }

  processPresetData(data, version) {
    return version === 0 ? this.migrateOldPreset(data) : data;
  }

  parsePresetBuffer(buffer) {
    if (buffer.length === this.PRESET_DATA_SIZE) {
      return { data: [...buffer], version: 0 };
    } else if (buffer.length === this.PRESET_DATA_SIZE + 4) {
      return {
        data: [...buffer.subarray(0, this.PRESET_DATA_SIZE)],
        version: buffer.readUInt32LE(this.PRESET_DATA_SIZE)
      };
    }
    return null;
  }

  async getPresetByIndex(index) {
    try {
      const p = this.waitEvent(45);
      this.writeRaw(packingCommandForPC(129, [index & 0xff]));
      const data = await p;
      return [...data.subarray(4)];
    } catch {
      return [];
    }
  }

  async importPreset(index, data) {
    try {
      const p = this.waitEvent(65, 8000);
      this.writeRaw(packingCommandForPC(59, [index & 0xff, 0, 0, 0, ...data]));
      await p;
      return true;
    } catch {
      return false;
    }
  }

  async getIrNameByIndex(index) {
    try {
      const p = this.waitEvent(137, 4000);
      this.writeRaw(packingCommandForPC(137, [index & 0xff]));
      const res = await p;
      return {
        status: true,
        ir: { status: res[1], name: hexArrayToString([...res.subarray(2, 28)]) }
      };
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
        this.writeRaw(packingCommandForPC(58, [index, i + start]));
        const res = await p;
        await delay(180);
        if (i === 0) name = hexArrayToString([...res.subarray(1)]);
        else raw.push(...res);
      }
      const buf = Buffer.from(raw);
      const floats = [];
      for (let i = 0; i + 4 <= buf.length; i += 4) floats.push(buf.readFloatLE(i));
      return { status: name === "Empty" ? 0 : 1, name, data: floats, rawBytes: [...buf] };
    } catch {
      return { status: 0, name: "Empty", data: [], rawBytes: [] };
    }
  }

  async importIrToDevice(position, name, data) {
    try {
      const floatBuf = Buffer.alloc(data.length * 4);
      for (let i = 0; i < data.length; i++) floatBuf.writeFloatLE(data[i], i * 4);
      const nameBuf = Buffer.alloc(28);
      nameBuf.write(name, 0, 28, "ascii");
      const cmds = [packingCommandForPC(56, [0, position, ...nameBuf])];
      const frames = Math.ceil(floatBuf.length / 512);
      for (let i = 0; i < frames; i++) {
        cmds.push(packingCommandForPC(56, [i + 1, position, ...floatBuf.subarray(i * 512, (i + 1) * 512)]));
      }
      cmds.push(packingCommandForPC(56, [cmds.length, position]));
      for (const cmd of cmds) {
        const p = this.waitEvent(56, 8000);
        this.writeRaw(cmd);
        await p;
        await delay(180);
      }
      return true;
    } catch {
      return false;
    }
  }

  async importAdtToDevice(position, name, data) {
    try {
      const adtBuf = Buffer.from(data);
      const nameBuf = Buffer.alloc(28);
      nameBuf.write(name, 0, 28, "ascii");
      const cmds = [packingCommandForPC(56, [18, 20 + position, ...nameBuf])];
      const frames = Math.ceil(adtBuf.length / 512);
      for (let i = 0; i < frames; i++) {
        cmds.push(packingCommandForPC(56, [18 + i + 1, 20 + position, ...adtBuf.subarray(i * 512, (i + 1) * 512)]));
      }
      cmds.push(packingCommandForPC(56, [18 + cmds.length, 20 + position]));
      for (let i = 0; i < cmds.length; i++) {
        const isLast = i === cmds.length - 1;
        const p = this.waitEvent(56, isLast ? 15000 : 6000);
        this.writeRaw(cmds[i]);
        await p;
        await delay(180);
      }
      return true;
    } catch {
      return false;
    }
  }

  async handleInvoke(channel, args) {
    switch (channel) {
      case "find-device":
        return this.findDevice(this.vendorId, this.productId)?.path || null;
      case "find-boot-device":
        return this.findDevice(this.bootVid, this.bootPid)?.path || null;
      case "get-device-list":
        return nodeHid.devices();
      case "open-device":
        return this.openDevice(args[0]);
      case "close-device":
        this.resetDeviceStatus();
        this.broadcast("usb-error", "close-device");
        return true;
      case "render-is-ready":
        try {
          this.writeRaw(packingCommandForPC(68, [0]));
          await delay(200);
          return true;
        } catch {
          return false;
        }
      case "get-device-version-info":
        try {
          const p = this.waitEvent(135, 4000);
          this.writeRaw(packingCommandForPC(135, []));
          return hexArrayToString([...(await p)]);
        } catch {
          return "0.0.0";
        }
      case "get-app-version":
        return "1.2.6";
      case "get-fimware-version":
        try {
          if (VERSION_TXT_PATH) {
            return JSON.parse(fs.readFileSync(VERSION_TXT_PATH, "utf8")).version || "0.0.0";
          }
          return "V1.2.6";
        } catch {
          return "V1.2.6";
        }
      case "get-cpu-occupancy-rate":
        try {
          const p = this.waitEvent(51, 3000);
          this.writeRaw(packingCommandForPC(51, [0]));
          return (await p)[0] || 0;
        } catch {
          return 0;
        }
      case "get-device-preset-list": {
        const list = [];
        for (let i = 0; i < this.MAX_PRESET_COUNT; i++) {
          const p = this.waitEvent(47, 4000);
          this.writeRaw(packingCommandForPC(131, [i]));
          const d = await p;
          list.push(d.subarray(1).filter((b) => b !== 0).toString());
        }
        return list;
      }
      case "get-device-setting":
        try {
          const p = this.waitEvent(130, 4000);
          this.writeRaw(packingCommandForPC(130, []));
          return [...(await p)];
        } catch {
          return [];
        }
      case "get-current-preset": {
        const p = this.waitEvent(128, 5000);
        this.writeRaw(packingCommandForPC(128, []));
        return [...(await p)];
      }
      case "get-preset-by-index":
        return await this.getPresetByIndex(args[0]);
      case "set-current-preset-index":
        try {
          this.writeRaw(packingCommandForPC(2, [args[0]]));
          return true;
        } catch {
          return false;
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
      case "set-effect-param":
        try {
          const b = Buffer.alloc(8);
          b.writeUInt8(args[0], 0);
          b.writeUInt8(args[1], 1);
          b.writeFloatLE(args[2], 4);
          this.writeRaw(packingCommandForPC(8, [...b]));
          return true;
        } catch {
          return false;
        }
      case "set-effect-status":
        try {
          this.writeRaw(packingCommandForPC(5, [args[0], args[1]]));
          return true;
        } catch {
          return false;
        }
      case "set-effect-position":
        try {
          this.writeRaw(packingCommandForPC(7, [args[0], args[1]]));
          return true;
        } catch {
          return false;
        }
      case "add-new-effect":
        try {
          this.writeRaw(packingCommandForPC(4, args[0]));
          return true;
        } catch {
          return false;
        }
      case "delete-effect":
        try {
          this.writeRaw(packingCommandForPC(6, [args[0]]));
          return true;
        } catch {
          return false;
        }
      case "change-effect":
        try {
          const idxBuf = Buffer.alloc(2);
          idxBuf.writeUInt16LE(args[1], 0);
          this.writeRaw(packingCommandForPC(9, [args[0], 0, ...idxBuf, ...args[2]]));
          return true;
        } catch {
          return false;
        }
      case "change-amp-mode":
        try {
          this.writeRaw(packingCommandForPC(10, [args[0], 0, 0, 0, ...args[1]]));
          return true;
        } catch {
          return false;
        }
      case "change-cab-mode":
        try {
          const b = Buffer.alloc(8);
          b.writeUInt8(args[0], 0);
          b.writeUInt8(args[1], 1);
          b.writeFloatLE(args[2], 4);
          this.writeRaw(packingCommandForPC(11, [...b]));
          return true;
        } catch {
          return false;
        }
      case "change-mic":
        try {
          const b = Buffer.alloc(8);
          b.writeUInt8(args[0], 0);
          b.writeUInt8(args[1], 1);
          b.writeFloatLE(args[2], 4);
          this.writeRaw(packingCommandForPC(12, [...b]));
          return true;
        } catch {
          return false;
        }
      case "save-preset":
        try {
          const nb = Buffer.alloc(28);
          nb.write(args[1], 0, 28, "ascii");
          this.writeRaw(packingCommandForPC(1, [args[0], ...nb]));
          return true;
        } catch {
          return false;
        }
      case "set-preset-name":
        try {
          const nb = Buffer.alloc(28);
          nb.write(args[1], 0, 28, "ascii");
          this.writeRaw(packingCommandForPC(47, [args[0], ...nb]));
          return true;
        } catch {
          return false;
        }
      case "import-preset":
        return await this.importPreset(args[0], args[1]);
      case "paste-preset-by-index":
        try {
          const fromData = await this.getPresetByIndex(args[0]);
          return await this.importPreset(args[1], fromData);
        } catch {
          return false;
        }
      case "import-ir-to-device":
        return await this.importIrToDevice(args[0], args[1], args[2]);
      case "remove-ir":
        try {
          this.writeRaw(packingCommandForPC(55, [args[0]]));
          return true;
        } catch {
          return false;
        }
      case "import-adt-to-device":
        return await this.importAdtToDevice(args[0], args[1], args[2]);
      case "remove-adt":
        try {
          this.writeRaw(packingCommandForPC(55, [20 + args[0]]));
          return true;
        } catch {
          return false;
        }
      case "convert-nam-to-adt": {
        const [namBuffer, position, name] = args;
        try {
          const gnrBuf = await runNamConverterCli(namBuffer, (pct) => {
            this.broadcast("nam-convert-progress", { phase: "converting", progress: pct * 0.5 });
          });
          const data = parseGnrBuffer(gnrBuf);
          if (!data) return { success: false, errorCode: 50 };

          const adtBuf = Buffer.from(data);
          const nameBuf = Buffer.alloc(28);
          nameBuf.write(name, 0, 28, "ascii");
          const cmds = [packingCommandForPC(56, [18, 20 + position, ...nameBuf])];
          const frames = Math.ceil(adtBuf.length / 512);
          for (let i = 0; i < frames; i++) {
            cmds.push(packingCommandForPC(56, [18 + i + 1, 20 + position, ...adtBuf.subarray(i * 512, (i + 1) * 512)]));
          }
          cmds.push(packingCommandForPC(56, [18 + cmds.length, 20 + position]));
          for (let i = 0; i < cmds.length; i++) {
            const p = this.waitEvent(56, i === cmds.length - 1 ? 15000 : 6000);
            this.writeRaw(cmds[i]);
            await p;
            this.broadcast("nam-convert-progress", {
              phase: "importing",
              progress: 50 + ((i + 1) / cmds.length) * 50
            });
            await delay(180);
          }
          return { success: true };
        } catch (err) {
          console.error("[NAM->ADT] Error:", err.message);
          return { success: false, errorCode: parseInt(err.message, 10) || 99 };
        }
      }
      case "set-device-setting-usb-record-left-volume":
      case "set-device-setting-usb-record-right-volume":
      case "set-device-setting-usb-playback-left-volume":
      case "set-device-setting-usb-playback-right-volume": {
        const cmdMap = {
          "set-device-setting-usb-record-left-volume": 24,
          "set-device-setting-usb-record-right-volume": 25,
          "set-device-setting-usb-playback-left-volume": 28,
          "set-device-setting-usb-playback-right-volume": 29
        };
        try {
          const b = Buffer.alloc(4);
          b.writeFloatLE(args[0] / 100, 0);
          this.writeRaw(packingCommandForPC(cmdMap[channel], [...b]));
          return true;
        } catch {
          return false;
        }
      }
      case "set-device-setting-language":
        try {
          this.writeRaw(packingCommandForPC(53, [args[0]]));
          return true;
        } catch {
          return false;
        }
      case "set-device-setting-global-cab":
        try {
          this.writeRaw(packingCommandForPC(39, [args[0] ? 1 : 0]));
          return true;
        } catch {
          return false;
        }
      case "set-device-setting-global-bpm-status":
        try {
          this.writeRaw(packingCommandForPC(38, [args[0] ? 1 : 0]));
          return true;
        } catch {
          return false;
        }
      case "lock-device":
        try {
          this.writeRaw(packingCommandForPC(67, [0]));
          return true;
        } catch {
          return false;
        }
      case "unlock-device":
        try {
          this.writeRaw(packingCommandForPC(67, [1]));
          return true;
        } catch {
          return false;
        }
      case "reset-device":
        try {
          this.writeRaw(packingCommandForPC(42, [0]));
          return true;
        } catch {
          return false;
        }
      case "toggle-device-status":
        try {
          this.writeRaw(packingCommandForPC(136, [1]));
          return true;
        } catch {
          return false;
        }

      // Local Presets (%APPDATA%/local_preset — shared with Desktop AME-200 Studio!)
      case "get-local-preset-list": {
        const files = fs
          .readdirSync(LOCAL_PRESET_DIR)
          .filter((f) => path.extname(f).toLowerCase() === ".ame200" && fs.statSync(path.join(LOCAL_PRESET_DIR, f)).isFile());
        files.sort(
          (a, b) =>
            fs.statSync(path.join(LOCAL_PRESET_DIR, a)).mtimeMs -
            fs.statSync(path.join(LOCAL_PRESET_DIR, b)).mtimeMs
        );
        return files.map((f) => ({
          name: path.basename(f, path.extname(f)).slice(0, 28),
          path: path.join(LOCAL_PRESET_DIR, f)
        }));
      }
      case "save-preset-to-local": {
        try {
          const data = await this.getPresetByIndex(args[0]);
          if (!data || data.length < this.PRESET_DATA_SIZE) return { status: false, path: "", name: "" };
          const rawName = hexArrayToString(data.slice(0, 28)).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim() || "untitled";
          let presetFile = `${rawName}.ame200`;
          let fullPath = path.join(LOCAL_PRESET_DIR, presetFile);
          let count = 1;
          while (fs.existsSync(fullPath)) {
            presetFile = `${rawName}_${count++}.ame200`;
            fullPath = path.join(LOCAL_PRESET_DIR, presetFile);
          }
          const saveBuf = Buffer.alloc(this.PRESET_DATA_SIZE + 4);
          saveBuf.set(Buffer.from(data.slice(0, this.PRESET_DATA_SIZE)), 0);
          saveBuf.writeUInt32LE(this.PRESET_VERSION, this.PRESET_DATA_SIZE);
          fs.writeFileSync(fullPath, saveBuf);
          return { status: true, path: fullPath, name: path.basename(presetFile, ".ame200") };
        } catch {
          return { status: false, path: "", name: "" };
        }
      }
      case "upload-local-preset-browser": {
        try {
          const [rawName, byteArr] = args;
          const safe = String(rawName || "untitled").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim() || "untitled";
          let presetFile = `${safe}.ame200`;
          let fullPath = path.join(LOCAL_PRESET_DIR, presetFile);
          let count = 1;
          while (fs.existsSync(fullPath)) {
            presetFile = `${safe}_${count++}.ame200`;
            fullPath = path.join(LOCAL_PRESET_DIR, presetFile);
          }
          fs.writeFileSync(fullPath, Buffer.from(byteArr));
          return { status: true, path: fullPath, name: path.basename(presetFile, ".ame200") };
        } catch {
          return { status: false };
        }
      }
      case "import-local-preset": {
        try {
          const [filePath, presetIndex] = args;
          const resolved = path.resolve(filePath);
          if (!resolved.startsWith(path.resolve(LOCAL_PRESET_DIR)) || !fs.existsSync(resolved)) {
            return { status: false, fileName: "" };
          }
          let fileName = path.basename(resolved, path.extname(resolved)).slice(0, 15).replace(/[^\x20-\x7E]/g, " ").trim();
          if (!fileName) fileName = "untitled";
          const parsed = this.parsePresetBuffer(fs.readFileSync(resolved));
          if (!parsed) return { status: false, fileName: "" };
          const processed = this.processPresetData(parsed.data, parsed.version);
          const outBuf = Buffer.from(processed);
          outBuf.fill(0, 0, 28);
          outBuf.write(fileName, 0, 28, "ascii");
          const ok = await this.importPreset(presetIndex, [...outBuf]);
          return ok ? { status: true, fileName } : { status: false, fileName: "" };
        } catch {
          return { status: false, fileName: "" };
        }
      }
      case "delete-file": {
        try {
          const resolved = path.resolve(args[0]);
          if (!resolved.startsWith(path.resolve(LOCAL_PRESET_DIR))) return false;
          if (path.extname(resolved).toLowerCase() !== ".ame200" || !fs.existsSync(resolved)) return false;
          fs.unlinkSync(resolved);
          return true;
        } catch {
          return false;
        }
      }
      case "read-file-buffer": {
        try {
          const resolved = path.resolve(args[0]);
          if (!resolved.startsWith(path.resolve(LOCAL_PRESET_DIR)) || !fs.existsSync(resolved)) {
            return { status: false, data: [] };
          }
          return { status: true, data: [...fs.readFileSync(resolved)] };
        } catch {
          return { status: false, data: [] };
        }
      }

      // Browser Backup & Restore over Wi-Fi
      case "export-backup-browser": {
        try {
          await this.handleInvoke("lock-device", []);
          const BG = { version: 1, presetList: [], irList: [], adtList: [], config: [] };
          for (let i = 0; i < 200; i++) {
            const preset = await this.getPresetByIndex(i);
            await delay(80);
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
          BG.config.push(...(await this.handleInvoke("get-device-setting", [])));
          await this.handleInvoke("unlock-device", []);
          return { ok: true, json: JSON.stringify(BG) };
        } catch {
          return { ok: false };
        }
      }
      case "import-backup-browser": {
        try {
          const data = JSON.parse(args[0]);
          const isOld = data.version === undefined;
          await this.handleInvoke("lock-device", []);
          for (let i = 0; i < data.presetList.length; i++) {
            await this.importPreset(i, this.processPresetData(data.presetList[i], isOld ? 0 : 1));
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
          this.writeRaw(packingCommandForPC(60, [...data.config]));
          await p;
          this.writeRaw(packingCommandForPC(61, []));
          return true;
        } catch {
          return false;
        }
      }
      case "tuner-list-host-inputs":
        return await hostTuner.listInputs();
      case "tuner-start-host-input":
        return await hostTuner.startCapture(args[0]);
      case "tuner-stop-host-input":
        return hostTuner.stopCapture();
      case "tuner-get-host-status":
        return hostTuner.getStatus();
      default:
        return null;
    }
  }

  handleSend(channel, args) {
    switch (channel) {
      case "set-device-setting-global-bpm": {
        try {
          const b = Buffer.alloc(4);
          b.writeFloatLE(args[0], 0);
          this.writeRaw(packingCommandForPC(13, [...b]));
        } catch {}
        break;
      }
      case "set-preset-bpm": {
        try {
          const b = Buffer.alloc(4);
          b.writeFloatLE(args[0], 0);
          this.writeRaw(packingCommandForPC(37, [...b]));
        } catch {}
        break;
      }
      case "update-firmware":
        this.updateFirmware();
        break;
    }
  }

  async updateFirmware() {
    try {
      if (!FIRMWARE_PATH || !fs.existsSync(FIRMWARE_PATH)) throw new Error("Firmware file not found");
      const bootDevInfo = this.findDevice(this.bootVid, this.bootPid);
      if (!bootDevInfo || !bootDevInfo.path) throw new Error("Boot device not found");

      const hid = await nodeHid.HIDAsync.open(bootDevInfo.path);
      const asyncWrite = async (data) => {
        if (data.length > 63) {
          const total = Math.ceil(data.length / 63);
          for (let i = 0; i < total; i++) {
            const frame = data.slice(i * 63, (i + 1) * 63);
            await hid.write([0, frame.length, ...frame]);
          }
        } else {
          await hid.write([0, data.length, ...data]);
        }
      };

      await asyncWrite(packingCommand(0, [0]));
      await hid.read();

      const fw = new FirmwareFile(FIRMWARE_PATH);
      await asyncWrite(fw.getEraseCmd());
      const eraseRes = await hid.read();
      if (eraseRes && (eraseRes[5] !== 3 || eraseRes[6] !== 1)) throw new Error("Erase failed");

      const totalSize = fw.getAllDataSize();
      let currentSize = 0;
      let lastSend = 0;

      for (const blk of fw.makeBlockIterator()) {
        let page = 0;
        for (const data of blk.data) {
          const sp = Buffer.alloc(4);
          sp.writeUInt32LE(blk.block.TAG.START_PAGE.readUInt32LE(0) + page, 0);
          const sendCmd = packingCommand(blk.block.TAG.SEND_CMD, [...sp.subarray(0, 2).reverse(), ...data]);
          await asyncWrite(sendCmd);
          const wRes = await hid.read();
          if (wRes && (wRes[5] !== blk.block.TAG.REC_CMD || wRes[6] !== 1)) throw new Error("Write failed");
          currentSize += data.length;
          const now = Date.now();
          if (now - lastSend >= 450) {
            lastSend = now;
            this.broadcast("update-progress", ((currentSize / totalSize) * 100).toFixed(2));
          }
          page++;
        }
      }

      await asyncWrite(packingCommand(255, [0]));
      await hid.close();
      this.broadcast("update-complete");
    } catch (err) {
      this.broadcast("update-error", err.message || String(err));
    }
  }
}

// ============================================================================
// 4. HTTP + WebSocket Server Wiring
// ============================================================================
const wsClients = new Set();

function broadcastEvent(channel, data) {
  const payload = JSON.stringify({ type: "event", channel, data });
  for (const client of wsClients) {
    client.sendText(payload);
  }
}

const hostTuner = new HostTunerManager(broadcastEvent);
const usbBridge = new Ame200UsbBridge(broadcastEvent);

function getServerInfo() {
  return {
    port: PORT,
    lanUrls: getLanUrls(PORT),
    hidOpen: !!usbBridge.hid,
    usbDetected: !!usbBridge.findDevice(usbBridge.vendorId, usbBridge.productId),
    namCliAvailable: !!NAM_CLI_PATH,
    hostTunerSupported: hostTuner.isSupported()
  };
}

function broadcastServerInfo() {
  const payload = JSON.stringify({ type: "server-info", data: getServerInfo() });
  for (const client of wsClients) {
    client.sendText(payload);
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mr": "application/octet-stream"
};

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  // Health & status API
  if (req.method === "GET" && pathname === "/api/status") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, ...getServerInfo() }));
    return;
  }

  // Optional REST endpoint so Direct WebHID mode can still convert .nam -> .gnr
  if (req.method === "POST" && pathname === "/api/convert-nam") {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total <= 25 * 1024 * 1024) chunks.push(c);
    });
    req.on("end", async () => {
      try {
        const gnrBuf = await runNamConverterCli(Buffer.concat(chunks));
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        res.end(gnrBuf);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Static files from public/
  const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const safePath = path.resolve(PUBLIC_DIR, relPath);
  if (!safePath.startsWith(path.resolve(PUBLIC_DIR))) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
    // Fallback 1: Read Classic UI assets directly from user's local ../resources/app.asar
    if (relPath.startsWith("assets/") && LOCAL_ASAR.isAvailable()) {
      const asarBuf = LOCAL_ASAR.readFile(`out/renderer/${relPath.replace(/\\/g, "/")}`);
      if (asarBuf) {
        const ext = path.extname(relPath).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
          "Cache-Control": "public, max-age=3600"
        });
        res.end(asarBuf);
        return;
      }
    }
    // Fallback 2: Serve firmware version metadata from local unpacked installation
    if (relPath === "resources/version.txt") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      if (VERSION_TXT_PATH && fs.existsSync(VERSION_TXT_PATH)) {
        fs.createReadStream(VERSION_TXT_PATH).pipe(res);
      } else {
        res.end(JSON.stringify({ version: "V1.2.6" }));
      }
      return;
    }
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  const ext = path.extname(safePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" || ext === ".js" || ext === ".css" ? "no-cache" : "public, max-age=3600"
  });
  fs.createReadStream(safePath).pipe(res);
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "\r\n"
    ].join("\r\n")
  );

  const client = new WsConnection(socket);
  wsClients.add(client);
  client.sendText(JSON.stringify({ type: "server-info", data: getServerInfo() }));

  client.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const { id, method, channel, args = [] } = msg;
    if (method === "send") {
      usbBridge.handleSend(channel, args);
      if (id !== undefined) client.sendText(JSON.stringify({ type: "res", id, result: true }));
      return;
    }
    try {
      const result = await usbBridge.handleInvoke(channel, args);
      client.sendText(JSON.stringify({ type: "res", id, result }));
    } catch (err) {
      client.sendText(JSON.stringify({ type: "res", id, error: err.message || String(err) }));
    }
  });

  client.on("close", () => {
    wsClients.delete(client);
    if (wsClients.size === 0) {
      hostTuner.stopCapture(true);
    }
  });
});

server.listen(PORT, HOST, () => {
  const urls = getLanUrls(PORT);
  console.log("==============================================================");
  console.log("  AME-200 Studio — Web & Wireless Bridge Server Running!");
  console.log("==============================================================");
  console.log(`  Local PC Browser : http://localhost:${PORT}`);
  for (const u of urls) {
    console.log(`  Wireless (Wi-Fi) : ${u}   <-- Open on Phone / Tablet!`);
  }
  console.log(`  AME-200 USB Detected : ${getServerInfo().usbDetected ? "YES" : "NO"}`);
  console.log(`  NAM Converter CLI    : ${NAM_CLI_PATH ? "READY" : "NOT FOUND"}`);
  console.log("==============================================================");
});

process.on("SIGINT", () => {
  hostTuner.stopCapture(true);
  usbBridge.resetDeviceStatus();
  process.exit(0);
});
process.on("SIGTERM", () => {
  hostTuner.stopCapture(true);
  usbBridge.resetDeviceStatus();
  process.exit(0);
});
