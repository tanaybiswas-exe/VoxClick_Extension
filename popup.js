const btn = document.getElementById("toggleBtn");

function updateUI(enabled) {
  if (enabled) {
    btn.textContent = "Stop Global Hands-Free Mode";
    btn.className = "stop";
  } else {
    btn.textContent = "Start Universal Hands-Free Mode";
    btn.className = "start";
  }
}

chrome.storage.local.get(["voxEnabled"], (res) => {
  updateUI(Boolean(res.voxEnabled));
});

btn.addEventListener("click", () => {
  chrome.storage.local.get(["voxEnabled"], (res) => {
    const nextState = !res.voxEnabled;
    chrome.runtime.sendMessage({ type: "SET_GLOBAL_STATE", enabled: nextState }, () => {
      updateUI(nextState);
    });
  });
});
