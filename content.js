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
  let lastExecutedTime = 0;

  // ১. ফ্লোটিং HUD তৈরি করা
  const hud = document.createElement("div");
  hud.id = "voxclick-hud";
  hud.classList.add("hidden");
  hud.innerHTML = `
    <div class="vox-header">
      <span><span class="vox-status-dot"></span> VoxClick Turbo</span>
      <span style="font-size:10px; color:#22c55e;">INSTANT AI</span>
    </div>
    <div id="voxclick-video-wrap">
      <video id="voxclick-webcam" autoplay playsinline muted></video>
    </div>
    <div class="vox-badge-info">
      ⚡ <b>Speak Naturally (EN / বাংলিশ):</b><br>
      • <i>"Open YouTube" / "ইউটিউব খোলো"</i><br>
      • <i>"Search [topic]" / "সার্চ করো..."</i><br>
      • <i>"Read page" / "পড়ে শোনাও"</i><br>
      • <i>"Scroll down/up" / "নিচে নামো"</i><br>
      • <i>"Click [name or number]"</i>
    </div>
    <div id="vox-feedback">Ready & Listening...</div>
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

    setFeedback(`🔢 ${index - 1} targets ready`, "#38bdf8");
  }

  function clearNumbers() {
    document.querySelectorAll(".vox-number-tag").forEach((t) => t.remove());
    clickableMap.clear();
  }

  // ৩. পেজ পড়ে শোনানো (Text-to-Speech)
  function readPageAloud() {
    window.speechSynthesis.cancel();
    const mainContent = document.querySelector("article, main") || document.body;
    const paragraphs = Array.from(mainContent.querySelectorAll("h1, h2, p"))
      .map((el) => el.innerText.trim())
      .filter((txt) => txt.length > 15)
      .slice(0, 15)
      .join(". ");

    const textToRead = paragraphs || document.body.innerText.slice(0, 1500);
    if (!textToRead) {
      setFeedback("⚠️ Nothing to read here", "#f87171");
      return;
    }

    const utterance = new SpeechSynthesisUtterance(textToRead);
    utterance.rate = 1.05;
    utterance.onstart = () => setFeedback("🔊 Reading aloud...", "#38bdf8");
    utterance.onend = () => setFeedback("✅ Done reading", "#a3e635");
    window.speechSynthesis.speak(utterance);
  }

  function stopReading() {
    window.speechSynthesis.cancel();
    setFeedback("🔇 Stopped reading", "#facc15");
  }

  // ৪. স্মার্ট ন্যাচারাল ল্যাঙ্গুয়েজ ও ইন্টেন্ট প্রসেসর (সব ধরনের কথা বুঝবে)
  function processSmartCommand(rawCmd, isFinal) {
    const cmd = rawCmd.trim().toLowerCase();
    const now = Date.now();

    // ডুপ্লিকেট ট্রিগার আটকাতে ৭০০ms কুলডাউন
    if (now - lastExecutedTime < 700) return false;

    // --- ইনস্ট্যান্ট অ্যাকশন (কথা শেষ হওয়ার আগেই কাজ করবে) ---
    if (cmd.includes("scroll down") || cmd.includes("go down") || cmd.includes("move down") || cmd.includes("niche")) {
      window.scrollBy({ top: 500, behavior: "smooth" });
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("scroll up") || cmd.includes("go up") || cmd.includes("move up") || cmd.includes("upore")) {
      window.scrollBy({ top: -500, behavior: "smooth" });
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("stop reading") || cmd.includes("stop speaking") || cmd.includes("quiet") || cmd.includes("thamo")) {
      stopReading();
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("read") || cmd.includes("poro") || cmd.includes("shonao")) {
      readPageAloud();
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("go back") || cmd.includes("previous page") || cmd.includes("pichone")) {
      window.history.back();
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("reload") || cmd.includes("refresh")) {
      location.reload();
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("show number") || cmd.includes("numbers") || cmd.includes("show link")) {
      showClickableNumbers();
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("hide number") || cmd.includes("clear")) {
      clearNumbers();
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("zoom in") || cmd.includes("boro koro")) {
      currentZoom += 15;
      document.body.style.zoom = `${currentZoom}%`;
      setFeedback(`🔎 Zoom: ${currentZoom}%`);
      lastExecutedTime = now;
      return true;
    }
    if (cmd.includes("zoom out") || cmd.includes("choto koro")) {
      currentZoom = Math.max(50, currentZoom - 15);
      document.body.style.zoom = `${currentZoom}%`;
      setFeedback(`🔎 Zoom: ${currentZoom}%`);
      lastExecutedTime = now;
      return true;
    }

    // --- যেসব কমান্ডে পুরো বাক্য শোনা জরুরি (যেমন: সার্চ, টাইপ বা ওপেন) ---
    if (!isFinal) return false;

    // ১) যেকোনো ওয়েবসাইট ওপেন করা ("Can you open youtube", "Open facebook please", "youtube kholo")
    if (cmd.includes("open ") || cmd.includes("go to ") || cmd.includes("visit ") || cmd.includes("kholo")) {
      let target = cmd
        .replace(/.*(open|go to|visit)\s+/, "")
        .replace(/\s*(please|now|tab|website|site|kholo).*/g, "")
        .trim();

      const shortcuts = {
        youtube: "https://www.youtube.com",
        google: "https://www.google.com",
        facebook: "https://www.facebook.com",
        github: "https://github.com",
        wikipedia: "https://www.wikipedia.org",
        gmail: "https://mail.google.com",
        chatgpt: "https://chatgpt.com",
        linkedin: "https://www.linkedin.com",
        instagram: "https://www.instagram.com"
      };

      let url = shortcuts[target];
      if (!url && target) {
        url = target.includes(".")
          ? (target.startsWith("http") ? target : `https://${target.replace(/\s+/g, "")}`)
          : `https://www.google.com/search?q=${encodeURIComponent(target)}`;
      }
      if (url) {
        setFeedback(`🌐 Opening ${target}...`, "#38bdf8");
        window.open(url, "_blank");
        lastExecutedTime = now;
        return true;
      }
    }

    // ২) যেকোনো কিছু গুগল বা ইউটিউবে সার্চ করা
    if (cmd.includes("search") || cmd.includes("google") || cmd.includes("find")) {
      const query = cmd
        .replace(/.*(search for|search|google|find)\s+/, "")
        .replace(/\s*(on google|on youtube|please).*/g, "")
        .trim();

      if (query) {
        const searchUrl = cmd.includes("youtube")
          ? `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
          : `https://www.google.com/search?q=${encodeURIComponent(query)}`;
        setFeedback(`🔍 Searching: "${query}"`, "#38bdf8");
        window.open(searchUrl, "_blank");
        lastExecutedTime = now;
        return true;
      }
    }

    // ৩) যেকোনো বক্সে টাইপ করা ("Type hello", "Write my name is...")
    if (cmd.startsWith("type ") || cmd.startsWith("write ") || cmd.startsWith("likho ")) {
      const textToType = rawCmd.replace(/^(type|write|likho)\s+/i, "").trim();
      let activeEl = document.activeElement;
      if (!activeEl || (activeEl.tagName !== "INPUT" && activeEl.tagName !== "TEXTAREA")) {
        activeEl = document.querySelector('input[type="text"], input[type="search"], input:not([type]), textarea');
      }
      if (activeEl) {
        activeEl.focus();
        activeEl.value = textToType;
        activeEl.dispatchEvent(new Event("input", { bubbles: true }));
        setFeedback(`✍️ Typed: "${textToType}"`, "#22c55e");
        lastExecutedTime = now;
        return true;
      }
    }

    // ৪) ক্লিক করা ("Click 2", "Press submit", বা সরাসরি বাটনের নাম বললেই ক্লিক হবে!)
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
      setTimeout(showClickableNumbers, 600);
      lastExecutedTime = now;
      return true;
    }

    // "Click" না বলেও সরাসরি পেজের কোনো বাটন বা লিংকের নাম বললে তা খুঁজে ক্লিক করবে!
    const cleanTarget = cmd.replace(/^(click|press|select|tap)\s+/, "").trim();
    if (cleanTarget.length >= 2) {
      const allClickables = Array.from(
        document.querySelectorAll('a, button, input[type="submit"], input[type="button"], [role="button"]')
      );
      const match = allClickables.find((el) => {
        const text = (el.innerText || el.value || el.getAttribute("aria-label") || "").toLowerCase();
        return text && text.includes(cleanTarget);
      });
      if (match) {
        match.focus();
        match.click();
        setFeedback(`✅ Clicked "${cleanTarget}"`, "#22c55e");
        lastExecutedTime = now;
        return true;
      }
    }

    // ৫) যদি উপরের কোনো কমান্ডের সাথে না মেলে, তবে সরাসরি গুগলে সার্চ করে উত্তর দেখাবে!
    if (cmd.split(" ").length >= 2) {
      setFeedback(`🤖 Searching web for: "${rawCmd.trim()}"`, "#38bdf8");
      window.open(`https://www.google.com/search?q=${encodeURIComponent(rawCmd.trim())}`, "_blank");
      lastExecutedTime = now;
      return true;
    }

    return false;
  }

  // ৫. আল্ট্রা-ফাস্ট রিয়েল-টাইম ভয়েস রিকগনিশন (interimResults = true)
  function startVoiceRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setFeedback("⚠️ Speech API not supported", "#f87171");
      return;
    }

    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true; // কথা বলার সাথে সাথেই লাইভ ধরবে!

    recognition.onresult = (event) => {
      const last = event.results.length - 1;
      const result = event.results[last];
      const transcript = result[0].transcript;
      const isFinal = result.isFinal;

      setFeedback(`🎙️ "${transcript.trim()}"`, isFinal ? "#22c55e" : "#facc15");
      processSmartCommand(transcript, isFinal);
    };

    recognition.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") {
        console.warn("VoxClick Voice:", e.error);
      }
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
      setFeedback("🟢 Turbo Mode Active!");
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
