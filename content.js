(() => {
  if (window.__voxClickInitialized) return;
  window.__voxClickInitialized = true;

  let isRunning = false;
  let mediaStream = null;
  let recognition = null;
  let blinkInterval = null;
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

  // 1. Check Global State on Every Page Load (Ensures persistence across new tabs/pages!)
  chrome.storage.local.get(["voxEnabled"], (res) => {
    if (res.voxEnabled) {
      startVoxClick();
    }
  });

  // 2. Sync across tab switches & popup toggles
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "SYNC_STATE") {
      if (msg.enabled && !isRunning) {
        startVoxClick();
      } else if (!msg.enabled && isRunning) {
        stopVoxClick();
      }
    }
  });

  // Pause mic/cam when tab is in background, auto-resume when tab becomes active!
  document.addEventListener("visibilitychange", () => {
    chrome.storage.local.get(["voxEnabled"], (res) => {
      if (!res.voxEnabled) return;
      if (document.hidden) {
        cleanupMediaOnly();
      } else if (!isRunning) {
        startVoxClick();
      }
    });
  });

  function createHUD() {
    if (document.getElementById("voxclick-hud")) return;
    const hud = document.createElement("div");
    hud.id = "voxclick-hud";
    hud.innerHTML = `
      <div class="vox-header">
        <div class="vox-brand">
          <span class="vox-live-dot"></span>
          <span>VoxClick AI • Active</span>
        </div>
        <button class="vox-stop-btn" id="vox-hud-stop">Stop</button>
      </div>
      <div class="vox-vision-row">
        <video id="voxclick-cam-preview" autoplay muted playsinline></video>
        <div class="vox-eye-stats">
          <span class="vox-stat-label">Eye Gesture Engine</span>
          <span id="vox-blink-status">👁️ Calibrating...</span>
          <span style="font-size:10.5px;color:#64748b;">2x Blink: Down • 1.2s Hold: Up</span>
        </div>
      </div>
      <div class="vox-voice-box">
        <div class="vox-voice-header">
          <span>🎙️ Voice Agent</span>
          <span>Listening</span>
        </div>
        <div id="vox-transcript">Say "Show numbers", "Scroll down", or "Open YouTube"...</div>
      </div>
      <div id="vox-action-toast">⚡ Zero-Touch Mode Ready</div>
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
    await startBlinkEngine();
  }

  function cleanupMediaOnly() {
    isRunning = false;
    if (blinkInterval) clearInterval(blinkInterval);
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
    if (hud) hud.remove();
  }

  // ==================== EYE-BLINK COMPUTER VISION ENGINE ====================
  async function startBlinkEngine() {
    const video = document.getElementById("voxclick-cam-preview");
    const statusEl = document.getElementById("vox-blink-status");
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: "user" },
        audio: false
      });
      if (video) video.srcObject = mediaStream;

      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 48;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      baselineLuma = null;
      if (statusEl) statusEl.textContent = "👁️ Ready (Blink to Scroll)";

      blinkInterval = setInterval(() => {
        if (!video || video.readyState < 2) return;
        ctx.drawImage(video, 0, 0, 64, 48);
        // Analyze central upper region (eye band)
        const frame = ctx.getImageData(16, 12, 32, 16).data;
        let sum = 0;
        for (let i = 0; i < frame.length; i += 4) {
          sum += 0.299 * frame[i] + 0.587 * frame[i + 1] + 0.114 * frame[i + 2];
        }
        const avgLuma = sum / (frame.length / 4);

        if (baselineLuma === null) {
          baselineLuma = avgLuma;
          return;
        }

        const diff = Math.abs(avgLuma - baselineLuma);
        const now = Date.now();

        // Detect eye closure spike
        if (diff > 6.5) {
          if (!isEyeClosed) {
            isEyeClosed = true;
            eyeClosedStart = now;
          }
        } else {
          if (isEyeClosed) {
            const duration = now - eyeClosedStart;
            isEyeClosed = false;

            // Long Blink (1.1s - 3.2s) -> Scroll UP
            if (duration >= 1100 && duration <= 3200) {
              window.scrollBy({ top: -480, behavior: "smooth" });
              if (statusEl) statusEl.textContent = "⬆️ Long Blink: Scrolled Up";
              setToast("👁️ Long Blink → Scrolled Up");
              blinkCount = 0;
            }
            // Quick Blink (90ms - 650ms) -> Check Double Blink -> Scroll DOWN
            else if (duration >= 90 && duration < 650) {
              if (now - lastBlinkTime < 900) {
                blinkCount++;
              } else {
                blinkCount = 1;
              }
              lastBlinkTime = now;

              if (blinkCount >= 2) {
                window.scrollBy({ top: 480, behavior: "smooth" });
                if (statusEl) statusEl.textContent = "⬇️ Double Blink: Scrolled Down";
                setToast("👁️ Double Blink → Scrolled Down");
                blinkCount = 0;
              }
            }
          }
          // Smoothly adapt baseline to ambient lighting
          baselineLuma = baselineLuma * 0.92 + avgLuma * 0.08;
        }
      }, 60);
    } catch (err) {
      if (statusEl) statusEl.textContent = "⚠️ Cam Blocked (Voice Active)";
    }
  }

  // ==================== UNIVERSAL VOICE AGENT ====================
  function startVoiceEngine() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setTranscript("Speech API not supported in this browser.");
      return;
    }

    recognition = new SpeechRec();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let interim = "";
      let finalStr = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalStr += text;
        } else {
          interim += text;
        }
      }

      const display = (finalStr || interim).trim();
      if (display) setTranscript(`"${display}"`);

      // Instant execution on clear short commands, or full execution on final result
      if (finalStr) {
        processVoiceCommand(finalStr.toLowerCase().trim(), true);
      } else if (interim) {
        processVoiceCommand(interim.toLowerCase().trim(), false);
      }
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
    // Prevent duplicate firing within 900ms
    if (now - lastCommandTime < 900) return;

    // 1. Instant Navigation & Scrolling (Works immediately even on interim!)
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

    // 2. Smart Target Overlay ("Show numbers" / "Hide numbers")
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

    // 3. YouTube & Media Player Controls (Works seamlessly on YouTube!)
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
        if (skipBtn) {
          skipBtn.click();
          setToast("⏭️ Ad Skipped");
        }
        return;
      }
      if (cmd.includes("next video")) {
        lastCommandTime = now;
        const nextBtn = document.querySelector(".ytp-next-button");
        if (nextBtn) nextBtn.click();
        setToast("⏭️ Next Video");
        return;
      }
    }

    // Play specific video on YouTube ("Play first video" / "Play second video")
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

    // 4. Page Reader (Text-to-Speech)
    if (cmd.includes("read page") || cmd.includes("read this page") || cmd.includes("read article")) {
      lastCommandTime = now;
      readPageAloud();
      return;
    }
    if (cmd.includes("stop reading") || cmd.includes("be quiet") || cmd.includes("shut up")) {
      lastCommandTime = now;
      window.speechSynthesis.cancel();
      setToast("🤫 Stopped Reading");
      return;
    }

    // Require final speech result for multi-word queries (Search, Open, Type, Click)
    if (!isFinal) return;

    // 5. Open Any Website ("Open YouTube", "Open Facebook", "Open GitHub", etc.)
    if (cmd.startsWith("open ") || cmd.startsWith("go to ")) {
      lastCommandTime = now;
      const site = cmd.replace(/^(open|go to)\s+/, "").trim();
      const siteMap = {
        youtube: "https://www.youtube.com",
        google: "https://www.google.com",
        github: "https://github.com",
        facebook: "https://www.facebook.com",
        wikipedia: "https://www.wikipedia.org",
        gmail: "https://mail.google.com",
        chatgpt: "https://chatgpt.com"
      };
      const targetUrl = siteMap[site] || (site.includes(".") ? `https://${site}` : `https://www.google.com/search?q=${encodeURIComponent(site)}`);
      setToast(`🌐 Opening ${site}...`);
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: targetUrl });
      return;
    }

    // 6. Smart Search (Searches directly inside YouTube if on YouTube, otherwise Google!)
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

    // 7. Hands-Free Typing ("Type hello world" / "Write ...") & Press Enter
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
      if (active && active.form) {
        active.form.submit();
      } else if (active) {
        active.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
      }
      setToast("↵ Pressed Enter");
      return;
    }

    // 8. Click by Number ("Click 2") or by Visible Text ("Click Sign in")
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

  // ==================== SMART TARGET OVERLAY ENGINE ====================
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
      // Only number elements currently visible in the viewport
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

  // ==================== TEXT-TO-SPEECH READER ====================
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
