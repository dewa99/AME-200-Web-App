# AME-200 Studio — Web & Wireless Edition

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-00ffb8.svg)](./LICENSE)
![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-339933.svg)
![Platform](https://img.shields.io/badge/Control-Wi--Fi%20WebSocket%20%7C%20Direct%20WebHID-38bdf8.svg)

> **A responsive, mobile-first Web & Wireless Controller, Stage Footswitch Rig, Hands-Free Song Auto-Switcher, Chromatic/Strobe Tuner, and Sample-Accurate Studio Metronome for the AME-200 Guitar Multi-Effects Processor.**

![Modern Studio Tone Editor](docs/screenshots/01-modern-studio-editor.png)

---

## Overview

The official **AME-200 Studio** desktop application is a fixed `1280×720` Electron app tied to a wired USB computer. **AME-200 Studio — Web & Wireless Edition** transforms it into a zero-dependency web application that runs in any desktop browser **and wirelessly over Wi-Fi on iPad, iPhone, and Android tablets/phones**—without modifying a single file of the original desktop installation.

In addition to 100% parity with hardware preset editing, `.wav` IR cabinet loading, `.nam` (Neural Amp Modeler) capture conversion, and `.amebk` full-device backups, the Web Edition introduces live-performance tools that do not exist in the stock desktop software:

- **3 Selectable UI Styles + 5 Studio Color Themes** (*Modern Studio*, *Stage Live Footswitch*, and *Classic Desktop* upgraded with vector SVG icons)
- **Song Timeline & Hands-Free Auto-Switch (`Auto-Cue`)** — Program automatic preset or stompbox switches at exact song timestamps (e.g., `1:51 → SOLO`) synced to a stopwatch or a local MP3/WAV backing track
- **Chromatic & Strobe Guitar/Bass Tuner** — Dual radial needle + phase-locked strobe display capable of streaming zero-noise guitar pitch wirelessly from your PC/AME-200 USB Audio input to an iPad or phone over plain HTTP Wi-Fi
- **Precision Web Audio Studio Metronome** — Sub-millisecond lookahead clock with bidirectional hardware BPM sync

---

## 3 User-Selectable UI Styles

Click the **`UI`** button (`Switch UI`) in the top bar at any time—or use `?ui=modern`, `?ui=stage`, or `?ui=classic`—to switch instantly between **three purpose-built interface layouts**:

![Choose UI Style and Theme Modal](docs/screenshots/06-ui-theme-switcher.png)

### Style 1: Modern Studio UI (`?ui=modern`)
A responsive, touch-first editor featuring a 200-preset & local `.ame200` library panel, color-coded vector signal chain (`12` simultaneous DSP blocks + live DSP CPU load bar), searchable Amp/Cab/NAM/IR browser, and precision +/- touch sliders. Automatically adapts from widescreen split-view down to one-handed mobile portrait mode.

| Desktop & Tablet Split View (`1280×820`) | Mobile Portrait Responsive View (`390×844`) |
| :---: | :---: |
| ![Modern Studio Desktop View](docs/screenshots/01-modern-studio-editor.png) | ![Mobile Responsive Portrait View](docs/screenshots/07-mobile-responsive.png) |

### Style 2: Stage Live Footswitch UI (`?ui=stage`)
Built for an iPad or phone on a music stand during gigs and rehearsals—featuring oversized `A / B / C / D` patch footswitch pads, instant bank switching (`Bank 01`–`50`), 1-tap `AUTO-CUE` and `TUNER` launch pads, and live color-coded stompbox bypass switches.

![Stage Live Footswitch UI](docs/screenshots/02-stage-live-footswitch.png)

### Style 3: Classic Desktop UI (`?ui=classic`)
Preserves the familiar `1280×720` original AME-200 desktop layout while upgrading all blurry raster/PNG icons to crisp scalable **vector SVGs**, and adding top-bar quick pills for **Metronome**, **Tuner**, **Auto-Cue**, **Switch UI**, and **Wi-Fi Bridge / WebHID** status.

![Classic Desktop UI Upgraded with Vector Icons](docs/screenshots/08-ui-classic-desktop.png)

---

## 5 Built-In Studio Color Themes

Personalize **Modern Studio** and **Stage Live** modes with five instant color themes persisted automatically per device—including four low-glare dark stage themes and a high-contrast **Daylight Studio** light mode for bright outdoor stages:

| **1. Cyber Mint (`#00ffb8` — Default Dark Studio)** | **2. Tube Amber (`#f59e0b` — Vintage Tube Glow)** |
| :---: | :---: |
| ![Cyber Mint Theme](docs/screenshots/01-modern-studio-editor.png) | ![Tube Amber Theme](docs/screenshots/09-theme-tube-amber.png) |
| **3. Midnight Violet (`#a855f7` — Deep Synthwave)** | **4. Crimson Gain (`#f43f5e` — High-Gain Red)** |
| ![Midnight Violet Theme](docs/screenshots/10-theme-midnight-violet.png) | ![Crimson Gain Theme](docs/screenshots/11-theme-crimson-gain.png) |

### 5. Daylight Studio (`#2563eb` — High-Contrast Light Theme)
![Daylight Studio Light Theme](docs/screenshots/12-theme-daylight-studio.png)

---

## Performance & Studio Suite Previews

### Song Timeline & Hands-Free Auto-Switch (`Auto-Cue`)
Automate your pedalboard along a song's timeline so you never have to tap-dance mid-solo. Enter timestamps like `1:51 → SOLO (01A Modern Lead 808)` to switch presets or toggle individual effect blocks ON/OFF automatically, load an optional MP3/WAV backing track to lock switches directly to audio playback, and click **`▶ Test (-3s)`** on any cue to rehearse transitions immediately.

![Song Timeline and Hands-Free Auto-Switch](docs/screenshots/03-auto-cue-song-timeline.png)

---

### Chromatic & Strobe Guitar / Bass Tuner
Features a 27-segment `±50 cents` radial LED needle gauge, a phase-locked strobe ribbon (freezes stationary within `±0.8 cents`), `10` guitar and bass tunings, `A4` calibration (`430–450 Hz`, synced with the AME-200 hardware setting), warm guitar reference pitch synthesis, and wireless **Host PC / USB Audio** pitch streaming.

![Chromatic and Strobe Guitar Tuner](docs/screenshots/04-chromatic-strobe-tuner.png)

---

### Precision Studio Metronome, DSP Block Picker & System Controls

| **DSP Block Browser (`12 Categories + Live CPU %`)** | **Global Hardware, USB Audio & `.amebk` Backup** |
| :---: | :---: |
| ![Add Effect Block Modal](docs/screenshots/13-add-effect-modal.png) | ![System and USB Audio Settings](docs/screenshots/14-system-settings.png) |

#### Sample-Accurate Web Audio Studio Metronome (`Alt+M`)
Built on a Web Audio API lookahead scheduler with `4` synthesized click sounds (*Studio Click*, *Woodblock*, *Digital Beep*, *Hi-Hat*), `6` time signatures (`4/4` to `7/8`), subdivisions (`1x`–`4x`), Tap Tempo, and live bidirectional BPM sync with the AME-200 pedal.

![Studio Metronome](docs/screenshots/05-studio-metronome.png)

---

## Quick Start

### Prerequisites
- **Windows PC** (or macOS/Linux host) with **[Node.js](https://nodejs.org/)** installed (`v18+` recommended).
- Placed inside the `AME-200 Studio\web-app\` folder of an installed **AME-200 Studio (`v1.2.6`)** directory.
- **Zero `npm install` required on Windows:** The server automatically reuses the native N-API `node-hid` binary and `nam_to_adt_cli.exe` converter already bundled with AME-200 Studio.

### Option A: One-Click Launcher (Windows)
1. Open the `web-app` folder and double-click **`start-wireless-server.bat`**.
2. A console window will print both your **Local PC URL** and **Wireless Wi-Fi URL**:
   ```text
   ==============================================================
     AME-200 Studio — Web & Wireless Bridge Server Running!
   ==============================================================
     Local PC Browser : http://localhost:3200
     Wireless (Wi-Fi) : http://192.168.1.14:3200   <-- Open on Phone / Tablet!
     AME-200 USB Detected : YES
     NAM Converter CLI    : READY
   ==============================================================
   ```
3. Open `http://localhost:3200` on your PC, or open the `http://<YOUR-LAN-IP>:3200` address in Safari/Chrome on any phone or tablet connected to the same Wi-Fi network.

### Option B: Command Line
```powershell
cd "C:\Users\DewZ\AppData\Local\Programs\AME-200 Studio\web-app"
node server.js
```
You can customize the port or bind address with environment variables:
```powershell
$env:PORT = 3200
$env:HOST = "0.0.0.0"
node server.js
```

> **Important USB Exclusivity Note:** Only one host process can claim the AME-200 USB HID interface at a time. Close or disconnect the desktop `AME-200 Studio.exe` application before clicking **Connect Pedal** in the Web App.

---

## How It Works (Architecture & Protocol)

### System Architecture

```mermaid
flowchart LR
  subgraph Browser["Any Browser (PC, iPad, iPhone, Android)"]
    UI["3 Selectable UIs + 5 Themes<br/>Modern Studio / Stage Live / Classic"]
    Tools["Live Performance Suite<br/>Auto-Cue Timeline • Strobe Tuner • Metronome"]
    Bridge["Dual-Mode Transport Polyfill<br/>(web-bridge.js)"]
    UI --> Bridge
    Tools --> Bridge
  end

  subgraph Server["Node.js Wireless Host (server.js)"]
    WS["HTTP + RFC 6455 WebSocket (/ws)"]
    HID["USB HID Controller (node-hid)"]
    NAM["NAM -> ADT Converter<br/>(nam_to_adt_cli.exe)"]
    Audio["Windows waveIn Pitch Helper<br/>(host-tuner-capture.ps1)"]
    Presets["Shared %APPDATA%/local_preset<br/>(.ame200 Files)"]
    WS --> HID
    WS --> NAM
    WS --> Audio
    WS --> Presets
  end

  subgraph Hardware["AME-200 Multi-Effects Pedal"]
    USB_HID["USB HID Control Interface<br/>(VID 0x0483, PID 0x0002, MI_05)"]
    USB_AUD["Class-Compliant USB Audio<br/>(24-bit Guitar In / Stereo Out)"]
  end

  Bridge <-->|"Mode 1: Wi-Fi WebSocket (All Devices)"| WS
  Bridge <-->|"Mode 2: Direct WebHID (Desktop Chrome/Edge)"| USB_HID
  HID <-->|"64-Byte CRC-16 Packets"| USB_HID
  Audio <--|"44.1 kHz PCM Pitch Stream"| USB_AUD
```

### 1. Dual-Mode `ipcRenderer` Polyfill (`public/web-bridge.js`)
Instead of rewriting firmware or modifying the original Vue bundle, `web-bridge.js` implements a drop-in browser replacement for Electron's preload `window.electron.ipcRenderer` supporting two live-switchable transports:

1. **Wi-Fi Bridge Mode (Default — Works on All Browsers, iOS/iPadOS, & Android):**
   - Forwards RPC invocations (`invoke` / `send`) and hardware spontaneous events over a zero-dependency RFC 6455 WebSocket (`/ws`) to `server.js`.
   - Multiple devices (e.g., your PC monitor and an iPad on a music stand) can stay connected simultaneously.
   - Shares the exact `%APPDATA%\local_preset` `.ame200` folder with the desktop app and runs `nam_to_adt_cli.exe` on the host PC to convert Neural Amp Modeler (`.nam`) captures into hardware `.adt` slots (`ADT01`–`ADT10`).
2. **Direct WebHID Mode (`navigator.hid` — Desktop Chrome / Edge):**
   - Speaks the AME-200 binary protocol **100% client-side in JavaScript** directly to the USB pedal using the browser's WebHID API, storing local `.ame200` presets in `IndexedDB`.

### 2. AME-200 Binary USB HID Protocol
The AME-200 enumerates as an STMicroelectronics USB Composite Device (`VID 0x0483`, `PID 0x0002`; bootloader `PID 0x5703`):
- **USB Audio Class (`MI_00`..`MI_03`):** Streams processed/dry digital guitar audio and stereo backing playback.
- **USB HID (`MI_05`):** Carries 64-byte HID reports (`[0x00, validByteCount, ...frameSlice]`).
- **Packet Frame Format:**
  ```text
  [0xAA, 0x55] + [Length_LE (2B)] + [TargetID (0x0B)] + [CommandID (1B)] + [Payload (N bytes)] + [CRC16_CCITT (2B)]
  ```
  - Presets are `852`-byte binary structs (`28`-byte ASCII title, `float32` BPM normalized across `40–260 BPM`, active block count, and `12 × 68`-byte effect slots with `15 × float32` normalized `[0.0..1.0]` parameters each).
  - User Cabinet IRs (`20` slots) upload `2048` mono `float32` samples (`44.1 kHz`) in 512-byte chunks via command `0x38`.
  - User Neural Amp Captures (`10` ADT slots, indices `20–29`) convert `.nam` weights via `nam_to_adt_cli.exe` into RIFF `.gnr` `DATA` payloads and flash to hardware slots `20 + slot`.

### 3. Wireless Mobile Guitar Tuner Architecture
Modern mobile browsers (iOS Safari and Android Chrome) block `navigator.mediaDevices.getUserMedia` on non-HTTPS LAN addresses (`http://192.168.x.x:3200`), and an electric guitarist's instrument is plugged into the AME-200/PC rather than the phone's microphone.
- To make wireless tuning effortless, `server.js` spawns `host-tuner-capture.ps1` **only while Host Audio Tuner is active** (`0%` background CPU when idle).
- The helper opens the selected Windows `winmm.dll` (`waveIn`) recording input at `44.1 kHz` mono PCM (auto-selecting `AME-200` USB Audio when plugged in), runs a coarse-to-fine **McLeod Pitch Method (NSDF)** detector with 3-point parabolic interpolation (`< 0.2 cent` accuracy from `29 Hz` 5-string bass `B0` up to `1300 Hz`), and streams lightweight `{ freq, rms, confidence }` frames over WebSocket at ~21 fps to your phone or iPad.
- On `localhost` (or HTTPS), users can also switch to **Browser / USB** mode to run the same McLeod NSDF pitch detector directly in the browser via the Web Audio API.

### 4. Hardware Notes: On-Board Bluetooth & Direct iPad USB-C
- **AME-200 Bluetooth:** Firmware analysis of `AME-200.mr` (NXP i.MX RT1052/1062 ARM Cortex-M7) confirms the pedal's internal Bluetooth module is wired strictly for wireless **Bluetooth Audio** backing-track playback and minimalistic UART status (`LPUART4`), not BLE MIDI or GATT parameter control—so full wireless rig control requires the USB HID host bridge.
- **Direct USB-C to iPad:** Because the AME-200 is class-compliant for audio, plugging USB-C directly into an iPad works natively for **USB Audio recording/playback** (GarageBand, Logic Pro, YouTube). However, Apple's WebKit engine blocks `WebHID` across all iPadOS browsers, so wireless preset/DSP control on iPad requires connecting over Wi-Fi to `server.js` (running on your PC/Mac or a pocket pedalboard **Raspberry Pi Zero 2 W** hotspot).

---

## Keyboard Shortcuts & URL Modes

| Shortcut / URL Parameter | Action |
| :--- | :--- |
| `Alt + M` | Start / Stop the **Studio Metronome** from any screen |
| `Alt + T` | Open / Toggle the **Chromatic & Strobe Guitar Tuner** |
| `Alt + S` | Open / Play-Pause **Song Timeline Auto-Cue** |
| `?ui=modern` | Boot directly into **Modern Studio UI** (Responsive Mobile & Desktop) |
| `?ui=stage` | Boot directly into **Stage Live Footswitch UI** |
| `?ui=classic` | Boot into **Classic Desktop UI** (upgraded with crisp SVG vector icons) |

---

## Project Structure

```text
web-app/
├── server.js                   # Zero-dependency HTTP + WebSocket (/ws) + USB HID + NAM & Host Tuner bridge
├── host-tuner-capture.ps1      # On-demand Windows winmm.dll C# McLeod NSDF pitch detector for wireless tuning
├── start-wireless-server.bat   # 1-click Windows server launcher
├── package.json                # Package metadata & npm start script
├── vendor/                     # Bundled pkg-prebuilds resolution shim for zero-install node-hid loading
├── docs/
│   └── screenshots/            # 14 UI style, color theme, and feature preview screenshots
└── public/
    ├── index.html              # Dynamic UI bootloader (?ui=modern | stage | classic)
    ├── web-bridge.js           # Dual-mode ipcRenderer polyfill (Wi-Fi WebSocket + Direct Browser WebHID)
    ├── ame200-catalog.js       # Authoritative DSP catalog (71 FX, 99 Amps, 56 Cabs, 11 Mics, EN/ZH i18n)
    ├── modern-icons.js         # Vector SVG icon library & dynamic SVG module badge generator
    ├── modern-ui.js            # Modern Studio UI, Stage Live Footswitch UI, Demo Mode & 5-Theme engine
    ├── modern-ui.css           # Responsive mobile-first CSS & 5 studio color themes
    ├── tuner.js                # Chromatic & Strobe Guitar/Bass Tuner + Reference Tone Synth
    ├── song-timeline.js        # Song Timeline & Hands-Free Auto-Switch ("Auto-Cue") + MP3/WAV player
    ├── metronome.js            # Web Audio lookahead Studio Metronome with bidirectional pedal BPM sync
    ├── classic-modernizer.js   # Vector SVG icon upgrader & UI Switcher button for Classic Vue mode
    └── web-overrides.css       # Top-bar pill positioning & touch overrides for Classic UI
```
*(Note: `.gitignore` intentionally excludes `public/assets/`, `public/resources/`, and `vendor/` so zero proprietary manufacturer binaries or desktop bundles are redistributed in Git. When placed inside an installed `AME-200 Studio` folder, `server.js` reads local desktop assets in-place from `../resources/app.asar`.)*

---

## License & Interoperability Disclaimer

### License (`GPL-3.0`)
This project's source code is licensed under the **GNU General Public License v3.0** (see [`LICENSE`](./LICENSE)).

### Unofficial Interoperability & Trademark Notice
- **Independent Community Project:** This software is an unofficial, independent open-source project created solely for hardware interoperability so owners of the AME-200 processor can control and automate their device across web and mobile platforms.
- **No Affiliation:** This project is **not** affiliated with, endorsed by, authorized by, or sponsored by the manufacturer of the AME-200. All product and model names (*AME-200*, amplifier/cabinet/effect inspirations, etc.) are used strictly in a nominative, descriptive manner to identify hardware compatibility.
- **No Proprietary Firmware Redistributed:** This repository does **not** distribute proprietary firmware images (`AME-200.mr`), vendor executables (`nam_to_adt_cli.exe`), or compiled vendor desktop bundles.
- **Use at Your Own Risk:** Provided *"AS IS"* without warranty of any kind under Sections 15 & 16 of the GNU GPL v3.0. Always back up your presets (`.amebk`) before performing bulk imports, factory resets, or firmware operations.
