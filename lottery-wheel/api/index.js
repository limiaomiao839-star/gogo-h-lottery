const crypto = require("node:crypto");

const DEFAULT_ADMIN_PASSWORD = "admin123";
const SHIPPED_STATUSES = new Set(["未发放", "已发放"]);
const DEFAULT_PRIZES = [
  { id: "jd_99", name: "99京豆", stock: 50, probability: 35, enabled: true },
  { id: "jd_199", name: "199京豆", stock: 30, probability: 20, enabled: true },
  { id: "coupon_200", name: "200元优惠券", stock: 20, probability: 15, enabled: true },
  { id: "coupon_500", name: "500元优惠券", stock: 10, probability: 8, enabled: true },
  { id: "battery", name: "原装电池一块", stock: 5, probability: 3, enabled: true },
  { id: "feedback_300", name: "体验反馈礼300元", stock: 6, probability: 5, enabled: true },
  { id: "gift_3000", name: "3000元大礼包", stock: 2, probability: 1, enabled: true },
  { id: "again", name: "再来一次", stock: 20, probability: 13, enabled: true },
];

function getEnv(name, fallback = "") {
  return process.env[name] || fallback;
}

function getSupabaseConfig() {
  const url = getEnv("SUPABASE_URL").replace(/\/$/, "");
  const key = getEnv("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !key) {
    throw new Error("缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY 环境变量");
  }

  return { url, key };
}

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function text(res, status, body, contentType = "text/plain; charset=utf-8") {
  res.statusCode = status;
  res.setHeader("Content-Type", contentType);
  res.end(body);
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "";
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return header.split(";").reduce((acc, item) => {
    const [key, ...valueParts] = item.trim().split("=");
    if (key) acc[key] = decodeURIComponent(valueParts.join("="));
    return acc;
  }, {});
}

function signSession(payload) {
  const secret = getEnv("ADMIN_SESSION_SECRET", getEnv("ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD));
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifySession(token) {
  if (!token || !token.includes(".")) return false;
  const [body, sig] = token.split(".");
  const secret = getEnv("ADMIN_SESSION_SECRET", getEnv("ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD));
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  if (Buffer.byteLength(sig) !== Buffer.byteLength(expected)) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return payload.role === "admin" && Number(payload.exp || 0) > Date.now();
  } catch (error) {
    return false;
  }
}

function requireAdmin(req, res) {
  const cookies = parseCookies(req);
  if (verifySession(cookies.gogo_admin_session)) return true;
  json(res, 401, { code: 401, message: "请先登录后台" });
  return false;
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body || "{}");
    } catch (error) {
      throw new Error("请求内容不是合法JSON");
    }
  }

  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("请求内容过大"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(new Error("请求内容不是合法JSON"));
      }
    });
  });
}

async function supabase(path, options = {}) {
  const { url, key } = getSupabaseConfig();
  const endpoint = `${url}/rest/v1/${path}`;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: options.prefer || "return=representation",
    ...(options.headers || {}),
  };

  const response = await fetch(endpoint, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const raw = await response.text();
  const data = raw ? JSON.parse(raw) : null;

  if (!response.ok) {
    const message = data?.message || data?.hint || `Supabase请求失败：${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.detail = data;
    throw error;
  }

  return data;
}

function normalizePhone(phone) {
  return String(phone || "").replace(/\s+/g, "");
}

function sanitizeSearch(search) {
  return String(search || "").replace(/[,%]/g, "").trim();
}

function csvEscape(value) {
  const textValue = String(value ?? "");
  if (/[",\n]/.test(textValue)) {
    return `"${textValue.replace(/"/g, '""')}"`;
  }
  return textValue;
}

async function participate(req, res) {
  const body = await readBody(req);
  const name = String(body.name || "").trim();
  const phone = normalizePhone(body.phone);
  const address = String(body.address || "").trim();
  const deviceFingerprint = String(body.deviceFingerprint || "").trim().slice(0, 160);

  if (!name) {
    json(res, 400, { code: 400, message: "请填写姓名" });
    return;
  }

  if (!/^1[3-9][0-9]{9}$/.test(phone)) {
    json(res, 400, { code: 400, message: "请填写正确的手机号" });
    return;
  }

  if (address.length < 4) {
    json(res, 400, { code: 400, message: "请填写完整收货地址" });
    return;
  }

  try {
    const result = await supabase("rpc/lottery_participate", {
      method: "POST",
      body: {
        p_name: name,
        p_phone: phone,
        p_address: address,
        p_ip: getClientIp(req),
        p_user_agent: req.headers["user-agent"] || "",
        p_device_fingerprint: deviceFingerprint,
      },
    });
    json(res, 200, { code: 0, data: result });
  } catch (error) {
    const messageMap = {
      NAME_REQUIRED: "请填写姓名",
      PHONE_INVALID: "请填写正确的手机号",
      ADDRESS_REQUIRED: "请填写完整收货地址",
      NO_PRIZE_AVAILABLE: "奖品库存不足，请联系客服处理",
      NO_PRIZE_SELECTED: "暂时无法抽奖，请稍后再试",
      PRIZE_UNAVAILABLE: "指定奖品库存不足或未启用",
      ACTIVITY_CLOSED: "活动已结束",
      DEVICE_24H_LIMIT: "同一设备24小时内仅可参与一次",
      IP_RATE_LIMIT: "提交过于频繁，请稍后再试",
      NEED_DESIGNATED_PRIZE: "该手机号尚未配置指定奖品，请联系活动方",
    };
    json(res, error.status || 500, {
      code: error.status || 500,
      message: messageMap[error.message] || error.message || "参与失败，请稍后再试",
    });
  }
}

async function adminLogin(req, res) {
  const body = await readBody(req);
  const password = String(body.password || "");
  const expected = getEnv("ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD);

  if (password !== expected) {
    json(res, 401, { code: 401, message: "后台密码错误" });
    return;
  }

  const token = signSession({
    role: "admin",
    exp: Date.now() + 1000 * 60 * 60 * 12,
  });

  res.setHeader(
    "Set-Cookie",
    `gogo_admin_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`,
  );
  json(res, 200, { code: 0, message: "登录成功" });
}

async function adminMe(req, res) {
  if (!requireAdmin(req, res)) return;
  json(res, 200, { code: 0, data: { role: "admin" } });
}

async function listParticipants(req, res, url) {
  if (!requireAdmin(req, res)) return;
  const search = sanitizeSearch(url.searchParams.get("search"));
  let query =
    "participants?select=id,name,phone,address,ip,user_agent,device_fingerprint,created_at,prize_name,shipped_status&order=created_at.desc&limit=500";

  if (search) {
    query += `&or=(phone.ilike.*${encodeURIComponent(search)}*,name.ilike.*${encodeURIComponent(search)}*)`;
  }

  const rows = await supabase(query, { headers: { Prefer: "" } });
  json(res, 200, { code: 0, data: rows });
}

async function exportParticipants(req, res, url) {
  if (!requireAdmin(req, res)) return;
  const search = sanitizeSearch(url.searchParams.get("search"));
  let query = "participants?select=name,phone,address,prize_name,created_at,shipped_status&order=created_at.desc&limit=5000";

  if (search) {
    query += `&or=(phone.ilike.*${encodeURIComponent(search)}*,name.ilike.*${encodeURIComponent(search)}*)`;
  }

  const rows = await supabase(query, { headers: { Prefer: "" } });
  const header = ["姓名", "手机号", "地址", "中奖奖品", "中奖时间", "发货状态"];
  const lines = [
    header.join(","),
    ...rows.map((row) =>
      [row.name, row.phone, row.address, row.prize_name, row.created_at, row.shipped_status].map(csvEscape).join(","),
    ),
  ];

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=gogo-lottery-participants.csv");
  res.end(`\ufeff${lines.join("\n")}`);
}

async function updateParticipantStatus(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readBody(req);
  const id = String(body.id || "");
  const shippedStatus = String(body.shipped_status || "");

  if (!id || !SHIPPED_STATUSES.has(shippedStatus)) {
    json(res, 400, { code: 400, message: "发奖状态参数不正确" });
    return;
  }

  const rows = await supabase(`participants?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { shipped_status: shippedStatus },
  });
  json(res, 200, { code: 0, data: rows?.[0] || null });
}

async function listPrizes(req, res) {
  if (!requireAdmin(req, res)) return;
  const rows = await supabase("prizes?select=id,name,stock,probability,enabled,updated_at&order=created_at.asc", {
    headers: { Prefer: "" },
  });
  json(res, 200, { code: 0, data: rows });
}

async function updatePrize(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readBody(req);
  const id = String(body.id || "");
  const stock = Number(body.stock);
  const probability = Number(body.probability);
  const enabled = Boolean(body.enabled);

  if (!id || !Number.isFinite(stock) || stock < 0 || !Number.isFinite(probability) || probability < 0) {
    json(res, 400, { code: 400, message: "奖品库存或概率不正确" });
    return;
  }

  const rows = await supabase(`prizes?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: {
      stock: Math.floor(stock),
      probability,
      enabled,
    },
  });
  json(res, 200, { code: 0, data: rows?.[0] || null });
}

async function getSettings(req, res) {
  if (!requireAdmin(req, res)) return;
  const rows = await supabase("activity_settings?id=eq.main&select=id,enabled,draw_mode,updated_at", {
    headers: { Prefer: "" },
  });
  json(res, 200, { code: 0, data: rows?.[0] || { enabled: true, draw_mode: "auto" } });
}

async function updateSettings(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readBody(req);
  const drawMode = String(body.draw_mode || "auto");

  if (!["auto", "designated"].includes(drawMode)) {
    json(res, 400, { code: 400, message: "开奖模式不正确" });
    return;
  }

  const rows = await supabase("activity_settings?id=eq.main", {
    method: "PATCH",
    body: {
      enabled: Boolean(body.enabled),
      draw_mode: drawMode,
    },
  });
  json(res, 200, { code: 0, data: rows?.[0] || null });
}

async function publicSettings(req, res) {
  const rows = await supabase("activity_settings?id=eq.main&select=enabled", {
    headers: { Prefer: "" },
  });
  json(res, 200, { code: 0, data: { enabled: rows?.[0]?.enabled !== false } });
}

async function stats(req, res) {
  if (!requireAdmin(req, res)) return;
  const [participants, prizes] = await Promise.all([
    supabase(
      "participants?select=id,name,phone,ip,user_agent,device_fingerprint,created_at,prize_name,shipped_status&order=created_at.desc&limit=10000",
      { headers: { Prefer: "" } },
    ),
    supabase("prizes?select=id,name,stock,probability,enabled&order=created_at.asc", { headers: { Prefer: "" } }),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const issuedByPrize = prizes.map((prize) => ({
    id: prize.id,
    name: prize.name,
    stock: prize.stock,
    issued: participants.filter((item) => String(item.prize_name || "").includes(prize.name)).length,
  }));

  json(res, 200, {
    code: 0,
    data: {
      totalParticipants: participants.length,
      totalWinners: participants.filter((item) => item.prize_name).length,
      todayParticipants: participants.filter((item) => String(item.created_at || "").startsWith(today)).length,
      todayWinners: participants.filter((item) => String(item.created_at || "").startsWith(today) && item.prize_name).length,
      prizeStats: issuedByPrize,
    },
  });
}

async function listDesignated(req, res) {
  if (!requireAdmin(req, res)) return;
  const rows = await supabase(
    "designated_prizes?select=id,phone,prize_id,note,created_at,prizes(name)&order=created_at.desc&limit=500",
    { headers: { Prefer: "" } },
  );
  json(res, 200, { code: 0, data: rows });
}

async function saveDesignated(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readBody(req);
  const phone = normalizePhone(body.phone);
  const prizeId = String(body.prize_id || "");

  if (!/^1[3-9][0-9]{9}$/.test(phone) || !prizeId) {
    json(res, 400, { code: 400, message: "请填写正确手机号和指定奖品" });
    return;
  }

  const rows = await supabase("designated_prizes?on_conflict=phone", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=representation",
    body: {
      phone,
      prize_id: prizeId,
      note: String(body.note || "").trim(),
    },
  });
  json(res, 200, { code: 0, data: rows?.[0] || null });
}

async function deleteDesignated(req, res, url) {
  if (!requireAdmin(req, res)) return;
  const id = String(url.searchParams.get("id") || "");
  if (!id) {
    json(res, 400, { code: 400, message: "缺少指定记录ID" });
    return;
  }
  await supabase(`designated_prizes?id=eq.${encodeURIComponent(id)}`, {
    method: "DELETE",
    prefer: "return=minimal",
  });
  json(res, 200, { code: 0, data: true });
}

async function resetData(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readBody(req);
  const type = String(body.type || "");

  if (type === "participants" || type === "all") {
    await supabase("participants?id=not.is.null", {
      method: "DELETE",
      prefer: "return=minimal",
    });
  }

  if (type === "designated" || type === "all") {
    await supabase("designated_prizes?id=not.is.null", {
      method: "DELETE",
      prefer: "return=minimal",
    });
  }

  if (type === "prizes" || type === "all") {
    for (const prize of DEFAULT_PRIZES) {
      await supabase(`prizes?id=eq.${encodeURIComponent(prize.id)}`, {
        method: "PATCH",
        body: {
          stock: prize.stock,
          probability: prize.probability,
          enabled: prize.enabled,
        },
      });
    }
  }

  if (!["participants", "designated", "prizes", "all"].includes(type)) {
    json(res, 400, { code: 400, message: "重置类型不正确" });
    return;
  }

  json(res, 200, { code: 0, data: true });
}

async function handle(req, res) {
  const url = new URL(req.url, `https://${req.headers.host || "localhost"}`);
  const pathname = url.pathname.replace(/^\/api/, "") || "/";

  try {
    if (req.method === "POST" && pathname === "/participate") return participate(req, res);
    if (req.method === "GET" && pathname === "/settings") return publicSettings(req, res);
    if (req.method === "POST" && pathname === "/admin/login") return adminLogin(req, res);
    if (req.method === "GET" && pathname === "/admin/me") return adminMe(req, res);
    if (req.method === "GET" && pathname === "/admin/stats") return stats(req, res);
    if (req.method === "GET" && pathname === "/admin/settings") return getSettings(req, res);
    if (req.method === "PATCH" && pathname === "/admin/settings") return updateSettings(req, res);
    if (req.method === "GET" && pathname === "/admin/participants") return listParticipants(req, res, url);
    if (req.method === "GET" && pathname === "/admin/export") return exportParticipants(req, res, url);
    if (req.method === "PATCH" && pathname === "/admin/participant-status") return updateParticipantStatus(req, res);
    if (req.method === "GET" && pathname === "/admin/prizes") return listPrizes(req, res);
    if (req.method === "PATCH" && pathname === "/admin/prizes") return updatePrize(req, res);
    if (req.method === "GET" && pathname === "/admin/designated") return listDesignated(req, res);
    if (req.method === "POST" && pathname === "/admin/designated") return saveDesignated(req, res);
    if (req.method === "DELETE" && pathname === "/admin/designated") return deleteDesignated(req, res, url);
    if (req.method === "POST" && pathname === "/admin/reset") return resetData(req, res);

    json(res, 404, { code: 404, message: "接口不存在" });
  } catch (error) {
    json(res, error.status || 500, {
      code: error.status || 500,
      message: error.message || "服务器异常",
    });
  }
}

module.exports = handle;
module.exports.handle = handle;
