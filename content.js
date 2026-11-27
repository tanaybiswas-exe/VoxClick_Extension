(() => {
  if (window.__VOXCLICK_INITIALIZED__) return;
  window.__VOXCLICK_INITIALIZED__ = true;

  let isActive = false;
  let videoStream = null;
  let recognition = null;
  let clickableMap = new Map();
  let blinkHistory = [];
  let eyeClosedStart = null;
  let baselineBrightness = null;
  let animationFrameId = null;
  let currentZoom = 100;

  // ১. ফ্লোটিং HUD তৈরি করা
  const hud = document.createElement("div");
  hud.id = "voxclick-hud";
  hud.classList.add("hidden");
  hud.innerHTML = `
    <div class="vox-header">
      <span><span class="vox-status-dot"></span> VoxClick Agent v2</span>
      <span style="font-size:10px; color:#38bdf8;">FULL VOICE</span>
    </div>
    <div id="voxclick-video-wrap">
      <video id="voxclick-webcam" autoplay playsinline muted></video>
    </div>
    <div class="vox-badge-info">
      🌐 <i>"Open YouTube / Google..."</i><br>
      🔍 <i>"Search [anything]"</i><br>
      🗣️ <i>"Read page"</i> / <i>"Stop reading"</i><br>
      ✍️ <i>"Type [text]"</i> / <i>"Click [name/no]"</i><br>
      👁️ <b>2x Blink:</b> Down | <b>Long Blink:</b> Up
    </div>
    <div id="vox-feedback">Listening for any command...</div>
  `;
  document.body.appendChild(hud);

  const videoEl = document.getElementById("voxclick-webcam");
  const feedbackEl = document.getElementById("vox-feedback");

  function setFeedback(text, color = "#a3e635") {
    feedbackEl.textContent = text;
    feedbackEl.style.color = color;
  }

  // ২. পেজের সব ক্লিকেবল এলিমেন্টে নম্বর ব্যাজ বসানো
  function showClickableNumbers() {
    clearNumbers();
    const elements = document.querySelectorAll(
      'a, button, input, textarea, select, [role="button"]'
    );
    let index = 1;

    elements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top >= 0 &&
        rect.bottom <= window.innerHeight
      ) {
        const tag = document.createElement("span");
        tag.className = "vox-number-tag";
        tag.textContent = index;
        tag.style.top = `${window.scrollY + rect.top - 8}px`;
        tag.style.left = `${window.scrollX + rect.left - 8}px`;
        document.body.appendChild(tag);

        clickableMap.set(index, el);
        index++;
      }
    });

    setFeedback(`🔢 ${index - 1} targets numbered`, "#38bdf8");
  }

  function clearNumbers() {
    document.querySelectorAll(".vox-number-tag").forEach((t) => t.remove());
    clickableMap.clear();
  }

  // ৩. পেজ পড়ে শোনানো (Text-to-Speech Reader)
  function readPageAloud() {
    window.speechSynthesis.cancel();
    // মূল আর্টিকেল বা প্যারাগ্রাফ টেক্সট সংগ্রহ করা
    const mainContent = document.querySelector("article, main") || document.body;
    const paragraphs = Array.from(mainContent.querySelectorAll("h1, h2, p"))
      .map((el) => el.innerText.trim())
      .filter((txt) => txt.length > 20)
      .slice(0, 15)
      .join(". ");

    const textToRead = paragraphs || document.body.innerText.slice(0, 1500);
    if (!textToRead) {
      setFeedback("⚠️ Nothing to read on this page", "#f87171");
      return;
    }

    const utterance = new SpeechSynthesisUtterance(textToRead);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.onstart = () => setFeedback("🔊 Reading page aloud...", "#38bdf8");
    utterance.onend = () => setFeedback("✅ Finished reading", "#a3e635");
    window.speechSynthesis.speak(utterance);
  }

  function stopReading() {
    window.speechSynthesis.cancel();
    setFeedback("🔇 Stopped reading", "#facc15");
  }

  // ৪. ইউনিভার্সাল ভয়েস কমান্ড প্রসেসর (তুমি যা বলবে সেটাই করবে)
  function processUniversalCommand(rawCmd) {
    const cmd = rawCmd.trim().toLowerCase();

    // ক) যেকোনো ওয়েবসাইট ওপেন করা ("Open YouTube", "Go to wikipedia.org")
    if (cmd.startsWith("open ") || cmd.startsWith("go to ") || cmd.startsWith("visit ")) {
      let target = cmd.replace(/^(open|go to|visit)\s+/, "").trim();
      const shortcuts = {
        youtube: "https://www.youtube.com",
        google: "https://www.google.com",
        facebook: "https://www.facebook.com",
        github: "https://github.com",
        wikipedia: "https://www.wikipedia.org",
        gmail: "https://mail.google.com",
        chatgpt: "https://chatgpt.com",
        linkedin: "https://www.linkedin.com"
      };

      let url = shortcuts[target];
      if (!url) {
        if (target.includes(".")) {
          url = target.startsWith("http") ? target : `https://${target.replace(/\s+/g, "")}`;
        } else {
          url = `https://www.google.com/search?q=${encodeURIComponent(target)}`;
        }
      }
      setFeedback(`🌐 Opening ${target}...`, "#38bdf8");
      window.open(url, "_blank");
      return;
    }

    // খ) যেকোনো কিছু গুগলে সার্চ করা ("Search machine learning", "Google Dhaka weather")
    if (cmd.startsWith("search ") || cmd.startsWith("search for ") || cmd.startsWith("google ")) {
      const query = cmd.replace(/^(search for|search|google)\s+/, "").trim();
      if (query) {
        setFeedback(`🔍 Searching: "${query}"`, "#38bdf8");
        window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, "_blank");
      }
      return;
    }

    // গ) পেজ পড়ে শোনানো বা থামানো
    if (cmd.includes("stop reading") || cmd.includes("shut up") || cmd.includes("quiet") || cmd.includes("stop speaking")) {
      stopReading();
      return;
    }
    if (cmd.includes("read")) {
      readPageAloud();
      return;
    }

    // ঘ) ইনপুট ফিল্ডে টাইপ করা ("Type hello world", "Write my email")
    if (cmd.startsWith("type ") || cmd.startsWith("write ")) {
      const textToType = rawCmd.replace(/^(type|write)\s+/i, "").trim();
      let activeEl = document.activeElement;
      if (!activeEl || (activeEl.tagName !== "INPUT" && activeEl.tagName !== "TEXTAREA")) {
        activeEl = document.querySelector('input[type="text"], input[type="search"], input:not([type]), textarea');
      }
      if (activeEl) {
        activeEl.focus();
        activeEl.value = textToType;
        activeEl.dispatchEvent(new Event("input", { bubbles: true }));
        setFeedback(`✍️ Typed: "${textToType}"`, "#22c55e");
      } else {
        setFeedback("⚠️ No text box found", "#f87171");
      }
      return;
    }

    // ঙ) ব্রাউজার নেভিগেশন ও স্ক্রলিং
    if (cmd.includes("scroll down") || cmd === "down") {
      window.scrollBy({ top: 500, behavior: "smooth" });
      return;
    }
    if (cmd.includes("scroll up") || cmd === "up") {
      window.scrollBy({ top: -500, behavior: "smooth" });
      return;
    }
    if (cmd.includes("bottom") || cmd.includes("end of page")) {
      window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
      return;
    }
    if (cmd.includes("top")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (cmd.includes("back")) {
      window.history.back();
      return;
    }
    if (cmd.includes("forward")) {
      window.history.forward();
      return;
    }
    if (cmd.includes("reload") || cmd.includes("refresh")) {
      location.reload();
      return;
    }
    if (cmd.includes("close tab")) {
      window.close();
      return;
    }
    if (cmd.includes("zoom in")) {
      currentZoom += 15;
      document.body.style.zoom = `${currentZoom}%`;
      setFeedback(`🔎 Zoom: ${currentZoom}%`);
      return;
    }
    if (cmd.includes("zoom out")) {
      currentZoom = Math.max(50, currentZoom - 15);
      document.body.style.zoom = `${currentZoom}%`;
      setFeedback(`🔎 Zoom: ${currentZoom}%`);
      return;
    }

    // চ) নম্বর দেখানো বা লুকানো
    if (cmd.includes("show") || cmd.includes("number") || cmd.includes("link")) {
      showClickableNumbers();
      return;
    }
    if (cmd.includes("hide") || cmd.includes("clear")) {
      clearNumbers();
      setFeedback("🧹 Cleared badges");
      return;
    }

    // ছ) যেকোনো বাটন বা লিংক ক্লিক করা ("Click 3" অথবা বাটনের নাম ধরে "Click Sign In")
    if (cmd.includes("click") || cmd.includes("press") || cmd.includes("select")) {
      const wordToNum = {
        one: 1, two: 2, three: 3, four: 4, five: 5,
        six: 6, seven: 7, eight: 8, nine: 9, ten: 10
      };
      let targetNum = null;
      const digitMatch = cmd.match(/\d+/);
      if (digitMatch) {
        targetNum = parseInt(digitMatch[0], 10);
      } else {
        for (const [word, num] of Object.entries(wordToNum)) {
          if (new RegExp(`\\b${word}\\b`).test(cmd)) {
            targetNum = num;
            break;
          }
        }
      }

      if (targetNum && clickableMap.has(targetNum)) {
        const targetEl = clickableMap.get(targetNum);
        targetEl.focus();
        targetEl.click();
        setFeedback(`✅ Clicked #${targetNum}`, "#22c55e");
        setTimeout(showClickableNumbers, 700);
        return;
      }

      // নাম ধরে বাটন/লিংক খোঁজা
      const cleanLabel = cmd.replace(/^(click|press|select)\s+/, "").trim();
      if (cleanLabel) {
        const allClickables = Array.from(
          document.querySelectorAll('a, button, input[type="submit"], input[type="button"], [role="button"]')
        );
        const match = allClickables.find((el) => {
          const text = (el.innerText || el.value || el.getAttribute("aria-label") || "").toLowerCase();
          return text.includes(cleanLabel);
        });
        if (match) {
          match.focus();
          match.click();
          setFeedback(`✅ Clicked "${cleanLabel}"`, "#22c55e");
          return;
        }
      }
      setFeedback(`❓ Target not found: "${cleanLabel}"`, "#f87171");
    }
  }

  // ৫. ভয়েস রিকগনিশন চালু রাখা
  function startVoiceRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setFeedback("⚠️ Speech API not supported", "#f87171");
      return;
    }

    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      const last = event.results.length - 1;
      const transcript = event.results[last][0].transcript;
      setFeedback(`🎙️ "${transcript.trim()}"`, "#facc15");
      processUniversalCommand(transcript);
    };

    recognition.onerror = (e) => {
      if (e.error !== "no-speech") console.warn("VoxClick Voice:", e.error);
    };

    recognition.onend = () => {
      if (isActive) {
        try { recognition.start(); } catch (_) {}
      }
    };

    try { recognition.start(); } catch (_) {}
  }

  // ৬. আই-ব্লিংক স্ক্রল ইঞ্জিন
  function startBlinkDetection() {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = 80;
    canvas.height = 60;

    function analyzeFrame() {
      if (!isActive) return;

      if (videoEl.readyState === videoEl.HAVE_ENOUGH_DATA) {
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(20, 15, 40, 20).data;
        let totalLum = 0;
        for (let i = 0; i < frame.length; i += 4) {
          totalLum += 0.299 * frame[i] + 0.587 * frame[i + 1] + 0.114 * frame[i + 2];
        }
        const avgLum = totalLum / (frame.length / 4);

        if (baselineBrightness === null) {
          baselineBrightness = avgLum;
        } else {
          const diff = Math.abs(avgLum - baselineBrightness);
          const now = Date.now();

          if (diff > 6.5) {
            if (!eyeClosedStart) eyeClosedStart = now;
          } else {
            if (eyeClosedStart) {
              const duration = now - eyeClosedStart;
              eyeClosedStart = null;

              if (duration >= 1100 && duration <= 3000) {
                window.scrollBy({ top: -450, behavior: "smooth" });
                setFeedback("😌 Long Blink → Scrolled UP", "#38bdf8");
                blinkHistory = [];
              } else if (duration >= 120 && duration < 700) {
                blinkHistory.push(now);
                blinkHistory = blinkHistory.filter((t) => now - t < 900);

                if (blinkHistory.length >= 2) {
                  window.scrollBy({ top: 450, behavior: "smooth" });
                  setFeedback("👁️ Double Blink → Scrolled DOWN", "#a3e635");
                  blinkHistory = [];
                }
              }
            }
            baselineBrightness = baselineBrightness * 0.95 + avgLum * 0.05;
          }
        }
      }
      animationFrameId = requestAnimationFrame(analyzeFrame);
    }

    animationFrameId = requestAnimationFrame(analyzeFrame);
  }

  // ৭. সিস্টেম অন/অফ কন্ট্রোল
  async function enableVoxClick() {
    if (isActive) return;
    try {
      videoStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: "user" },
        audio: false
      });
      videoEl.srcObject = videoStream;
      isActive = true;
      hud.classList.remove("hidden");
      setFeedback("🟢 Listening! Try 'Open YouTube' or 'Read page'");
      startBlinkDetection();
      startVoiceRecognition();
      showClickableNumbers();
    } catch (err) {
      alert("Please allow Webcam permission to use VoxClick.");
    }
  }

  function disableVoxClick() {
    isActive = false;
    hud.classList.add("hidden");
    clearNumbers();
    window.speechSynthesis.cancel();
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    if (recognition) {
      try { recognition.stop(); } catch (_) {}
    }
    if (videoStream) {
      videoStream.getTracks().forEach((track) => track.stop());
      videoStream = null;
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "TOGGLE_VOXCLICK") {
      if (isActive) {
        disableVoxClick();
        sendResponse({ status: false });
      } else {
        enableVoxClick();
        sendResponse({ status: true });
      }
    } else if (msg.action === "GET_STATUS") {
      sendResponse({ status: isActive });
    }
    return true;
  });
})();