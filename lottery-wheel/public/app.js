const form = document.querySelector("#joinForm");
const submitButton = document.querySelector("#submitButton");
const formMessage = document.querySelector("#formMessage");
const resultCard = document.querySelector("#resultCard");
const resultKicker = document.querySelector("#resultKicker");
const resultPrize = document.querySelector("#resultPrize");
const resultDesc = document.querySelector("#resultDesc");
const againButton = document.querySelector("#againButton");
const blindBox = document.querySelector(".blind-box");
const ruleButton = document.querySelector("#ruleButton");
const ruleModal = document.querySelector("#ruleModal");
const closeRuleButton = document.querySelector("#closeRuleButton");
const closedCard = document.querySelector("#closedCard");
let deviceFingerprint = "";

function setMessage(text, status = "") {
  formMessage.textContent = text;
  formMessage.dataset.status = status;
}

async function postJson(path, payload) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 0) {
    throw new Error(data.message || "请求失败，请稍后再试");
  }
  return data.data;
}

async function getJson(path) {
  const res = await fetch(path);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 0) {
    throw new Error(data.message || "请求失败，请稍后再试");
  }
  return data.data;
}

async function sha256(text) {
  if (!window.crypto?.subtle) return btoa(unescape(encodeURIComponent(text))).slice(0, 80);
  const buffer = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function buildFingerprint() {
  const canvas = document.createElement("canvas");
  canvas.width = 180;
  canvas.height = 42;
  const ctx = canvas.getContext("2d");
  ctx.textBaseline = "top";
  ctx.font = "16px Arial";
  ctx.fillStyle = "#1356d8";
  ctx.fillText("GoGo-H lottery", 8, 8);
  const parts = [
    navigator.userAgent,
    navigator.language,
    screen.width,
    screen.height,
    screen.colorDepth,
    new Date().getTimezoneOffset(),
    canvas.toDataURL(),
  ];
  return sha256(parts.join("|"));
}

async function loadActivityStatus() {
  try {
    const settings = await getJson("/api/settings");
    if (!settings.enabled) {
      form.hidden = true;
      closedCard.hidden = false;
      blindBox.classList.add("is-opened");
    }
  } catch (error) {
    setMessage("活动状态读取失败，请稍后重试", "error");
  }
}

function showResult(participant, alreadyParticipated) {
  const prizeName = participant?.prize_name || "活动奖品";
  resultKicker.textContent = alreadyParticipated ? "您已参与过活动" : "恭喜获得";
  resultPrize.textContent = prizeName;
  resultDesc.textContent = alreadyParticipated
    ? "该手机号已有抽奖记录，以下为原中奖结果。"
    : "中奖结果已保存，请等待客服核销发放。";
  resultCard.hidden = false;
  form.hidden = true;
  blindBox.classList.add("is-opened");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.querySelector("#nameInput").value.trim();
  const phone = document.querySelector("#phoneInput").value.trim();
  const address = document.querySelector("#addressInput").value.trim();

  if (!name || !phone || !address) {
    setMessage("请完整填写姓名、手机号和收货地址", "error");
    return;
  }

  submitButton.disabled = true;
  blindBox.classList.add("is-drawing");
  setMessage("正在开启专属盲盒...", "loading");

  try {
    const data = await postJson("/api/participate", { name, phone, address, deviceFingerprint });
    window.setTimeout(() => {
      showResult(data.participant, data.alreadyParticipated);
      setMessage(data.alreadyParticipated ? "您已参与过活动" : "抽奖完成", "success");
    }, data.alreadyParticipated ? 200 : 1350);
  } catch (error) {
    blindBox.classList.remove("is-drawing");
    submitButton.disabled = false;
    setMessage(error.message || "参与失败，请稍后再试", "error");
  }
});

againButton.addEventListener("click", () => {
  resultCard.hidden = true;
  form.hidden = false;
  blindBox.classList.remove("is-drawing", "is-opened");
  submitButton.disabled = false;
  setMessage("每个手机号仅限参与一次。");
});

ruleButton.addEventListener("click", () => {
  ruleModal.hidden = false;
});

closeRuleButton.addEventListener("click", () => {
  ruleModal.hidden = true;
});

ruleModal.addEventListener("click", (event) => {
  if (event.target === ruleModal) ruleModal.hidden = true;
});

buildFingerprint().then((value) => {
  deviceFingerprint = value;
});
loadActivityStatus();
