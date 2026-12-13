# SylvaOS — Plant Systems Monitor

![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?style=flat-square&logo=javascript&logoColor=161A17)
![HTML5 & CSS3](https://img.shields.io/badge/HTML5%20%26%20CSS3-Zero--Build-E34F26?style=flat-square&logo=html5&logoColor=white)
![TypeScript](https://img.shields.io/badge/MakeCode-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Status: Archived](https://img.shields.io/badge/Status-Archived-6C757D?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-1E5631?style=flat-square)

---

## Overview

**SylvaOS** is a zero-backend, browser-based plant irrigation dashboard and optical health monitor designed for indoor botanical hobbies—including terrariums, miniature bonsai, flowers grown for pressing, natural dye herbs, and everyday houseplants.

Maintaining living botanical projects often requires consistent watering schedules and careful moisture bounds; forgetting a cycle or over-watering delicate roots can ruin months of growth. SylvaOS solves this by pairing an affordable **BBC micro:bit V2** hardware rig with a client-side Chrome web dashboard that handles bidirectional USB serial control, real-time 30 FPS pixel-level computer vision, fluid and LED visualization, CSV telemetry logging, and optional **Gemini 2.5 Flash** plant diagnosis—requiring no local backend server or cloud subscription.

---

## Showcase

| Live Dashboard, Leaf Vision & Water Reserve | Telemetry History, Controls & AI Diagnosis |
| :---: | :---: |
| ![SylvaOS Dashboard Overview](assets/website1.png) | ![SylvaOS Telemetry, Controls and AI Diagnosis](assets/website2.png) |
| *Sticky header with theme picker, botanical hobby presets, 30 FPS Leaf Vision & Growth Journal, animated water reserve, and 60-LED ring visualizer.* | *Dual-axis Chart.js moisture & health history, irrigation controls, Web Serial console, environmental sensors, over-watering protection, and Gemini AI diagnosis.* |

---

## Key Features

### Bidirectional Chrome Web Serial (`115200` Baud)
* Connects directly from Chrome to a **BBC micro:bit V2** over `navigator.serial` with full lifecycle management (port open, buffered `TextDecoder` line parsing, command transmission, disconnect event cleanup, and clean reader/writer lock release).
* **Incoming Protocol Support:** Parses full telemetry frames (`DATA:<moisture>,<temp>,<light>,<threshold>,<autoMode>`), simplified moisture frames (`MOISTURE:<val>` or bare `0–1023` integers), hardware events (`EVENT:WATER_START`, `EVENT:WATER_STOP`), saturation rejections (`ACK:LOCKOUT`), and command acknowledgements (`ACK:...`).
* **Outgoing Serial Commands:** Transmits newline-delimited commands (`WATER_NOW`, `THRESH:<150–850>`, `MODE:AUTO`, `MODE:MANUAL`, `GROW:ON`, `GROW:OFF`) and logs traffic in a live 80-entry timestamped console.

### Zero-Dependency 30 FPS Browser Computer Vision (`Leaf Vision`)
* Captures a live webcam stream via `navigator.mediaDevices.getUserMedia` (`1280×720` ideal, rear/environment camera preferred) and processes frames on `requestAnimationFrame` throttled to ~30 FPS (`33 ms`).
* Center-crops each video frame onto an offscreen `320×180` `<canvas>` (`willReadFrequently: true`), samples every 2nd pixel (`14,400` samples/frame), and converts RGB pixels to HSV color space:
  * **Foliage Segmentation:** Classifies pixels in the `45°–170°` hue band (`s > 0.14`, `v > 0.14`) into **Healthy Green** (`h >= 68°`, emerald overlay) and **Stressed/Yellowing** (`45° <= h < 68°`, amber overlay), computing an EMA-smoothed (`0.85 / 0.15`) **Leaf Health %** and **Leaf Coverage %**.
  * **Dynamic Canopy ROI & Moisture Map:** Computes a live bounding box (`CANOPY ROI`) when `> 40` foliage pixels are detected; otherwise renders `No foliage detected`. Within a `22 px` padded region around the ROI, classifies non-foliage dark pixels (`v < 0.42`, `s < 0.5`) using Rec. 709 relative luminance (`0.2126R + 0.7152G + 0.0722B`) to estimate **Topsoil Wetness %** and render a translucent blue moisture heatmap.

### Botanical Hobby Presets & Custom Care Profiles
* Five selectable preset pills update the tailored care-note banner, target threshold indicator, dryness trigger slider (`150–850 ADC`), beaker trigger line, and hardware serial threshold:
  * **Terrarium** (`440 ADC`) — steady damp substrate for closed glass moss and foliage art.
  * **Bonsai** (`480 ADC`) — higher trigger for fast-drying shallow bonsai trays.
  * **Pressed Flowers** (`390 ADC`) — gentler dry-down to keep stems crisp and preserve petal pigment.
  * **Natural Dye Herbs** (`455 ADC`) — consistent hydration for dense, pigment-rich leaves.
  * **Other (Custom)** — preserves manual slider control and updates `CUSTOM · <val> ADC` live.

### High-DPI Fluid Physics, 60-LED Ring & Over-Watering Interlock
* **Animated Water Reserve (`#water-canvas`):** `devicePixelRatio`-scaled `220×280` HTML5 canvas rendering dual phase-shifted sine/cosine waves, rising bubbles, a movable terracotta `TRIG` threshold line, and live pouring physics (undulating tapered stream, surface ripples, splash droplets, and entrained air bubbles). Tracks cumulative volume dispensed (`35 mL` per confirmed watering cycle) against a `680 mL` supply reservoir.
* **60-LED ZIP Halo HD Visualizer (`#led-ring-svg`):** Dynamically generates 60 radial SVG LEDs mapping `0–1023` moisture percentage, switches to `#2563EB` blue in Grow Light mode, pulses `#2FA4CE` hydro-blue while pumping, and computes **Next Watering Est.** from a linear `18 ADC/hr` dry-down forecast.
* **Over-Watering Protection:** Enforces a saturation lockout above `780 ADC` (~76%), displaying `LOCKOUT · SATURATED`, blocking automated/simulated watering triggers, and immediately halting pump visuals upon receiving `ACK:LOCKOUT` from hardware.

### Multimodal AI Plant Diagnosis & Auto-Calibration
* Optional **Gemini 2.5 Flash** integration (`generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`) sends current telemetry and (when camera is active) a `320×180` JPEG frame with `responseMimeType: "application/json"` to return structured `specimen`, `status`, `diagnosis`, `recommended_threshold` (`350–600`), and `grow_light` fields.
* Includes a transparent **local rule-based heuristic fallback** when no API key is entered or if the API request fails—never fabricating unavailable camera or sensor values.
* Automatically updates the dryness threshold slider and sends `THRESH:<val>` to the micro:bit when sensor data or Gemini calibration is available.

### Telemetry History, Growth Journal, Simulator & Theme Picker
* **Moisture & Health History:** Dual-axis **Chart.js** line graph (`0–1023` soil signal on left axis, `0–100%` leaf health on right axis) showing a rolling 24-point window while buffering up to `5,000` ISO-timestamped rows for one-click **`sylvaos-telemetry.csv`** export.
* **Growth Journal:** **Save Snapshot** captures real `320×180` JPEG webcam frames stamped with time, hobby profile, leaf health, and ADC moisture (displaying the 4 most recent entries).
* **Opt-In Local Simulator & `window.PlantBridge`:** Toggle **Simulate: ON** to test sensor drift, auto-watering, fluid animations, and CSV exports without physical hardware attached, or drive the UI programmatically via `window.PlantBridge` (`updateSensors`, `triggerWaterAnimation`, `updateVision`, `setGrowLight`, `log`, `onControlAction`).
* **Background Theme Switcher:** Frosted sticky header with a circular dropdown offering 5 light background presets (`Light Green`, `Lighter Green`, `Light Blue`, `Warm Stone`, `Soft Lavender`) persisted in `localStorage` (`sylvaos-bg-theme`).

---

## Tech Stack & Architecture

### Software Stack
* **Frontend:** Vanilla HTML5, CSS3 (Custom Properties, Grid, Flexbox, Sticky Backdrop Blur), Vanilla JavaScript (strict IIFE, zero build tools)
* **Browser APIs:** Chrome Web Serial API (`navigator.serial`), MediaDevices API (`getUserMedia`), HTML5 2D Canvas (`ImageData`), SVG DOM, Web Storage (`localStorage`), Blob/ObjectURL CSV download
* **External Libraries & APIs:** [Chart.js](https://www.chartjs.org/) (CDN), Google Fonts (`Fraunces`, `Inter`, `JetBrains Mono`), optional Google **Gemini 2.5 Flash** REST API
* **Microcontroller Firmware:** Microsoft MakeCode TypeScript (`firmware/microbit-sylvaos.ts`)

### Hardware Bill of Materials & Wiring
* **BBC micro:bit V2** + **SparkFun gator:bit v2.0** expansion board
* **SparkFun gator:soil** 3.3 V soil moisture sensor (`SIG` → **P0**, `GND` → **GND**, `PWR` → **P1** for switched anti-corrosion power, or **3.3 V** for always-on power)
* **2× 3 V submersible DC pumps** driven through suitable **MOSFET/transistor driver channels** (or a dual motor driver) controlled by **P8** and **P16**, powered by a separate 3 V supply sharing a common ground with the micro:bit (with flyback diodes unless built into the driver; do not power pumps directly from GPIO pins)
* **USB / Laptop Webcam** mounted overhead for Leaf Vision and Growth Journal snapshots

### System Architecture

```text
+-------------------------------------------------------------------------+
|                       Hardware Rig (Physical Layer)                     |
|  [gator:soil -> P0/P1]   [Onboard Temp & Light]   [Drivers -> P8, P16]  |
|                                   |                         ^           |
|                  +----------------------------------+       |           |
|                  |  BBC micro:bit V2 + gator:bit    |-------+           |
|                  |  firmware/microbit-sylvaos.ts    | (2x 3V Pumps)     |
|                  +----------------------------------+                   |
+-----------------------------------|-------------------------------------+
                                    | USB UART (115200 baud)
                                    | TX: DATA:..., EVENT:WATER_*, ACK:*
                                    | RX: WATER_NOW, THRESH:*, MODE:*, GROW:*
                                    v
+-------------------------------------------------------------------------+
|                 Chrome Browser — Local HTTP Origin                      |
|                                                                         |
|  index.html  <--- styles.css (Layout, Responsive Grid, 5 BG Themes)     |
|      |                                                                  |
|      v                                                                  |
|  app.js                                                                 |
|   ├── Web Serial Engine  <--> parseSerial() / sendSerial()              |
|   ├── Opt-In Simulator   ---> Synthetic drift & watering (no hardware)  |
|   ├── Vision Pipeline    <--- Webcam (getUserMedia) -> 320x180 Canvas   |
|   │                           -> RGB-to-HSV CV + Canopy ROI + Journal   |
|   ├── Visualization      ---> High-DPI Water Canvas + 60-LED SVG Ring   |
|   │                           + Chart.js History + CSV Exporter         |
|   ├── AI Diagnostics     <--> Gemini 2.5 Flash REST API / Local Rules   |
|   └── window.PlantBridge ---> Public JS hooks for external integrations |
+-------------------------------------------------------------------------+
```

### Repository Structure

```text
.
├── index.html                    # Dashboard markup, sticky header, viewports, controls
├── styles.css                    # Responsive grid, card styling, animations, theme swatches
├── app.js                        # Web Serial, HSV CV, fluid canvas, Chart.js, Gemini AI, simulator
├── firmware/
│   └── microbit-sylvaos.ts       # MakeCode TypeScript firmware for BBC micro:bit V2
├── LICENSE                       # MIT License
└── README.md                     # Project documentation
```

---

## How to Run Locally

Because **Web Serial** and **webcam pixel reading (`getImageData` / `toDataURL`)** require a secure context (`http://localhost` or `https://`), serve the directory over a local HTTP server rather than opening `index.html` via `file://`.

### 1. Clone and Start a Local Server

```bash
git clone [https://github.com/mlaoruk/](https://github.com/mlaoruk/)<your-repo-name>.git
cd <your-repo-name>

# Using Python 3 (built-in, no dependencies required)
python -m http.server 8000
```

*(Alternatively, with Node.js installed: `npx serve -l 8000 .`)*

Open **[http://localhost:8000](http://localhost:8000)** in **Google Chrome** or **Microsoft Edge** (Web Serial is Chromium-only).

### 2. Flash the micro:bit Firmware *(Optional — Hardware Mode)*

1. Open [Microsoft MakeCode for micro:bit](https://makecode.microbit.org/) and create a new project.
2. Switch to the **JavaScript** editor tab and paste the contents of `firmware/microbit-sylvaos.ts`.
3. Click **Download** to compile the `.hex` file and drag it onto your connected `MICROBIT` USB drive.
4. In the SylvaOS dashboard, click **Connect micro:bit** and select the micro:bit serial port (`115200` baud).

> **No hardware handy?** Click **Simulate: OFF** in the top bar to enable the built-in local sensor and irrigation simulator, and click **Start Camera** to test live 30 FPS Leaf Vision and Growth Journal snapshots with your laptop webcam.

### 3. Optional Gemini 2.5 Flash AI Diagnosis

1. Generate an API key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Paste the key into the **Gemini API Key** password input inside the **AI Plant Diagnosis** card (never commit API keys to source control).
3. Click **Analyze Plant with AI** to run multimodal diagnosis and auto-calibrate your dryness threshold—or leave the field blank to use the built-in local heuristic.

## Testing ##
<img width="97" height="102" alt="Screenshot 2026-12-12 204521" src="https://github.com/user-attachments/assets/0552e459-aa8d-4b25-8bb3-901ab6fe77d5" />
Testing it with cups instead of real plants!

## Final Product **
<img width="2698" height="1504" alt="plants (2)" src="https://github.com/user-attachments/assets/bc911cc4-0391-45f1-9d70-4626285505ab" />
Final product with a real plant, and everything included in it!

---

## License

This project is licensed under the **MIT License** — see [`LICENSE`](LICENSE) for details.
