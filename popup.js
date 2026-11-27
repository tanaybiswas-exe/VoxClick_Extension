const btn = document.getElementById("toggleBtn");

function updateUI(isActive) {
  if (isActive) {
    btn.textContent = "Stop Hands-Free Mode";
    btn.classList.add("active");
  } else {
    btn.textContent = "Start Hands-Free Mode";
    btn.classList.remove("active");
  }
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  if (!tabs[0]) return;
  chrome.tabs.sendMessage(tabs[0].id, { action: "GET_STATUS" }, (res) => {
    if (res) updateUI(res.status);
  });
});

btn.addEventListener("click", () => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    chrome.tabs.sendMessage(tabs[0].id, { action: "TOGGLE_VOXCLICK" }, (res) => {
      if (res) updateUI(res.status);
    });
  });
});