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

  // Auto-start if Global Mode is ON
  chrome.storage.local.get(["voxEnabled"], (res) => {
    if (res.voxEnabled) startVoxClick();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "SYNC_STATE") {
      if (msg.enabled && !isRunning) startVoxClick();
      else if (!msg.enabled && isRunning) stopVoxClick();
    }
  });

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
          <span>VoxClick AI • Universal</span>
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
          <span>🎙️ Universal Voice Agent</span>
          <span>All Sites Active</span>
        </div>
        <div id="vox-transcript">Say any command: "Open [site]", "Search...", "Click...", "New tab"...</div>
      </div>
      <div id="vox-action-toast">⚡ Full Web Access Ready</div>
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

        // Eye-Blink Detection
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

        // Air-Hand Gesture Tracking
        if (!handControlEnabled) {
          if (airCursor) airCursor.style.display = "none";
          return;
        }

        let sumX = 0;
        let sumY = 0;
        let handPixels = 0;

        for (let y = 4; y < H - 4; y++) {
          for (let x = 4; x < W - 4; x++) {
            if (x > 26 && x < 54 && y > 10 && y < 44) continue;
            const idx = (y * W + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];

            const isSkin = r > 85 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 12;
            if (isSkin) {
              sumX += (W - x);
              sumY += y;
              handPixels++;
            }
          }
        }

        if (handPixels > 38) {
          const normX = (sumX / handPixels) / W;
          const normY = (sumY / handPixels) / H;

          const targetX = Math.max(10, Math.min(window.innerWidth - 10, ((normX - 0.12) / 0.76) * window.innerWidth));
          const targetY = Math.max(10, Math.min(window.innerHeight - 10, ((normY - 0.12) / 0.76) * window.innerHeight));

          cursorX = cursorX * 0.65 + targetX * 0.35;
          cursorY = cursorY * 0.65 + targetY * 0.35;

          if (airCursor) {
            airCursor.style.display = "block";
            airCursor.style.left = `${cursorX}px`;
            airCursor.style.top = `${cursorY}px`;
          }

          if (cursorY < 55) {
            window.scrollBy({ top: -18, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Up";
          } else if (cursorY > window.innerHeight - 55) {
            window.scrollBy({ top: 18, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Down";
          } else {
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Active (Fist/Hold to Click)";
          }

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

          const elUnder = document.elementFromPoint(cursorX, cursorY);
          const clickable = elUnder?.closest("a, button, input, textarea, [role='button']");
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

  // ==================== UNIVERSAL OMNIPOTENT VOICE AGENT ====================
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
    if (now - lastCommandTime < 850) return;

    // 1. Full Tab & Browser Management (Hands-Free Tab Control)
    if (cmd.includes("new tab") || cmd.includes("open tab")) {
      lastCommandTime = now;
      setToast("➕ Opening Active New Tab...");
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: "https://www.google.com" });
      return;
    }
    if (cmd.includes("close tab") || cmd.includes("close this tab")) {
      lastCommandTime = now;
      setToast("❌ Closing Tab...");
      chrome.runtime.sendMessage({ type: "CLOSE_CURRENT_TAB" });
      return;
    }
    if (cmd.includes("next tab") || cmd.includes("switch tab")) {
      lastCommandTime = now;
      setToast("⏭️ Next Tab");
      chrome.runtime.sendMessage({ type: "SWITCH_TAB", direction: "next" });
      return;
    }
    if (cmd.includes("previous tab") || cmd.includes("last tab")) {
      lastCommandTime = now;
      setToast("⏮️ Previous Tab");
      chrome.runtime.sendMessage({ type: "SWITCH_TAB", direction: "prev" });
      return;
    }

    // 2. Zoom Controls
    if (cmd.includes("zoom in")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "SET_ZOOM", action: "in" });
      setToast("🔎 Zoomed In");
      return;
    }
    if (cmd.includes("zoom out")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "SET_ZOOM", action: "out" });
      setToast("🔍 Zoomed Out");
      return;
    }
    if (cmd.includes("reset zoom") || cmd.includes("normal zoom")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "SET_ZOOM", action: "reset" });
      setToast("🔄 Zoom Reset (100%)");
      return;
    }

    // 3. Toggle Air-Hand by voice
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

    // 4. Universal Scrolling & History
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

    // 5. Smart Target Overlay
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

    // 6. Universal Media / Video Controls (Works on YouTube, Facebook, Netflix, any HTML5 video)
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
        setToast("🔇 Muted");
        return;
      }
      if (cmd === "unmute" || cmd.includes("unmute video")) {
        lastCommandTime = now;
        videoEl.muted = false;
        setToast("🔊 Unmuted");
        return;
      }
      if (cmd.includes("fullscreen") || cmd.includes("full screen")) {
        lastCommandTime = now;
        const fsBtn = document.querySelector(".ytp-fullscreen-button");
        if (fsBtn) fsBtn.click();
        else videoEl.requestFullscreen?.();
        setToast("🖥️ Fullscreen Toggled");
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

    // 7. Text-to-Speech Page Reader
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

    // 8. Open ANY Website or Web App Globally
    if (cmd.startsWith("open ") || cmd.startsWith("go to ") || cmd.startsWith("launch ")) {
      lastCommandTime = now;
      const site = cmd.replace(/^(open|go to|launch)\s+/, "").trim();
      const popularSites = {
        youtube: "https://www.youtube.com",
        google: "https://www.google.com",
        github: "https://github.com",
        facebook: "https://www.facebook.com",
        messenger: "https://www.messenger.com",
        whatsapp: "https://web.whatsapp.com",
        instagram: "https://www.instagram.com",
        linkedin: "https://www.linkedin.com",
        twitter: "https://x.com",
        x: "https://x.com",
        wikipedia: "https://www.wikipedia.org",
        gmail: "https://mail.google.com",
        drive: "https://drive.google.com",
        docs: "https://docs.google.com",
        sheets: "https://sheets.google.com",
        chatgpt: "https://chatgpt.com",
        gemini: "https://gemini.google.com",
        claude: "https://claude.ai",
        canva: "https://www.canva.com",
        netflix: "https://www.netflix.com",
        daraz: "https://www.daraz.com.bd",
        devpost: "https://devpost.com"
      };

      let targetUrl = "";
      if (popularSites[site]) {
        targetUrl = popularSites[site];
      } else if (site.includes(".") && !site.includes(" ")) {
        targetUrl = site.startsWith("http") ? site : `https://${site}`;
      } else {
        // Smart "I'm Feeling Lucky" / Direct Web Redirect for any spoken website name!
        targetUrl = `https://www.google.com/search?btnI=I&q=${encodeURIComponent(site)}`;
      }

      setToast(`🌐 Opening ${site}...`);
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: targetUrl });
      return;
    }

    // 9. Universal In-Page Search OR Global Web Search
    if (cmd.startsWith("search ") || cmd.startsWith("find ")) {
      lastCommandTime = now;
      const query = cmd.replace(/^(search for|search|find)\s+/, "").trim();
      if (!query) return;

      // Try searching inside the current website's search bar first if available
      const siteSearchInput = document.querySelector(
        "input[type='search']:not([hidden]), input[name='search_query'], input[name='q']:not([type='hidden']), input[placeholder*='Search' i], input[aria-label*='Search' i]"
      );
      if (siteSearchInput && siteSearchInput.offsetParent !== null) {
        siteSearchInput.focus();
        siteSearchInput.value = query;
        siteSearchInput.dispatchEvent(new Event("input", { bubbles: true }));
        const form = siteSearchInput.closest("form");
        if (form) form.submit();
        else siteSearchInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
        setToast(`🔍 Searched "${query}" on this site`);
        return;
      }

      setToast(`🔍 Web Search: "${query}"`);
      chrome.runtime.sendMessage({
        type: "OPEN_NEW_TAB",
        url: `https://www.google.com/search?q=${encodeURIComponent(query)}`
      });
      return;
    }

    // 10. Universal Hands-Free Typing & Form Filling
    if (cmd.startsWith("type ") || cmd.startsWith("write ")) {
      lastCommandTime = now;
      const textToType = cmd.replace(/^(type|write)\s+/, "");
      const active = document.activeElement;
      const inputEl = (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable))
        ? active
        : document.querySelector("input[type='text']:not([hidden]), input[type='search']:not([hidden]), input[type='email']:not([hidden]), textarea:not([hidden]), input:not([type])");

      if (inputEl) {
        inputEl.focus();
        if (inputEl.isContentEditable) {
          inputEl.textContent = textToType;
        } else {
          inputEl.value = textToType;
        }
        inputEl.dispatchEvent(new Event("input", { bubbles: true }));
        inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        setToast(`⌨️ Typed: "${textToType}"`);
      } else {
        setToast("⚠️ Say 'Show numbers' to select a text box first");
      }
      return;
    }

    if (cmd.includes("press enter") || cmd === "submit" || cmd === "enter") {
      lastCommandTime = now;
      const active = document.activeElement;
      if (active && active.form) active.form.submit();
      else if (active) active.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
      setToast("↵ Submitted / Pressed Enter");
      return;
    }

    // 11. Click by Number ("Click 2") OR Click ANY Element by Spoken Text ("Click Login", "Click Sign Up", etc.)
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

    if (cmd.startsWith("click ") || cmd.startsWith("press ") || cmd.startsWith("select ")) {
      lastCommandTime = now;
      const label = cmd.replace(/^(click|press|select)\s+/, "").trim();
      const clickables = Array.from(document.querySelectorAll("a, button, [role='button'], input[type='submit'], input[type='button'], label"));
      const match = clickables.find((el) => {
        if (el.offsetParent === null || el.closest("#voxclick-hud")) return false;
        const txt = (el.innerText || el.value || el.getAttribute("aria-label") || el.title || "").toLowerCase();
        return txt.includes(label);
      });
      if (match) {
        match.scrollIntoView({ behavior: "smooth", block: "center" });
        match.click();
        setToast(`👆 Clicked "${label}"`);
      } else {
        setToast(`⚠️ "${label}" not found — try "Show numbers"`);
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
    const selectors = "a[href], button, input:not([type='hidden']), textarea, select, [role='button'], [tabindex]:not([tabindex='-1'])";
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
        if (count > 60) break;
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
