(() => {
  if (window.__voxClickInitialized) return;
  window.__voxClickInitialized = true;

  let isRunning = false;
  let isSleeping = false;
  let mediaStream = null;
  let recognition = null;
  let visionAnimFrame = null;
  let badgeElements = [];
  let targetMap = new Map();
  let numbersVisible = false;
  let lastCommandTime = 0;

  // Mode & Language State ("voice_eye" | "hand_only" | "all")
  let activeMode = "voice_eye";
  let currentLang = "en-US"; // "en-US" | "bn-BD"

  // Eye-Blink State
  let baselineLuma = null;
  let eyeClosedStart = 0;
  let isEyeClosed = false;
  let lastBlinkTime = 0;
  let blinkCount = 0;

  // 1-Euro Smoothed Air-Hand State with Background Subtraction
  let cursorX = window.innerWidth / 2;
  let cursorY = window.innerHeight / 2;
  let smoothX = cursorX;
  let smoothY = cursorY;
  let bgModel = null; // Learned static room background
  let bgCalibFrames = 0;
  let baselineHandPixels = null;
  let fistHoldStart = 0;
  let lastHandClickTime = 0;
  let handLostFrames = 0;

  chrome.storage.local.get(["voxEnabled", "voxLang", "voxMode"], (res) => {
    if (res.voxLang) currentLang = res.voxLang;
    if (res.voxMode) activeMode = res.voxMode;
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

    // Header
    const header = el("div", "vox-header");
    const brand = el("div", "vox-brand");
    brand.appendChild(el("span", "vox-live-dot"));
    brand.appendChild(el("span", null, "vox-brand-text", "VoxClick AI • Active"));

    const btnGroup = el("div", "vox-header-btns");
    const langBtn = el("button", "vox-mini-btn", "vox-hud-lang", currentLang === "bn-BD" ? "বাংলা" : "EN");
    langBtn.addEventListener("click", () => switchLanguage(currentLang === "en-US" ? "bn-BD" : "en-US"));

    const sleepBtn = el("button", "vox-mini-btn", "vox-hud-sleep", "Sleep");
    sleepBtn.addEventListener("click", () => toggleSleepMode(!isSleeping));

    const stopBtn = el("button", "vox-stop-btn", "vox-hud-stop", "Stop");
    stopBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "SET_GLOBAL_STATE", enabled: false });
      stopVoxClick();
    });

    btnGroup.appendChild(langBtn);
    btnGroup.appendChild(sleepBtn);
    btnGroup.appendChild(stopBtn);
    header.appendChild(brand);
    header.appendChild(btnGroup);

    // Mode Selector Bar (Prevents conflict between Hand & Voice/Eye!)
    const modeBar = el("div", "vox-mode-bar");
    const modes = [
      { id: "voice_eye", label: "👁️🎙️ Voice+Eye" },
      { id: "hand_only", label: "✋ Hand Only" },
      { id: "all", label: "⚡ All Active" }
    ];
    modes.forEach((m) => {
      const pill = el("button", `vox-mode-pill ${activeMode === m.id ? "active" : ""}`, `vox-mode-${m.id}`, m.label);
      pill.addEventListener("click", () => setOperatingMode(m.id));
      modeBar.appendChild(pill);
    });

    // Vision Row
    const visionRow = el("div", "vox-vision-row");
    const videoWrap = el("div", null, "vox-cam-wrap");
    videoWrap.style.position = "relative";
    videoWrap.style.width = "84px";
    videoWrap.style.height = "62px";

    const video = el("video", null, "voxclick-cam-preview");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;

    const trackDot = el("div", null, "vox-cam-track-dot");
    trackDot.style.position = "absolute";
    trackDot.style.width = "9px";
    trackDot.style.height = "9px";
    trackDot.style.borderRadius = "50%";
    trackDot.style.background = "#a3e635";
    trackDot.style.boxShadow = "0 0 10px #a3e635";
    trackDot.style.transform = "translate(-50%, -50%)";
    trackDot.style.display = "none";
    trackDot.style.pointerEvents = "none";

    videoWrap.appendChild(video);
    videoWrap.appendChild(trackDot);

    const eyeStats = el("div", "vox-eye-stats");
    eyeStats.appendChild(el("span", "vox-stat-label", null, "Vision & Gesture Status"));
    eyeStats.appendChild(el("span", null, "vox-blink-status", "👁️ Eye: Ready"));
    eyeStats.appendChild(el("span", null, "vox-hand-status", "✋ Hand: Standby"));

    visionRow.appendChild(videoWrap);
    visionRow.appendChild(eyeStats);

    // Voice Box
    const voiceBox = el("div", "vox-voice-box");
    const voiceHeader = el("div", "vox-voice-header");
    voiceHeader.appendChild(el("span", null, null, "🎙️ Bilingual Voice Agent"));
    voiceHeader.appendChild(el("span", null, "vox-listen-badge", currentLang === "bn-BD" ? "বাংলা শুনছে" : "Listening (EN)"));
    voiceBox.appendChild(voiceHeader);
    voiceBox.appendChild(el("div", null, "vox-transcript", 'Say "Show numbers", "Scroll down", or "বাংলা বলো"...'));

    const toast = el("div", null, "vox-action-toast", "🛡️ Conflict-Free Mode Ready");

    hud.appendChild(header);
    hud.appendChild(modeBar);
    hud.appendChild(visionRow);
    hud.appendChild(voiceBox);
    hud.appendChild(toast);

    document.body.appendChild(hud);
    updateModeUI();
  }

  function setOperatingMode(mode) {
    activeMode = mode;
    chrome.storage.local.set({ voxMode: mode });
    // Reset background calibration when switching hand mode on
    if (mode === "hand_only" || mode === "all") {
      bgModel = null;
      bgCalibFrames = 0;
      baselineHandPixels = null;
    }
    updateModeUI();
  }

  function updateModeUI() {
    ["voice_eye", "hand_only", "all"].forEach((id) => {
      const btn = document.getElementById(`vox-mode-${id}`);
      if (btn) btn.classList.toggle("active", activeMode === id);
    });
    const eyeEl = document.getElementById("vox-blink-status");
    const handEl = document.getElementById("vox-hand-status");
    const airCursor = document.getElementById("voxclick-air-cursor");

    if (activeMode === "voice_eye") {
      if (eyeEl) eyeEl.textContent = "👁️ Eye: Active (Blink Scroll)";
      if (handEl) handEl.textContent = "✋ Hand: Off (Safe Mode)";
      if (airCursor) airCursor.style.display = "none";
      setToast("👁️🎙️ Voice + Eye Mode (No Hand Conflict)");
    } else if (activeMode === "hand_only") {
      if (eyeEl) eyeEl.textContent = "👁️ Eye: Paused";
      if (handEl) handEl.textContent = "✋ Hand: Calibrating Background...";
      setToast("✋ Hand-Only Mode (Voice Actions Paused)");
    } else {
      if (eyeEl) eyeEl.textContent = "👁️ Eye: Active";
      if (handEl) handEl.textContent = "✋ Hand: Active (Fist = Click)";
      setToast("⚡ All Modes Active");
    }
  }

  function switchLanguage(lang) {
    currentLang = lang;
    chrome.storage.local.set({ voxLang: lang });
    const langBtn = document.getElementById("vox-hud-lang");
    const badge = document.getElementById("vox-listen-badge");
    if (langBtn) langBtn.textContent = lang === "bn-BD" ? "বাংলা" : "EN";
    if (badge) badge.textContent = lang === "bn-BD" ? "বাংলা শুনছে" : "Listening (EN)";
    setToast(lang === "bn-BD" ? "🇧🇩 বাংলা ভয়েস চালু হয়েছে" : "🇺🇸 English Voice Active");

    // Restart recognition with the new language
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch (e) {}
      recognition = null;
    }
    if (isRunning) startVoiceEngine();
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
      setToast('😴 Sleeping — Say "Wake up" or "জেগে ওঠো"');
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

  function getMagneticTarget(x, y) {
    const elUnder = document.elementFromPoint(x, y);
    const direct = elUnder?.closest("a, button, input, textarea, select, [role='button'], ytd-rich-item-renderer a#video-title");
    if (direct && !direct.closest("#voxclick-hud")) return direct;

    const offsets = [[22, 0], [-22, 0], [0, 22], [0, -22]];
    for (const [dx, dy] of offsets) {
      const near = document.elementFromPoint(x + dx, y + dy)?.closest("a, button, input, [role='button']");
      if (near && !near.closest("#voxclick-hud")) return near;
    }
    return null;
  }

  // ==================== 60FPS BACKGROUND-SUBTRACTED VISION ENGINE ====================
  async function startVisionEngine() {
    const video = document.getElementById("voxclick-cam-preview");
    const eyeStatusEl = document.getElementById("vox-blink-status");
    const handStatusEl = document.getElementById("vox-hand-status");
    const airCursor = document.getElementById("voxclick-air-cursor");
    const trackDot = document.getElementById("vox-cam-track-dot");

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
      bgModel = null;
      bgCalibFrames = 0;
      baselineHandPixels = null;
      let lastVisionTick = 0;

      function processFrame(timestamp) {
        if (!isRunning) return;
        visionAnimFrame = requestAnimationFrame(processFrame);

        if (isSleeping) {
          if (airCursor) airCursor.style.display = "none";
          if (trackDot) trackDot.style.display = "none";
          return;
        }

        // Smooth 60fps interpolation between CV ticks
        if (timestamp - lastVisionTick < 28) {
          if (airCursor && airCursor.style.display === "block") {
            cursorX += (smoothX - cursorX) * 0.25;
            cursorY += (smoothY - cursorY) * 0.25;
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

        // --- PART A: EYE-BLINK ENGINE (Active in "voice_eye" & "all") ---
        if (activeMode === "voice_eye" || activeMode === "all") {
          let eyeLumaSum = 0;
          let eyePixels = 0;
          for (let y = 18; y < 38; y++) {
            for (let x = 30; x < 66; x++) {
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
        }

        // --- PART B: BACKGROUND-SUBTRACTED HAND ENGINE (Active in "hand_only" & "all") ---
        if (activeMode === "voice_eye") {
          if (airCursor) airCursor.style.display = "none";
          if (trackDot) trackDot.style.display = "none";
          return;
        }

        // Initialize static room background model (first 15 frames)
        if (!bgModel) {
          bgModel = new Float32Array(W * H * 3);
          for (let i = 0; i < W * H * 3; i += 3) {
            const j = (i / 3) * 4;
            bgModel[i] = imgData[j];
            bgModel[i + 1] = imgData[j + 1];
            bgModel[i + 2] = imgData[j + 2];
          }
          bgCalibFrames = 1;
          return;
        }

        if (bgCalibFrames < 15) {
          for (let i = 0; i < W * H; i++) {
            const j = i * 4;
            const k = i * 3;
            bgModel[k] = bgModel[k] * 0.8 + imgData[j] * 0.2;
            bgModel[k + 1] = bgModel[k + 1] * 0.8 + imgData[j + 1] * 0.2;
            bgModel[k + 2] = bgModel[k + 2] * 0.8 + imgData[j + 2] * 0.2;
          }
          bgCalibFrames++;
          return;
        }

        let sumX = 0;
        let sumY = 0;
        let foregroundCount = 0;

        for (let y = 4; y < H - 4; y++) {
          for (let x = 4; x < W - 4; x++) {
            // Exclude center head/torso zone so only raised hand in side zones is tracked
            if (x > 30 && x < 66 && y > 10 && y < 56) continue;

            const i = y * W + x;
            const j = i * 4;
            const k = i * 3;

            const dr = Math.abs(imgData[j] - bgModel[k]);
            const dg = Math.abs(imgData[j + 1] - bgModel[k + 1]);
            const db = Math.abs(imgData[j + 2] - bgModel[k + 2]);
            const fgDiff = (dr + dg + db) / 3;

            if (fgDiff > 24) {
              // Foreground object (hand) detected!
              sumX += (W - x);
              sumY += y;
              foregroundCount++;
            } else {
              // Slowly adapt background model for lighting shifts
              bgModel[k] = bgModel[k] * 0.985 + imgData[j] * 0.015;
              bgModel[k + 1] = bgModel[k + 1] * 0.985 + imgData[j + 1] * 0.015;
              bgModel[k + 2] = bgModel[k + 2] * 0.985 + imgData[j + 2] * 0.015;
            }
          }
        }

        if (foregroundCount > 45) {
          handLostFrames = 0;
          const normX = (sumX / foregroundCount) / W;
          const normY = (sumY / foregroundCount) / H;

          if (trackDot) {
            trackDot.style.display = "block";
            trackDot.style.left = `${normX * 100}%`;
            trackDot.style.top = `${normY * 100}%`;
          }

          let rawX = Math.max(10, Math.min(window.innerWidth - 10, ((normX - 0.12) / 0.76) * window.innerWidth));
          let rawY = Math.max(10, Math.min(window.innerHeight - 10, ((normY - 0.14) / 0.72) * window.innerHeight));

          // Magnetic Snap to nearby button
          const snapTarget = getMagneticTarget(rawX, rawY);
          if (snapTarget) {
            const rect = snapTarget.getBoundingClientRect();
            rawX = rawX * 0.3 + (rect.left + rect.width / 2) * 0.7;
            rawY = rawY * 0.3 + (rect.top + rect.height / 2) * 0.7;
            if (airCursor) airCursor.style.borderColor = "#a3e635";
          } else if (airCursor) {
            airCursor.style.borderColor = "#38bdf8";
          }

          // 1-Euro Adaptive Smoothing (Eliminates jitter completely)
          const dist = Math.hypot(rawX - smoothX, rawY - smoothY);
          if (fistHoldStart === 0 && dist > 4) {
            const speedAlpha = Math.min(0.55, Math.max(0.14, dist / 180));
            smoothX += (rawX - smoothX) * speedAlpha;
            smoothY += (rawY - smoothY) * speedAlpha;
          }

          cursorX += (smoothX - cursorX) * 0.35;
          cursorY += (smoothY - cursorY) * 0.35;

          if (airCursor) {
            airCursor.style.display = "block";
            airCursor.style.left = `${cursorX}px`;
            airCursor.style.top = `${cursorY}px`;
          }

          if (cursorY < 45) {
            window.scrollBy({ top: -15, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Up";
          } else if (cursorY > window.innerHeight - 45) {
            window.scrollBy({ top: 15, behavior: "auto" });
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Scrolling Down";
          } else {
            if (handStatusEl) {
              handStatusEl.textContent = snapTarget
                ? "🧲 Locked! Close Fist (0.5s) to Click"
                : "✋ Hand: Tracking Smoothly";
            }
          }

          // Intentional Closed-Fist Click (Requires 450ms hold so no accidental clicks occur)
          if (baselineHandPixels === null) {
            baselineHandPixels = foregroundCount;
          } else if (foregroundCount > baselineHandPixels) {
            baselineHandPixels = baselineHandPixels * 0.85 + foregroundCount * 0.15;
          }

          const isFist = foregroundCount < baselineHandPixels * 0.55;
          if (isFist) {
            if (!fistHoldStart) fistHoldStart = now;
            if (now - fistHoldStart > 450 && now - lastHandClickTime > 1200) {
              triggerAirClick(cursorX, cursorY, "✊ Fist Click");
              lastHandClickTime = now;
              fistHoldStart = 0;
            }
          } else {
            fistHoldStart = 0;
            baselineHandPixels = baselineHandPixels * 0.94 + foregroundCount * 0.06;
          }
        } else {
          handLostFrames++;
          if (handLostFrames > 12) {
            if (airCursor) airCursor.style.display = "none";
            if (trackDot) trackDot.style.display = "none";
            if (handStatusEl) handStatusEl.textContent = "✋ Hand: Raise Hand to Side";
            baselineHandPixels = null;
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
    const target = getMagneticTarget(x, y) || document.elementFromPoint(x, y);
    if (target) {
      target.focus?.();
      target.click();
      target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      setToast(`${label} Triggered!`);
    }
  }

  // ==================== BILINGUAL (ENGLISH + BENGALI) VOICE ENGINE ====================
  function startVoiceEngine() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setToast("⚠️ Speech API not supported");
      return;
    }

    recognition = new SpeechRec();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = currentLang;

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

      // Only execute on final recognized phrase to prevent partial/accidental triggers!
      if (finalStr) {
        processVoiceCommand(finalStr.toLowerCase().trim());
      }
    };

    recognition.onerror = (e) => {
      if (e.error === "not-allowed") {
        setToast("⚠️ Allow Microphone in Browser Address Bar");
      }
    };

    recognition.onend = () => {
      if (isRunning) {
        setTimeout(() => {
          try { recognition.start(); } catch (e) {}
        }, 150);
      }
    };

    try { recognition.start(); } catch (e) {}
  }

  function processVoiceCommand(cmd) {
    const now = Date.now();
    if (now - lastCommandTime < 750) return;

    // 1. Language Switch Commands (Works in both languages!)
    if (cmd.includes("বাংলা") || cmd.includes("bangla") || cmd.includes("bengali")) {
      lastCommandTime = now;
      switchLanguage("bn-BD");
      return;
    }
    if (cmd.includes("english") || cmd.includes("ইংরেজি")) {
      lastCommandTime = now;
      switchLanguage("en-US");
      return;
    }

    // 2. Sleep / Wake / Stop Master Controls
    if (cmd.includes("wake up") || cmd.includes("জেগে ওঠো") || cmd.includes("চালু হও")) {
      lastCommandTime = now;
      toggleSleepMode(false);
      return;
    }
    if (cmd.includes("go to sleep") || cmd === "sleep" || cmd.includes("ঘুমাও") || cmd.includes("পজ করো")) {
      lastCommandTime = now;
      toggleSleepMode(true);
      return;
    }
    if (cmd.includes("stop voxclick") || cmd.includes("turn off") || cmd.includes("বন্ধ করো")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "SET_GLOBAL_STATE", enabled: false });
      stopVoxClick();
      return;
    }

    if (isSleeping) return;

    // 3. Mode Switch by Voice
    if (cmd.includes("hand only") || cmd.includes("only hand") || cmd.includes("শুধু হাত")) {
      lastCommandTime = now;
      setOperatingMode("hand_only");
      return;
    }
    if (cmd.includes("voice mode") || cmd.includes("eye mode") || cmd.includes("ভয়েস মোড")) {
      lastCommandTime = now;
      setOperatingMode("voice_eye");
      return;
    }
    if (cmd.includes("all mode") || cmd.includes("সব চালু")) {
      lastCommandTime = now;
      setOperatingMode("all");
      return;
    }

    // 4. Scrolling (English + Bengali)
    if (cmd.includes("scroll down") || cmd.includes("go down") || cmd.includes("নিচে")) {
      lastCommandTime = now;
      window.scrollBy({ top: 550, behavior: "smooth" });
      setToast("⬇️ Scrolled Down / নিচে নামানো হয়েছে");
      return;
    }
    if (cmd.includes("scroll up") || cmd.includes("go up") || cmd.includes("উপরে")) {
      lastCommandTime = now;
      window.scrollBy({ top: -550, behavior: "smooth" });
      setToast("⬆️ Scrolled Up / উপরে ওঠানো হয়েছে");
      return;
    }
    if (cmd.includes("top") || cmd.includes("শুরুতে")) {
      lastCommandTime = now;
      window.scrollTo({ top: 0, behavior: "smooth" });
      setToast("⏫ Top of Page");
      return;
    }
    if (cmd.includes("bottom") || cmd.includes("শেষে")) {
      lastCommandTime = now;
      window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
      setToast("⏬ Bottom of Page");
      return;
    }

    // 5. Browser History & Tabs (English + Bengali)
    if (cmd === "back" || cmd.includes("go back") || cmd.includes("পেছনে")) {
      lastCommandTime = now;
      window.history.back();
      setToast("◀️ Going Back");
      return;
    }
    if (cmd === "forward" || cmd.includes("go forward") || cmd.includes("সামনে")) {
      lastCommandTime = now;
      window.history.forward();
      setToast("▶️ Going Forward");
      return;
    }
    if (cmd.includes("new tab") || cmd.includes("নতুন ট্যাব")) {
      lastCommandTime = now;
      setToast("➕ Opening New Tab...");
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: "https://www.google.com" });
      return;
    }
    if (cmd.includes("close tab") || cmd.includes("ট্যাব বন্ধ")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "CLOSE_CURRENT_TAB" });
      return;
    }
    if (cmd.includes("next tab") || cmd.includes("পরের ট্যাব")) {
      lastCommandTime = now;
      chrome.runtime.sendMessage({ type: "SWITCH_TAB", direction: "next" });
      return;
    }

    // 6. Smart Number Badges (English + Bengali)
    if (cmd.includes("show number") || cmd.includes("নম্বর দেখাও") || cmd.includes("সংখ্যা দেখাও")) {
      lastCommandTime = now;
      renderSmartBadges();
      setToast(`🔢 Showing ${targetMap.size} Targets`);
      return;
    }
    if (cmd.includes("hide number") || cmd.includes("নম্বর লুকাও")) {
      lastCommandTime = now;
      clearBadges();
      setToast("🙈 Numbers Hidden");
      return;
    }

    // 7. Media Controls (English + Bengali)
    const videoEl = document.querySelector("video");
    if (videoEl) {
      if (cmd === "pause" || cmd.includes("pause video") || cmd.includes("থামাও")) {
        lastCommandTime = now;
        videoEl.pause();
        setToast("⏸️ Paused / থামানো হয়েছে");
        return;
      }
      if (cmd === "play" || cmd.includes("play video") || cmd.includes("চালু করো") || cmd.includes("চালাও")) {
        lastCommandTime = now;
        videoEl.play();
        setToast("▶️ Playing / চালু হয়েছে");
        return;
      }
      if (cmd === "mute" || cmd.includes("মিউট")) {
        lastCommandTime = now;
        videoEl.muted = true;
        setToast("🔇 Muted");
        return;
      }
      if (cmd === "unmute" || cmd.includes("আনমিউট")) {
        lastCommandTime = now;
        videoEl.muted = false;
        setToast("🔊 Unmuted");
        return;
      }
      if (cmd.includes("skip ad") || cmd.includes("এড স্কিপ")) {
        lastCommandTime = now;
        document.querySelector(".ytp-ad-skip-button, .ytp-ad-skip-button-modern")?.click();
        setToast("⏭️ Ad Skipped");
        return;
      }
    }

    // 8. Page Reader (English + Bengali)
    if (cmd.includes("read page") || cmd.includes("read this") || cmd.includes("পড়ে শোনাও") || cmd.includes("পড়ো")) {
      lastCommandTime = now;
      readPageAloud();
      return;
    }
    if (cmd.includes("stop reading") || cmd.includes("পড়া থামাও")) {
      lastCommandTime = now;
      window.speechSynthesis.cancel();
      setToast("🤫 Stopped Reading");
      return;
    }

    // 9. Open Websites (English + Bengali)
    if (cmd.startsWith("open ") || cmd.includes("খোলো")) {
      lastCommandTime = now;
      if (cmd.includes("youtube") || cmd.includes("ইউটিউব")) {
        chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: "https://www.youtube.com" });
        setToast("🌐 Opening YouTube...");
        return;
      }
      if (cmd.includes("google") || cmd.includes("গুগল")) {
        chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: "https://www.google.com" });
        setToast("🌐 Opening Google...");
        return;
      }
      if (cmd.includes("facebook") || cmd.includes("ফেসবুক")) {
        chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: "https://www.facebook.com" });
        setToast("🌐 Opening Facebook...");
        return;
      }
      const site = cmd.replace(/^open\s+/, "").replace("খোলো", "").trim();
      if (site) {
        const url = site.includes(".") ? `https://${site}` : `https://www.google.com/search?btnI=I&q=${encodeURIComponent(site)}`;
        chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url });
        setToast(`🌐 Opening ${site}...`);
      }
      return;
    }

    // 10. Search (English + Bengali)
    if (cmd.startsWith("search ") || cmd.includes("সার্চ করো") || cmd.includes("খোঁজো")) {
      lastCommandTime = now;
      const query = cmd.replace(/^search\s+/, "").replace(/সার্চ করো|খোঁজো/g, "").trim();
      if (!query) return;

      const siteSearch = document.querySelector("input[type='search']:not([hidden]), input[name='search_query'], input[name='q']:not([type='hidden'])");
      if (siteSearch && siteSearch.offsetParent !== null) {
        siteSearch.focus();
        siteSearch.value = query;
        siteSearch.dispatchEvent(new Event("input", { bubbles: true }));
        siteSearch.closest("form")?.submit();
        setToast(`🔍 Searched "${query}"`);
        return;
      }
      chrome.runtime.sendMessage({ type: "OPEN_NEW_TAB", url: `https://www.google.com/search?q=${encodeURIComponent(query)}` });
      setToast(`🔍 Searching "${query}"...`);
      return;
    }

    // 11. Click by Number or Current Hand Cursor (English + Bengali)
    if (cmd === "click" || cmd === "ক্লিক" || cmd === "ক্লিক করো") {
      lastCommandTime = now;
      triggerAirClick(cursorX, cursorY, "🎙️ Voice Click");
      return;
    }

    const numMatch = cmd.match(/(?:click|ক্লিক)\s*(?:number\s*)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|এক|দুই|তিন|চার|পাঁচ|ছয়|সাত|আট|নয়|দশ)/);
    if (numMatch) {
      lastCommandTime = now;
      const map = {
        one: 1, এক: 1, two: 2, দুই: 2, three: 3, তিন: 3, four: 4, চার: 4,
        five: 5, পাঁচ: 5, six: 6, ছয়: 6, seven: 7, সাত: 7, eight: 8, আট: 8, nine: 9, নয়: 9, ten: 10, দশ: 10
      };
      const raw = numMatch[1];
      const num = map[raw] || parseInt(raw, 10);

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
    const selectors = "a[href], button, input:not([type='hidden']), textarea, select, [role='button']";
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

    const utterance = new SpeechSynthesisUtterance(paragraphs || document.title);
    utterance.lang = currentLang;
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
    setToast("🗣️ Reading Page Aloud...");
  }
})();
