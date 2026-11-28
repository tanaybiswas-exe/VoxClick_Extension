(() => {
  if (window.__voxClickInitialized) return;
  window.__voxClickInitialized = true;

  let isRunning = false;
  let isSleeping = false; // Sleep mode stops accidental clicks while watching videos/music!
  let mediaStream = null;
  let recognition = null;
  let visionAnimFrame = null;
  let badgeElements = [];
  let targetMap = new Map();
  let numbersVisible = false;
  let lastCommandTime = 0;

  // Individual Mode Toggles
  let eyeControlEnabled = true;
  let handControlEnabled = true;
  let autoDwellClickEnabled = false; // OFF by default so watching songs/videos never triggers accidental clicks!

  // Eye-Blink State
  let baselineLuma = null;
  let eyeClosedStart = 0;
  let isEyeClosed = false;
  let lastBlinkTime = 0;
  let blinkCount = 0;

  // Ultra-Smooth Air-Hand State
  let cursorX = window.innerWidth / 2;
  let cursorY = window.innerHeight / 2;
  let smoothTargetX = cursorX;
  let smoothTargetY = cursorY;
  let prevFrameLuma = null;
  let baselineHandArea = null;
  let fistHoldStart = 0;
  let hoverTarget = null;
  let hoverStart = 0;
  let lastHandClickTime = 0;
  let handLostFrames = 0;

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

  function el(tag, className, id, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (id) node.id = id;
    if (text) node.textContent = text;
    return node;
  }

  function createHUD() {
    if (!document.getElementById("voxclick-air-cursor")) {
      document.body.appendChild(el("div", null, "voxclick-air-cursor"));
    }
    if (document.getElementById("voxclick-hud")) return;

    const hud = el("div", null, "voxclick-hud");

    const header = el("div", "vox-header");
    const brand = el("div", "vox-brand");
    brand.appendChild(el("span", "vox-live-dot"));
    brand.appendChild(el("span", null, "vox-brand-text", "VoxClick AI • Active"));

    const btnGroup = el("div", "vox-header-btns");
    const sleepBtn = el("button", "vox-mini-btn", "vox-hud-sleep", "Sleep");
    sleepBtn.addEventListener("click", () => toggleSleepMode(!isSleeping));

    const stopBtn = el("button", "vox-stop-btn", "vox-hud-stop", "Stop");
    stopBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "SET_GLOBAL_STATE", enabled: false });
      stopVoxClick();
    });

    btnGroup.appendChild(sleepBtn);
    btnGroup.appendChild(stopBtn);
    header.appendChild(brand);
    header.appendChild(btnGroup);

    const visionRow = el("div", "vox-vision-row");
    const video = el("video", null, "voxclick-cam-preview");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;

    const eyeStats = el("div", "vox-eye-stats");
    eyeStats.appendChild(el("span", "vox-stat-label", null, "Safe-Lock Gesture Control"));
    eyeStats.appendChild(el("span", null, "vox-blink-status", "👁️ Eye: Ready"));
    eyeStats.appendChild(el("span", null, "vox-hand-status", "✋ Hand: Fist to Click (Safe)"));

    visionRow.appendChild(video);
    visionRow.appendChild(eyeStats);

    const voiceBox = el("div", "vox-voice-box");
    const voiceHeader = el("div", "vox-voice-header");
    voiceHeader.appendChild(el("span", null, null, "🎙️ Voice Agent"));
    voiceHeader.appendChild(el("span", null, "vox-listen-badge", "Listening"));
    voiceBox.appendChild(voiceHeader);
    voiceBox.appendChild(el("div", null, "vox-transcript", 'Say "Go to sleep", "Only hand", or "Click"...'));

    const toast = el("div", null, "vox-action-toast", "🛡️ Anti-Accidental Click Protection ON");

    hud.appendChild(header);
    hud.appendChild(visionRow);
    hud.appendChild(voiceBox);
    hud.appendChild(toast);

    document.body.appendChild(hud);
  }

  function toggleSleepMode(sleep) {
    isSleeping = sleep;
    const hud = document.getElementById("voxclick-hud");
    const sleepBtn = document.getElementById("vox-hud-sleep");
    const brandText = document.getElementById("vox-brand-text");
    const airCursor = document.getElementById("voxclick-air-cursor");

    if (isSleeping) {
      hud?.classList.add("sleeping");
      if (sleepBtn) sleepBtn.textContent = "Wake";
      if (brandText) brandText.textContent = "VoxClick AI • Sleeping";
      if (airCursor) airCursor.style.display = "none";
      setToast('😴 Sleeping — Say "Wake up" to resume');
    } else {
      hud?.classList.remove("sleeping");
      if (sleepBtn) sleepBtn.textContent = "Sleep";
      if (brandText) brandText.textContent = "VoxClick AI • Active";
      setToast("⚡ Awake & Ready!");
    }
  }

  function setToast(text) {
    const node = document.getElementById("vox-action-toast");
    if (node) node.textContent = text;
  }

  function setTranscript(text) {
    const node = document.getElementById("vox-transcript");
    if (node) node.textContent = text;
  }

  async function startVoxClick() {
    if (isRunning) return;
    isRunning = true;
    isSleeping = false;
    createHUD();
    startVoiceEngine();
    await startVisionEngine();
  }

  function cleanupMediaOnly() {
    isRunning = false;
    if (visionAnimFrame) cancelAnimationFrame(visionAnimFrame);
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
    document.getElementById("voxclick-hud")?.remove();
    document.getElementById("voxclick-air-cursor")?.remove();
  }

  // ==================== 60FPS SMOOTH VISION ENGINE ====================
  async function startVisionEngine() {
    const video = document.getElementById("voxclick-cam-preview");
    const eyeStatusEl = document.getElementById("vox-blink-status");
    const handStatusEl = document.getElementById("vox-hand-status");
    const airCursor = document.getElementById("voxclick-air-cursor");

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: "user" },
        audio: false
      });
      if (video) video.srcObject = mediaStream;

      const canvas = document.createElement("canvas");
      const W = 96;
      const H = 72;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      baselineLuma = null;
      prevFrameLuma = new Float32Array(W * H);
      baselineHandArea = null;
      let lastVisionTick = 0;

      function processFrame(timestamp) {
        if (!isRunning) return;
        visionAnimFrame = requestAnimationFrame(processFrame);

        if (isSleeping) {
          if (airCursor) airCursor.style.display = "none";
          return;
        }

        if (timestamp - lastVisionTick < 32) {
          if (airCursor && airCursor.style.display === "block") {
            cursorX += (smoothTargetX - cursorX) * 0.28;
            cursorY += (smoothTargetY - cursorY) * 0.28;
            airCursor.style.left = `${cursorX}px`;
            airCursor.style.top = `${cursorY}px`;
          }
          return;
        }
        lastVisionTick = timestamp;

        if (!video || video.readyState < 2) return;
        ctx.drawImage(video, 0, 0, W, H);
        const imgData = ctx.getImageData(0, 0, W, H).data;
        const now = Date.now();

        // --- PART A: EYE-BLINK DETECTION ---
        if (eyeControlEnabled) {
          let eyeLumaSum = 0;
          let eyePixels = 0;
          for (let y = 18; y < 38; y++) {
            for (let x = 28; x < 68; x++) {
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
        } else if (eyeStatusEl) {
          eyeStatusEl.textContent = "👁️ Eye: Paused (Hand-Only)";
        }

        // --- PART B: ANTI-JITTER AIR-HAND TRACKING ---
        if (!handControlEnabled) {
          if (airCursor) airCursor.style.display = "none";
          return;
        }

        let weightedX = 0;
        let weightedY = 0;
        let totalWeight = 0;
        let skinCount = 0;

        for (let y = 4; y < H - 4; y++) {
          for (let x = 4; x < W - 4; x++) {
            const pIdx = y * W + x;
            const idx = pIdx * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            const motion = Math.abs(luma - prevFrameLuma[pIdx]);
            prevFrameLuma[pIdx] = luma * 0.7 + prevFrameLuma[pIdx] * 0.3;

            if (x > 30 && x < 66 && y > 12 && y < 52) continue;

            const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
            const isSkin = cr >= 133 && cr <= 175 && cb >= 77 && cb <= 127 && r > 70;

            if (isSkin) {
              skinCount++;
              const weight = motion > 4 ? 3.5 : 1.0;
              weightedX += (W - x) * weight;
              weightedY += y * weight;
              totalWeight += weight;
            }
          }
        }

        if (skinCount > 45 && totalWeight > 0) {
          handLostFrames = 0;
          const normX = (weightedX / totalWeight) / W;
          const normY = (weightedY / totalWeight) / H;

          const rawX = Math.max(8, Math.min(window.innerWidth - 8, ((normX - 0.15) / 0.70) * window.innerWidth));
          const rawY = Math.max(8, Math.min(window.innerHeight - 8, ((normY - 0.15) / 0.70) * window.innerHeight));

          const dist = Math.hypot(rawX - smoothTargetX, rawY - smoothTargetY);
          const isLockingClick = fistHoldStart > 0;

          if (!isLockingClick && dist > 6) {
            const alpha = dist > 60 ? 0.45 : 0.22;
            smoothTargetX += (rawX - smoothTargetX) * alpha;
            smoothTargetY += (rawY - smoothTargetY) * alpha;
          }

          cursorX += (smoothTargetX - cursorX) * 0.35;
          cursorY += (smoothTargetY - cursorY) * 0.35;

          if (airCursor) {
            airCursor.style.display = "block";
            airCursor.style.left = `${cursorX}px`;
            airCursor.style.top = `${cursorY}px`;
          }

          // Smooth Edge Auto-Scroll
          if (cursorY < 45) {
            window.scrollBy({ top: -14, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Up";
          } else if (cursorY > window.innerHeight - 45) {
            window.scrollBy({ top: 14, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Down";
          } else {
            if (handStatusEl) {
              handStatusEl.textContent = autoDwellClickEnabled
                ? "✋ Hand: Fist or Hold to Click"
                : "✋ Hand: Make Fist to Click";
            }
          }

          // Intentional Closed-Fist Click (Requires deliberate 350ms fist hold — zero accidental triggers!)
          if (baselineHandArea === null) {
            baselineHandArea = skinCount;
          } else if (skinCount > baselineHandArea) {
            baselineHandArea = baselineHandArea * 0.88 + skinCount * 0.12;
          }

          const isFistClosed = skinCount < baselineHandArea * 0.50;
          if (isFistClosed) {
            if (!fistHoldStart) fistHoldStart = now;
            if (now - fistHoldStart > 350 && now - lastHandClickTime > 1200) {
              triggerAirClick(cursorX, cursorY, "✊ Fist Click");
              lastHandClickTime = now;
              fistHoldStart = 0;
            }
          } else {
            fistHoldStart = 0;
            baselineHandArea = baselineHandArea * 0.95 + skinCount * 0.05;
          }

          // Optional Dwell Click (Only runs if user explicitly says "Auto click on")
          if (autoDwellClickEnabled) {
            const elUnder = document.elementFromPoint(cursorX, cursorY);
            const clickable = elUnder?.closest("a, button, input, textarea, [role='button']");
            if (clickable && !clickable.closest("#voxclick-hud")) {
              if (hoverTarget === clickable) {
                if (now - hoverStart > 1400 && now - lastHandClickTime > 1400) {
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
          }
        } else {
          handLostFrames++;
          if (handLostFrames > 10) {
            if (airCursor) airCursor.style.display = "none";
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Raise Hand to Control";
            baselineHandArea = null;
            hoverTarget = null;
          }
        }
      }

      visionAnimFrame = requestAnimationFrame(processFrame);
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
    const elUnder = document.elementFromPoint(x, y);
    if (elUnder) {
      // Allow clicking HUD buttons ("Sleep" / "Stop") with Air-Hand too!
      const clickable = elUnder.closest("a, button, input, textarea, [role='button']") || elUnder;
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
    if (now - lastCommandTime < 850) return;

    // 0. Master Voice Sleep / Wake / Shutdown Controls (Always active even while sleeping!)
    if (cmd.includes("wake up") || cmd.includes("start vox") || cmd.includes("resume vox")) {
      lastCommandTime = now;
      toggleSleepMode(false);
      return;
    }
    if (cmd.includes("go to sleep") || cmd.includes("pause vox") || cmd === "sleep") {
      lastCommandTime = now;
      toggleSleepMode(true);
      return;
    }
    if (cmd.includes("turn off completely") || cmd.includes("stop voxclick") || cmd.includes("shutdown vox")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "SET_GLOBAL_STATE", enabled: false });
      stopVoxClick();
      return;
    }

    // Ignore all other commands while sleeping so songs/videos play uninterrupted!
    if (isSleeping) return;

    // Hand-Only / All-Mode / Dwell-Click Voice Switches
    if (cmd.includes("only hand") || cmd.includes("hand mode") || cmd.includes("hand only")) {
      lastCommandTime = now;
      eyeControlEnabled = false;
      handControlEnabled = true;
      setToast("✋ Hand-Only Mode Active");
      return;
    }
    if (cmd.includes("all mode") || cmd.includes("enable all") || cmd.includes("eye on")) {
      lastCommandTime = now;
      eyeControlEnabled = true;
      handControlEnabled = true;
      setToast("👁️✋ All Modes Active");
      return;
    }
    if (cmd.includes("auto click on") || cmd.includes("dwell on")) {
      lastCommandTime = now;
      autoDwellClickEnabled = true;
      setToast("⏱️ Hover Auto-Click ON");
      return;
    }
    if (cmd.includes("auto click off") || cmd.includes("dwell off")) {
      lastCommandTime = now;
      autoDwellClickEnabled = false;
      setToast("🛡️ Hover Auto-Click OFF (Fist Only)");
      return;
    }

    // Click wherever the Air-Cursor is currently pointing by voice!
    if (cmd === "click" || cmd === "click here" || cmd === "tap") {
      lastCommandTime = now;
      triggerAirClick(cursorX, cursorY, "🎙️ Voice Cursor Click");
      return;
    }

    // 1. Tab & Browser Management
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

    // 3. Toggle Air-Hand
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

    // 4. Scrolling & History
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

    // 6. Media / Video Controls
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

    // 7. Page Reader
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

    // 8. Open ANY Website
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
        targetUrl = `https://www.google.com/search?btnI=I&q=${encodeURIComponent(site)}`;
      }

      setToast(`🌐 Opening ${site}...`);
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: targetUrl });
      return;
    }

    // 9. Universal Search
    if (cmd.startsWith("search ") || cmd.startsWith("find ")) {
      lastCommandTime = now;
      const query = cmd.replace(/^(search for|search|find)\s+/, "").trim();
      if (!query) return;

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

    // 10. Hands-Free Typing
    if (cmd.startsWith("type ") || cmd.startsWith("write ")) {
      lastCommandTime = now;
      const textToType = cmd.replace(/^(type|write)\s+/, "");
      const active = document.activeElement;
      const inputEl = (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable))
        ? active
        : document.querySelector("input[type='text']:not([hidden]), input[type='search']:not([hidden]), input[type='email']:not([hidden]), textarea:not([hidden]), input:not([type])");

      if (inputEl) {
        inputEl.focus();
        if (inputEl.isContentEditable) inputEl.textContent = textToType;
        else inputEl.value = textToType;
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

    // 11. Click by Number or Spoken Text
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

    for (const item of elements) {
      if (item.closest("#voxclick-hud")) continue;
      const rect = item.getBoundingClientRect();
      if (
        rect.width > 12 &&
        rect.height > 12 &&
        rect.top >= 0 &&
        rect.left >= 0 &&
        rect.bottom <= window.innerHeight &&
        rect.right <= window.innerWidth
      ) {
        const badge = el("div", "voxclick-badge", null, String(count));
        badge.style.top = `${window.scrollY + rect.top + 6}px`;
        badge.style.left = `${window.scrollX + rect.left + 6}px`;
        document.body.appendChild(badge);

        badgeElements.push(badge);
        targetMap.set(count, item);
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
