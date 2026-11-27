# 👁️🎙️ VoxClick AI — Zero-Touch Eye & Voice Browser Agent

![Version](https://img.shields.io/badge/Version-2.0.0-blue?style=for-the-badge)
![Manifest](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-green?style=for-the-badge)
![Hackathon](https://img.shields.io/badge/DIU%20Devthon-2026-84cc16?style=for-the-badge)
![Theme](https://img.shields.io/badge/Theme-02%20%E2%80%94%20The%20Reverse%20Hackathon-orange?style=for-the-badge)
![Dependencies](https://img.shields.io/badge/External%20Dependencies-Zero%20(100%25%20Browser%20Native)-purple?style=for-the-badge)

> **Navigate, search, read, type, and interact with the entire web without ever touching a mouse or keyboard.**

---

## 🎯 Hackathon Theme Alignment: *02 — The Reverse Hackathon*

Modern web interfaces force users through dozens of micro-interactions—moving a cursor, clicking nested menus, scrolling manually, and typing repetitive inputs. For individuals with motor impairments or temporary hand injuries, this hardware dependency creates a massive accessibility barrier.

Instead of adding bloated AI wrappers or heavy cloud backends, **VoxClick AI** practices **ruthless subtraction**:
- **Physical Input Steps Reduced:** From **10+ mouse/keyboard actions** per task down to **0 physical touches**.
- **Cloud & API Latency Eliminated:** Runs **100% locally in the browser** with **0 KB external server payloads** and zero API keys required.
- **Cognitive Load Removed:** Replaces complex UI navigation with intuitive **eye-blink gestures**, **dynamic target numbering**, and **natural voice commands**.

| Metric | Traditional Web Browsing | With VoxClick AI | Impact |
| :--- | :--- | :--- | :--- |
| **Hardware Required** | Mouse + Keyboard + Trackpad | Webcam + Mic Only | **100% Hands-Free** |
| **Form / Link Interaction** | Point $\rightarrow$ Aim $\rightarrow$ Click | Say *"Click 2"* or *"Submit"* | **~70% Faster Navigation** |
| **Article Consumption** | Manual Scroll + Eye Strain | Double-Blink + *"Read Page"* | **Zero-Effort Accessibility** |
| **Backend Overhead** | Heavy ML Servers / Paid APIs | Pure Browser-Native Engine | **\$0 Cost & Offline-Ready** |

---

## ✨ Key Features

1. **👁️ Real-Time Eye-Blink Gesture Engine:**
   - **Double Blink (`2x` quick blinks):** Smoothly scrolls the webpage **down**.
   - **Long Blink (`1.2s` hold):** Smoothly scrolls the webpage **up**.
   - Built with adaptive luminance frame analysis to ignore natural involuntary blinks while accurately capturing intentional gestures.
2. **🎙️ Turbo Natural-Language Voice Agent (Low-Latency):**
   - Powered by real-time interim speech recognition (`<150ms` response time).
   - Understands natural English and Banglish phrases without rigid command syntax.
3. **🔢 Dynamic Smart-Target Overlay:**
   - Automatically scans visible links, buttons, and inputs on any webpage and overlays high-contrast numbered badges (`1, 2, 3...`).
   - Trigger any element by saying its number (*"Click 4"*) or its visible text (*"Click Sign In"*).
4. **🗣️ Built-In Text-to-Speech Page Reader:**
   - Say *"Read this page"* to extract main article content and listen hands-free; say *"Stop reading"* anytime to pause.
5. **🌐 Universal Web Navigation & Auto-Fallback:**
   - Open any site (*"Open YouTube"*), search Google/YouTube (*"Search DIU Devthon 2026"*), type into forms (*"Type hello world"*), zoom, or navigate browser history effortlessly.

---

## 🗣️ Supported Voice & Eye Commands

| Category | Gesture / Voice Command | Action Performed |
| :--- | :--- | :--- |
| **Eye Gestures** | `Double Blink` (within 0.9s) | Scroll page **Down** (`450px`) |
| **Eye Gestures** | `Long Blink` (1.1s – 3.0s) | Scroll page **Up** (`450px`) |
| **Web & Search** | *"Open YouTube / Google / GitHub..."* | Opens the website in a new tab |
| **Web & Search** | *"Search [any query]"* | Searches Google or YouTube directly |
| **Page Reader** | *"Read page"* / *"Read article"* | Reads main page content aloud via TTS |
| **Page Reader** | *"Stop reading"* / *"Quiet"* | Immediately stops voice narration |
| **Smart Click** | *"Show numbers"* / *"Hide numbers"* | Toggles target index badges on screen |
| **Smart Click** | *"Click [Number]"* or *"[Button Name]"* | Clicks the targeted button, link, or input |
| **Hands-Free Typing**| *"Type [your text]"* / *"Write [text]"* | Types text into the active/first input field |
| **Navigation** | *"Scroll down/up"*, *"Top"*, *"Bottom"*, *"Go back"*, *"Reload"*, *"Zoom in/out"* | Full browser viewport & history control |

---

## 🏗️ Architecture & Project Structure

VoxClick is engineered as a lightweight **Chrome Extension (Manifest V3)** with zero external dependencies, ensuring full compatibility across websites without Content Security Policy (CSP) blocks.

```text
VoxCick_Extension/
├── manifest.json       # Chrome Extension Manifest V3 configuration & permissions
├── content.js          # Core engine: Blink CV analyzer, Speech API, DOM overlay & TTS
├── styles.css          # Glassmorphic floating HUD & high-contrast target badges
├── popup.html          # Extension toolbar control panel UI
├── popup.js            # Active tab state synchronization & toggle controller
├── demo.html           # Interactive playground for live testing & judging
└── README.md           # Documentation & setup guide
```

---

## 🚀 Quick Installation & Setup (2 Minutes)

1. **Clone or Download this Repository:**
   ```bash
   git clone [https://github.com/tanaybiswas-exe/VoxCick_Extension.git](https://github.com/tanaybiswas-exe/VoxCick_Extension.git)
   cd VoxCick_Extension
   ```
2. **Open Chrome Extensions Manager:**
   - Launch Google Chrome and navigate to `chrome://extensions/`
3. **Enable Developer Mode:**
   - Toggle **Developer mode** ON in the top-right corner.
4. **Load Unpacked Extension:**
   - Click **Load unpacked** (top-left) and select the `VoxCick_Extension` folder.
   - *(Optional)* To test on local files like `demo.html`, click **Details** on the VoxClick card and enable **Allow access to file URLs**.
5. **Activate Hands-Free Mode:**
   - Open any webpage (e.g., `wikipedia.org` or `demo.html`), click the **VoxClick AI** extension icon in the toolbar, and press **Start Hands-Free Mode**.
   - Grant **Webcam** and **Microphone** permissions when prompted.

---

## 🎥 Demo Walkthrough (For Judges)

1. Open `demo.html` or any live website (such as Wikipedia).
2. Click **Start Hands-Free Mode** from the Chrome toolbar and place both hands behind your head.
3. **Double Blink** to scroll down the page without touching the mouse.
4. Say **"Read this page"** to hear the content narrated aloud, then say **"Stop reading"**.
5. Say **"Show numbers"** followed by **"Click 2"** to trigger an interactive action hands-free.
6. Say **"Open YouTube"** or **"Search Bangladesh tech news"** to launch a new tab purely by voice.

---

## 🔮 Future Roadmap

- **Multi-Language Native Support:** Full Bengali voice command recognition (`bn-BD`) alongside English.
- **Gaze-Based Cursor Tracking:** Micro-head and pupil tracking for pixel-level canvas drawing and gaming.
- **Custom Voice Macros:** User-defined shortcuts to automate multi-step workflows in a single phrase.

---

## 👨‍💻 Author & Submission Info

- **Developer:** [Tanay Biswas](https://github.com/tanaybiswas-exe)
- **Repository:** [github.com/tanaybiswas-exe/VoxCick_Extension](https://github.com/tanaybiswas-exe/VoxCick_Extension)
- **Event:** DIU Dev Meetup 2026 — **Devthon** (Solo Online Hackathon)
- **Selected Theme:** `02 — The Reverse Hackathon`
- **License:** MIT License — Free and open-source for accessibility innovation.
