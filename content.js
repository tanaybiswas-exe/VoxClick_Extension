(() => {
  if (window.__voxClickInitialized) return;
  window.__voxClickInitialized = true;

  let isRunning = false;
  let mediaStream = null;
  let recognition = null;
  let visionInterval = null;
  let badgeElements = [];
  let targetMap = new Map();
  let numbersVisible = false;
  let lastCommandTime = 0;

  // Eye-Blink State
  let baselineLuma = null;
  let eyeClosedStart = 0;
  let isEyeClosed = false;
  let lastBlinkTime = 0;
  let blinkCount = 0;

  // Air-Hand Gesture State
  let handControlEnabled = true;
  let cursorX = window.innerWidth / 2;
  let cursorY = window.innerHeight / 2;
  let baselineHandArea = null;
  let fistHoldStart = 0;
  let hoverTarget = null;
  let hoverStart = 0;
  let lastHandClickTime = 0;

  // 1. Check Global State on Every Page Load
  chrome.storage.local.get(["voxEnabled"], (res) => {
    if (res.voxEnabled) startVoxClick();
  });

  // 2. Sync across tab switches & popup toggles
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "SYNC_STATE") {
      if (msg.enabled && !isRunning) startVoxClick();
      else if (!msg.enabled && isRunning) stopVoxClick();
    }
  });

  // Pause media when tab is hidden, resume when active
  document.addEventListener("visibilitychange", () => {
    chrome.storage.local.get(["voxEnabled"], (res) => {
      if (!res.voxEnabled) return;
      if (document.hidden) cleanupMediaOnly();
      else if (!isRunning) startVoxClick();
    });
  });

  function createHUD() {
    if (!document.getElementById("voxclick-air-cursor")) {
      const cursor = document.createElement("div");
      cursor.id = "voxclick-air-cursor";
      document.body.appendChild(cursor);
    }

    if (document.getElementById("voxclick-hud")) return;
    const hud = document.createElement("div");
    hud.id = "voxclick-hud";
    hud.innerHTML = `
      <div class="vox-header">
        <div class="vox-brand">
          <span class="vox-live-dot"></span>
          <span>VoxClick AI • Tri-Modal</span>
        </div>
        <button class="vox-stop-btn" id="vox-hud-stop">Stop</button>
      </div>
      <div class="vox-vision-row">
        <video id="voxclick-cam-preview" autoplay muted playsinline></video>
        <div class="vox-eye-stats">
          <span class="vox-stat-label">Eye & Air-Hand Vision</span>
          <span id="vox-blink-status">👁️ Eye: Ready</span>
          <span id="vox-hand-status">✋ Hand: Raise Hand to Move</span>
        </div>
      </div>
      <div class="vox-voice-box">
        <div class="vox-voice-header">
          <span>🎙️ Voice Agent</span>
          <span>Listening</span>
        </div>
        <div id="vox-transcript">Say "Show numbers", "Scroll down", or raise hand...</div>
      </div>
      <div id="vox-action-toast">⚡ Eye + Voice + Hand Active</div>
    `;
    document.body.appendChild(hud);

    document.getElementById("vox-hud-stop").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "SET_GLOBAL_STATE", enabled: false });
      stopVoxClick();
    });
  }

  function setToast(text) {
    const el = document.getElementById("vox-action-toast");
    if (el) el.textContent = text;
  }

  function setTranscript(text) {
    const el = document.getElementById("vox-transcript");
    if (el) el.textContent = text;
  }

  async function startVoxClick() {
    if (isRunning) return;
    isRunning = true;
    createHUD();
    startVoiceEngine();
    await startVisionEngine();
  }

  function cleanupMediaOnly() {
    isRunning = false;
    if (visionInterval) clearInterval(visionInterval);
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    if (recognition) {
      try { recognition.onend = null; recognition.stop(); } catch (e) {}
      recognition = null;
    }
  }

  function stopVoxClick() {
    cleanupMediaOnly();
    clearBadges();
    window.speechSynthesis.cancel();
    const hud = document.getElementById("voxclick-hud");
    const cursor = document.getElementById("voxclick-air-cursor");
    if (hud) hud.remove();
    if (cursor) cursor.remove();
  }

  // ==================== COMBINED EYE-BLINK + AIR-HAND VISION ENGINE ====================
  async function startVisionEngine() {
    const video = document.getElementById("voxclick-cam-preview");
    const eyeStatusEl = document.getElementById("vox-blink-status");
    const handStatusEl = document.getElementById("vox-hand-status");
    const airCursor = document.getElementById("voxclick-air-cursor");

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: "user" },
        audio: false
      });
      if (video) video.srcObject = mediaStream;

      const canvas = document.createElement("canvas");
      const W = 80;
      const H = 60;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      baselineLuma = null;
      baselineHandArea = null;

      visionInterval = setInterval(() => {
        if (!video || video.readyState < 2) return;
        ctx.drawImage(video, 0, 0, W, H);
        const imgData = ctx.getImageData(0, 0, W, H).data;
        const now = Date.now();

        // --- PART A: EYE-BLINK DETECTION (Center-Upper Zone) ---
        let eyeLumaSum = 0;
        let eyePixels = 0;
        for (let y = 14; y < 32; y++) {
          for (let x = 22; x < 58; x++) {
            const idx = (y * W + x) * 4;
            eyeLumaSum += 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
            eyePixels++;
          }
        }
        const avgEyeLuma = eyeLumaSum / eyePixels;

        if (baselineLuma === null) {
          baselineLuma = avgEyeLuma;
        } else {
          const diff = Math.abs(avgEyeLuma - baselineLuma);
          if (diff > 6.5) {
            if (!isEyeClosed) {
              isEyeClosed = true;
              eyeClosedStart = now;
            }
          } else {
            if (isEyeClosed) {
              const duration = now - eyeClosedStart;
              isEyeClosed = false;
              if (duration >= 1100 && duration <= 3200) {
                window.scrollBy({ top: -480, behavior: "smooth" });
                if (eyeStatusEl) eyeStatusEl.textContent = "⬆️ Eye: Long Blink Up";
                setToast("👁️ Long Blink → Scrolled Up");
                blinkCount = 0;
              } else if (duration >= 90 && duration < 650) {
                blinkCount = (now - lastBlinkTime < 900) ? blinkCount + 1 : 1;
                lastBlinkTime = now;
                if (blinkCount >= 2) {
                  window.scrollBy({ top: 480, behavior: "smooth" });
                  if (eyeStatusEl) eyeStatusEl.textContent = "⬇️ Eye: Double Blink Down";
                  setToast("👁️ Double Blink → Scrolled Down");
                  blinkCount = 0;
                }
              }
            }
            baselineLuma = baselineLuma * 0.92 + avgEyeLuma * 0.08;
          }
        }

        // --- PART B: AIR-HAND CURSOR & GESTURE CLICK (Side/Active Hand Zone) ---
        if (!handControlEnabled) {
          if (airCursor) airCursor.style.display = "none";
          return;
        }

        // Detect skin-tone pixels outside central face box to track raised hand cleanly
        let sumX = 0;
        let sumY = 0;
        let handPixels = 0;

        for (let y = 4; y < H - 4; y++) {
          for (let x = 4; x < W - 4; x++) {
            // Skip central head/face zone so face doesn't hijack the hand cursor
            if (x > 26 && x < 54 && y > 10 && y < 44) continue;

            const idx = (y * W + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];

            // Universal YCbCr / RGB skin-tone heuristic
            const isSkin =
              r > 85 && g > 40 && b > 20 &&
              r > g && r > b &&
              Math.abs(r - g) > 12;

            if (isSkin) {
              // Mirror X coordinate so moving hand right moves cursor right
              sumX += (W - x);
              sumY += y;
              handPixels++;
            }
          }
        }

        // Hand is raised and visible in frame
        if (handPixels > 38) {
          const normX = (sumX / handPixels) / W;
          const normY = (sumY / handPixels) / H;

          // Map active hand zone to full viewport with smooth easing
          const targetX = Math.max(10, Math.min(window.innerWidth - 10, ((normX - 0.12) / 0.76) * window.innerWidth));
          const targetY = Math.max(10, Math.min(window.innerHeight - 10, ((normY - 0.12) / 0.76) * window.innerHeight));

          cursorX = cursorX * 0.65 + targetX * 0.35;
          cursorY = cursorY * 0.65 + targetY * 0.35;

          if (airCursor) {
            airCursor.style.display = "block";
            airCursor.style.left = `${cursorX}px`;
            airCursor.style.top = `${cursorY}px`;
          }

          // Edge Auto-Scroll when hand moves to top or bottom edge
          if (cursorY < 55) {
            window.scrollBy({ top: -18, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Up";
          } else if (cursorY > window.innerHeight - 55) {
            window.scrollBy({ top: 18, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Down";
          } else {
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Tracking (Fist/Hold to Click)";
          }

          // Track open palm vs. closed fist area ratio for instant Fist-Click
          if (baselineHandArea === null) {
            baselineHandArea = handPixels;
          } else if (handPixels > baselineHandArea) {
            baselineHandArea = baselineHandArea * 0.9 + handPixels * 0.1;
          }

          const isFistClosed = handPixels < baselineHandArea * 0.56;
          if (isFistClosed) {
            if (!fistHoldStart) fistHoldStart = now;
            if (now - fistHoldStart > 220 && now - lastHandClickTime > 1100) {
              triggerAirClick(cursorX, cursorY, "✊ Fist Click");
              lastHandClickTime = now;
              fistHoldStart = 0;
            }
          } else {
            fistHoldStart = 0;
            baselineHandArea = baselineHandArea * 0.96 + handPixels * 0.04;
          }

          // Hover-Dwell Click (Hold hand steady on any link/button for 1.1s)
          const elUnder = document.elementFromPoint(cursorX, cursorY);
          const clickable = elUnder?.closest("a, button, input, [role='button'], ytd-rich-item-renderer a#video-title");
          if (clickable && !clickable.closest("#voxclick-hud")) {
            if (hoverTarget === clickable) {
              if (now - hoverStart > 1100 && now - lastHandClickTime > 1200) {
                triggerAirClick(cursorX, cursorY, "✋ Dwell Click");
                lastHandClickTime = now;
                hoverStart = now + 1000;
              }
            } else {
              hoverTarget = clickable;
              hoverStart = now;
            }
          } else {
            hoverTarget = null;
          }
        } else {
          // Hand lowered -> hide cursor cleanly
          if (airCursor) airCursor.style.display = "none";
          if (handStatusEl) handStatusEl.textContent = "✋ Hand: Raise Hand to Control";
          baselineHandArea = null;
          hoverTarget = null;
        }
      }, 50);
    } catch (err) {
      if (eyeStatusEl) eyeStatusEl.textContent = "⚠️ Cam Blocked (Voice Active)";
    }
  }

  function triggerAirClick(x, y, label) {
    const airCursor = document.getElementById("voxclick-air-cursor");
    if (airCursor) {
      airCursor.classList.add("clicking");
      setTimeout(() => airCursor.classList.remove("clicking"), 250);
    }
    const el = document.elementFromPoint(x, y);
    if (el && !el.closest("#voxclick-hud")) {
      const clickable = el.closest("a, button, input, textarea, [role='button']") || el;
      clickable.focus?.();
      clickable.click();
      setToast(`${label} Triggered!`);
    }
  }

  // ==================== UNIVERSAL VOICE AGENT ====================
  function startVoiceEngine() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    recognition = new SpeechRec();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let interim = "";
      let finalStr = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalStr += text;
        else interim += text;
      }
      const display = (finalStr || interim).trim();
      if (display) setTranscript(`"${display}"`);

      if (finalStr) processVoiceCommand(finalStr.toLowerCase().trim(), true);
      else if (interim) processVoiceCommand(interim.toLowerCase().trim(), false);
    };

    recognition.onend = () => {
      if (isRunning) {
        try { recognition.start(); } catch (e) {}
      }
    };

    try { recognition.start(); } catch (e) {}
  }

  function processVoiceCommand(cmd, isFinal) {
    const now = Date.now();
    if (now - lastCommandTime < 900) return;

    // Toggle Air-Hand by voice
    if (cmd.includes("hand off") || cmd.includes("disable hand")) {
      lastCommandTime = now;
      handControlEnabled = false;
      setToast("✋ Air-Hand Paused");
      return;
    }
    if (cmd.includes("hand on") || cmd.includes("enable hand")) {
      lastCommandTime = now;
      handControlEnabled = true;
      setToast("✋ Air-Hand Enabled");
      return;
    }

    // Scrolling & History
    if (cmd.includes("scroll down") || cmd.includes("go down") || cmd.includes("নিচে")) {
      lastCommandTime = now;
      window.scrollBy({ top: 550, behavior: "smooth" });
      setToast("⬇️ Scrolled Down");
      return;
    }
    if (cmd.includes("scroll up") || cmd.includes("go up") || cmd.includes("উপরে")) {
      lastCommandTime = now;
      window.scrollBy({ top: -550, behavior: "smooth" });
      setToast("⬆️ Scrolled Up");
      return;
    }
    if (cmd.includes("scroll top") || cmd.includes("go to top") || cmd.includes("back to top")) {
      lastCommandTime = now;
      window.scrollTo({ top: 0, behavior: "smooth" });
      setToast("⏫ Top of Page");
      return;
    }
    if (cmd.includes("scroll bottom") || cmd.includes("go to bottom")) {
      lastCommandTime = now;
      window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
      setToast("⏬ Bottom of Page");
      return;
    }
    if (cmd === "go back" || cmd === "back") {
      lastCommandTime = now;
      window.history.back();
      setToast("◀️ Going Back");
      return;
    }
    if (cmd === "go forward" || cmd === "forward") {
      lastCommandTime = now;
      window.history.forward();
      setToast("▶️ Going Forward");
      return;
    }
    if (cmd.includes("reload") || cmd.includes("refresh")) {
      lastCommandTime = now;
      setToast("🔄 Reloading...");
      location.reload();
      return;
    }

    // Smart Target Overlay
    if (cmd.includes("show number") || cmd.includes("show badge") || cmd.includes("show link")) {
      lastCommandTime = now;
      renderSmartBadges();
      setToast(`🔢 Showing ${targetMap.size} Clickable Targets`);
      return;
    }
    if (cmd.includes("hide number") || cmd.includes("clear number")) {
      lastCommandTime = now;
      clearBadges();
      setToast("🙈 Numbers Hidden");
      return;
    }

    // YouTube & Media Player Controls
    const videoEl = document.querySelector("video");
    if (videoEl) {
      if (cmd === "pause" || cmd.includes("pause video") || cmd.includes("stop video")) {
        lastCommandTime = now;
        videoEl.pause();
        setToast("⏸️ Video Paused");
        return;
      }
      if (cmd === "play" || cmd.includes("play video") || cmd.includes("resume video")) {
        lastCommandTime = now;
        videoEl.play();
        setToast("▶️ Video Playing");
        return;
      }
      if (cmd === "mute" || cmd.includes("mute video")) {
        lastCommandTime = now;
        videoEl.muted = true;
        setToast("🔇 Video Muted");
        return;
      }
      if (cmd === "unmute" || cmd.includes("unmute video")) {
        lastCommandTime = now;
        videoEl.muted = false;
        setToast("🔊 Video Unmuted");
        return;
      }
      if (cmd.includes("fullscreen") || cmd.includes("full screen")) {
        lastCommandTime = now;
        const fsBtn = document.querySelector(".ytp-fullscreen-button");
        if (fsBtn) fsBtn.click();
        else videoEl.requestFullscreen?.();
        setToast("🖥️ Toggled Fullscreen");
        return;
      }
      if (cmd.includes("skip ad") || cmd.includes("skip ads")) {
        lastCommandTime = now;
        const skipBtn = document.querySelector(".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button");
        if (skipBtn) { skipBtn.click(); setToast("⏭️ Ad Skipped"); }
        return;
      }
      if (cmd.includes("next video")) {
        lastCommandTime = now;
        const nextBtn = document.querySelector(".ytp-next-button");
        if (nextBtn) { nextBtn.click(); setToast("⏭️ Next Video"); }
        return;
      }
    }

    if (location.hostname.includes("youtube.com") && (cmd.includes("first video") || cmd.includes("second video") || cmd.includes("third video"))) {
      lastCommandTime = now;
      const videos = Array.from(document.querySelectorAll("a#video-title, a#video-title-link")).filter(el => el.offsetParent !== null);
      let idx = 0;
      if (cmd.includes("second")) idx = 1;
      if (cmd.includes("third")) idx = 2;
      if (videos[idx]) {
        videos[idx].click();
        setToast(`🎬 Playing Video #${idx + 1}`);
        return;
      }
    }

    // Text-to-Speech Page Reader
    if (cmd.includes("read page") || cmd.includes("read this page") || cmd.includes("read article")) {
      lastCommandTime = now;
      readPageAloud();
      return;
    }
    if (cmd.includes("stop reading") || cmd.includes("be quiet")) {
      lastCommandTime = now;
      window.speechSynthesis.cancel();
      setToast("🤫 Stopped Reading");
      return;
    }

    if (!isFinal) return;

    // Open Any Website
    if (cmd.startsWith("open ") || cmd.startsWith("go to ")) {
      lastCommandTime = now;
      const site = cmd.replace(/^(open|go to)\s+/, "").trim();
      const siteMap = {
        youtube: "https://www.youtube.com",
        google: "https://www.google.com",
        github: "https://github.com",
        facebook: "https://www.facebook.com",
        wikipedia: "https://www.wikipedia.org",
        gmail: "https://mail.google.com"
      };
      const targetUrl = siteMap[site] || (site.includes(".") ? `https://${site}` : `https://www.google.com/search?q=${encodeURIComponent(site)}`);
      setToast(`🌐 Opening ${site}...`);
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: targetUrl });
      return;
    }

    // Smart Search
    if (cmd.startsWith("search ") || cmd.startsWith("find ")) {
      lastCommandTime = now;
      const query = cmd.replace(/^(search for|search|find)\s+/, "").trim();
      if (!query) return;

      if (location.hostname.includes("youtube.com")) {
        const ytInput = document.querySelector("input#search, input[name='search_query']");
        if (ytInput) {
          ytInput.focus();
          ytInput.value = query;
          ytInput.dispatchEvent(new Event("input", { bubbles: true }));
          const form = ytInput.closest("form");
          if (form) form.submit();
          setToast(`🔍 YouTube Search: "${query}"`);
          return;
        }
      }
      setToast(`🔍 Searching: "${query}"`);
      chrome.runtime.sendMessage({
        type: "OPEN_NEW_TAB",
        url: `https://www.google.com/search?q=${encodeURIComponent(query)}`
      });
      return;
    }

    // Hands-Free Typing
    if (cmd.startsWith("type ") || cmd.startsWith("write ")) {
      lastCommandTime = now;
      const textToType = cmd.replace(/^(type|write)\s+/, "");
      const active = document.activeElement;
      const inputEl = (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"))
        ? active
        : document.querySelector("input[type='text']:not([hidden]), input[type='search']:not([hidden]), textarea:not([hidden]), input:not([type])");

      if (inputEl) {
        inputEl.focus();
        inputEl.value = textToType;
        inputEl.dispatchEvent(new Event("input", { bubbles: true }));
        inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        setToast(`⌨️ Typed: "${textToType}"`);
      } else {
        setToast("⚠️ No visible input field found");
      }
      return;
    }

    if (cmd.includes("press enter") || cmd === "submit" || cmd === "enter") {
      lastCommandTime = now;
      const active = document.activeElement;
      if (active && active.form) active.form.submit();
      else if (active) active.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
      setToast("↵ Pressed Enter");
      return;
    }

    // Click by Number or Text
    const numMatch = cmd.match(/(?:click|select|open|press)\s*(?:number\s*)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)/);
    if (numMatch) {
      lastCommandTime = now;
      const wordToNum = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const raw = numMatch[1];
      const num = wordToNum[raw] || parseInt(raw, 10);

      if (!numbersVisible) renderSmartBadges();
      const target = targetMap.get(num);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.focus();
        target.click();
        setToast(`🎯 Clicked #${num}`);
      } else {
        setToast(`⚠️ Target #${num} not found`);
      }
      return;
    }

    if (cmd.startsWith("click ")) {
      lastCommandTime = now;
      const label = cmd.replace(/^click\s+/, "").trim();
      const clickables = Array.from(document.querySelectorAll("a, button, [role='button'], input[type='submit']"));
      const match = clickables.find((el) => {
        if (el.offsetParent === null) return false;
        const txt = (el.innerText || el.value || el.getAttribute("aria-label") || "").toLowerCase();
        return txt.includes(label);
      });
      if (match) {
        match.click();
        setToast(`👆 Clicked "${label}"`);
      } else {
        setToast(`⚠️ "${label}" not found`);
      }
    }
  }

  function clearBadges() {
    badgeElements.forEach((b) => b.remove());
    badgeElements = [];
    targetMap.clear();
    numbersVisible = false;
  }

  function renderSmartBadges() {
    clearBadges();
    const selectors = "a[href], button, input:not([type='hidden']), textarea, select, [role='button'], ytd-rich-item-renderer a#video-title";
    const elements = Array.from(document.querySelectorAll(selectors));
    let count = 1;

    for (const el of elements) {
      if (el.closest("#voxclick-hud")) continue;
      const rect = el.getBoundingClientRect();
      if (
        rect.width > 12 &&
        rect.height > 12 &&
        rect.top >= 0 &&
        rect.left >= 0 &&
        rect.bottom <= window.innerHeight &&
        rect.right <= window.innerWidth
      ) {
        const badge = document.createElement("div");
        badge.className = "voxclick-badge";
        badge.textContent = count;
        badge.style.top = `${window.scrollY + rect.top + 6}px`;
        badge.style.left = `${window.scrollX + rect.left + 6}px`;
        document.body.appendChild(badge);

        badgeElements.push(badge);
        targetMap.set(count, el);
        count++;
        if (count > 50) break;
      }
    }
    numbersVisible = true;
  }

  function readPageAloud() {
    window.speechSynthesis.cancel();
    const article = document.querySelector("article, main, #mw-content-text, .content") || document.body;
    const paragraphs = Array.from(article.querySelectorAll("p, h1, h2"))
      .map((p) => p.innerText.trim())
      .filter((t) => t.length > 25)
      .slice(0, 8)
      .join(". ");

    const text = paragraphs || document.title;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
    setToast("🗣️ Reading Page Aloud...");
  }
})();
