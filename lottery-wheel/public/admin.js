const loginPanel = document.querySelector("#loginPanel");
const adminPanel = document.querySelector("#adminPanel");
const passwordInput = document.querySelector("#passwordInput");
const loginButton = document.querySelector("#loginButton");
const loginMessage = document.querySelector("#loginMessage");
const searchInput = document.querySelector("#searchInput");
const searchButton = document.querySelector("#searchButton");
const exportLink = document.querySelector("#exportLink");
const statsMount = document.querySelector("#statsMount");
const participantsMount = document.querySelector("#participantsMount");
const prizesMount = document.querySelector("#prizesMount");
const refreshPrizesButton = document.querySelector("#refreshPrizesButton");
const activityEnabledSelect = document.querySelector("#activityEnabledSelect");
const drawModeSelect = document.querySelector("#drawModeSelect");
const saveSettingsButton = document.querySelector("#saveSettingsButton");
const designatedPhoneInput = document.querySelector("#designatedPhoneInput");
const designatedPrizeSelect = document.querySelector("#designatedPrizeSelect");
const designatedNoteInput = document.querySelector("#designatedNoteInput");
const saveDesignatedButton = document.querySelector("#saveDesignatedButton");
const refreshDesignatedButton = document.querySelector("#refreshDesignatedButton");
const designatedMount = document.querySelector("#designatedMount");

async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    credentials: "include",
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 0) {
    throw new Error(data.message || "请求失败");
  }
  return data.data;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

async function login() {
  loginButton.disabled = true;
  loginMessage.textContent = "正在登录...";
  try {
    await request("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password: passwordInput.value }),
    });
    loginPanel.hidden = true;
    adminPanel.hidden = false;
    await loadDashboard();
  } catch (error) {
    loginMessage.textContent = error.message;
  } finally {
    loginButton.disabled = false;
  }
}

async function checkLogin() {
  try {
    await request("/api/admin/me");
    loginPanel.hidden = true;
    adminPanel.hidden = false;
    await loadDashboard();
  } catch (error) {
    loginPanel.hidden = false;
    adminPanel.hidden = true;
  }
}

async function loadDashboard() {
  await Promise.all([loadSettings(), loadStats(), loadParticipants(), loadPrizes(), loadDesignated()]);
}

async function loadSettings() {
  const settings = await request("/api/admin/settings");
  activityEnabledSelect.value = String(settings.enabled !== false);
  drawModeSelect.value = settings.draw_mode || "auto";
}

async function saveSettings() {
  await request("/api/admin/settings", {
    method: "PATCH",
    body: JSON.stringify({
      enabled: activityEnabledSelect.value === "true",
      draw_mode: drawModeSelect.value,
    }),
  });
  await loadSettings();
}

async function loadStats() {
  const stats = await request("/api/admin/stats");
  statsMount.innerHTML = `
    <div class="stat-card"><span>总参与人数</span><strong>${stats.totalParticipants}</strong></div>
    <div class="stat-card"><span>总中奖人数</span><strong>${stats.totalWinners}</strong></div>
    <div class="stat-card"><span>今日参与人数</span><strong>${stats.todayParticipants}</strong></div>
    <div class="stat-card"><span>今日中奖人数</span><strong>${stats.todayWinners}</strong></div>
    ${stats.prizeStats
      .map(
        (item) => `
          <div class="stat-card small">
            <span>${escapeHtml(item.name)}</span>
            <strong>库存 ${item.stock}</strong>
            <em>已发 ${item.issued}</em>
          </div>
        `,
      )
      .join("")}
  `;
}

async function loadParticipants() {
  const search = searchInput.value.trim();
  exportLink.href = `/api/admin/export${search ? `?search=${encodeURIComponent(search)}` : ""}`;
  participantsMount.innerHTML = '<div class="empty">正在加载...</div>';
  const rows = await request(`/api/admin/participants${search ? `?search=${encodeURIComponent(search)}` : ""}`);

  if (!rows.length) {
    participantsMount.innerHTML = '<div class="empty">暂无参与记录</div>';
    return;
  }

  participantsMount.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>姓名</th>
          <th>手机号</th>
          <th>收货地址</th>
          <th>IP</th>
          <th>UserAgent</th>
          <th>设备指纹</th>
          <th>抽奖时间</th>
          <th>中奖奖品</th>
          <th>发奖状态</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                <td>${escapeHtml(row.name)}</td>
                <td>${escapeHtml(row.phone)}</td>
                <td>${escapeHtml(row.address)}</td>
                <td>${escapeHtml(row.ip)}</td>
                <td class="ua-cell">${escapeHtml(row.user_agent)}</td>
                <td class="fingerprint-cell">${escapeHtml(row.device_fingerprint)}</td>
                <td>${formatTime(row.created_at)}</td>
                <td>${escapeHtml(row.prize_name)}</td>
                <td>
                  <select data-participant-id="${row.id}" class="status-select">
                    <option value="未发放" ${row.shipped_status === "未发放" ? "selected" : ""}>未发放</option>
                    <option value="已发放" ${row.shipped_status === "已发放" ? "selected" : ""}>已发放</option>
                  </select>
                </td>
              </tr>
            `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

async function updateStatus(select) {
  select.disabled = true;
  try {
    await request("/api/admin/participant-status", {
      method: "PATCH",
      body: JSON.stringify({
        id: select.dataset.participantId,
        shipped_status: select.value,
      }),
    });
  } catch (error) {
    window.alert(error.message);
  } finally {
    select.disabled = false;
  }
}

async function loadPrizes() {
  prizesMount.innerHTML = '<div class="empty">正在加载...</div>';
  const rows = await request("/api/admin/prizes");

  prizesMount.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>奖品</th>
          <th>库存</th>
          <th>概率权重</th>
          <th>启用</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                <td>${escapeHtml(row.name)}</td>
                <td><input class="mini-input" data-field="stock" data-prize-id="${row.id}" value="${row.stock}" /></td>
                <td><input class="mini-input" data-field="probability" data-prize-id="${row.id}" value="${row.probability}" /></td>
                <td><input type="checkbox" data-field="enabled" data-prize-id="${row.id}" ${row.enabled ? "checked" : ""} /></td>
                <td><button class="save-prize-button" data-prize-id="${row.id}" type="button">保存</button></td>
              </tr>
            `,
          )
          .join("")}
      </tbody>
    </table>
  `;

  designatedPrizeSelect.innerHTML = rows
    .map((row) => `<option value="${row.id}">${escapeHtml(row.name)}</option>`)
    .join("");
}

async function savePrize(id) {
  const stockInput = prizesMount.querySelector(`[data-prize-id="${id}"][data-field="stock"]`);
  const probabilityInput = prizesMount.querySelector(`[data-prize-id="${id}"][data-field="probability"]`);
  const enabledInput = prizesMount.querySelector(`[data-prize-id="${id}"][data-field="enabled"]`);

  await request("/api/admin/prizes", {
    method: "PATCH",
    body: JSON.stringify({
      id,
      stock: Number(stockInput.value),
      probability: Number(probabilityInput.value),
      enabled: enabledInput.checked,
    }),
  });
  await loadPrizes();
  await loadStats();
}

async function loadDesignated() {
  designatedMount.innerHTML = '<div class="empty">正在加载...</div>';
  const rows = await request("/api/admin/designated");
  if (!rows.length) {
    designatedMount.innerHTML = '<div class="empty">暂无指定开奖名单</div>';
    return;
  }

  designatedMount.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>手机号</th>
          <th>指定奖品</th>
          <th>备注</th>
          <th>创建时间</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                <td>${escapeHtml(row.phone)}</td>
                <td>${escapeHtml(row.prizes?.name || row.prize_id)}</td>
                <td>${escapeHtml(row.note)}</td>
                <td>${formatTime(row.created_at)}</td>
                <td><button class="delete-designated-button" data-id="${row.id}" type="button">删除</button></td>
              </tr>
            `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

async function saveDesignated() {
  await request("/api/admin/designated", {
    method: "POST",
    body: JSON.stringify({
      phone: designatedPhoneInput.value,
      prize_id: designatedPrizeSelect.value,
      note: designatedNoteInput.value,
    }),
  });
  designatedPhoneInput.value = "";
  designatedNoteInput.value = "";
  await loadDesignated();
}

async function deleteDesignated(id) {
  await request(`/api/admin/designated?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await loadDesignated();
}

async function resetData(type) {
  const labelMap = {
    participants: "删除测试数据并重置中奖记录",
    prizes: "恢复奖品库存",
    designated: "清空指定开奖名单",
    all: "全部重置",
  };

  if (!window.confirm(`确认要${labelMap[type]}吗？此操作不可撤销。`)) return;

  await request("/api/admin/reset", {
    method: "POST",
    body: JSON.stringify({ type }),
  });
  await loadDashboard();
}

loginButton.addEventListener("click", login);
passwordInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") login();
});
searchButton.addEventListener("click", loadParticipants);
searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") loadParticipants();
});
refreshPrizesButton.addEventListener("click", loadPrizes);
saveSettingsButton.addEventListener("click", () => {
  saveSettings().catch((error) => window.alert(error.message));
});
saveDesignatedButton.addEventListener("click", () => {
  saveDesignated().catch((error) => window.alert(error.message));
});
refreshDesignatedButton.addEventListener("click", loadDesignated);

participantsMount.addEventListener("change", (event) => {
  if (event.target.matches(".status-select")) updateStatus(event.target);
});

prizesMount.addEventListener("click", (event) => {
  if (event.target.matches(".save-prize-button")) {
    savePrize(event.target.dataset.prizeId).catch((error) => window.alert(error.message));
  }
});

designatedMount.addEventListener("click", (event) => {
  if (event.target.matches(".delete-designated-button")) {
    deleteDesignated(event.target.dataset.id).catch((error) => window.alert(error.message));
  }
});

document.addEventListener("click", (event) => {
  if (event.target.matches("[data-reset-type]")) {
    resetData(event.target.dataset.resetType).catch((error) => window.alert(error.message));
  }
});

checkLogin();
