/**
 * 京东 App 抓参 → JDOOK 的 JD_COOKIE / JD_WSCK / WEBJD_COOKIE / unionId
 *
 * Quantumult X（圈 X）版本：由 jd_cookie_upload.js 改写，逻辑一致，API 做了适配：
 *   $task.fetch（替代 $httpClient）、$prefs（替代 $persistentStore）、$notify（替代 $notification）
 * 配置写在下面三行常量里（QX 没有模块编辑参数机制），改完保存即可。
 * 配合 jd_cookie_upload_qx.conf 里的 [rewrite_local] 两行与 [MITM] hostname 使用。
 */

// ===== 只改这三行：填成你自己的面板参数 =====
var PANEL_URL = "YOUR_PANEL_URL";       // 如 http://192.168.1.10:5700（不带 /api，不带结尾斜杠）
var APP_KEY = "YOUR_APP_KEY";           // 面板 Open API 应用的 App Key
var APP_SECRET = "YOUR_APP_SECRET";     // 面板 Open API 应用的 App Secret
// ===========================================

// ------------------------- Quantumult X 兼容层 -------------------------
(function () {
  var G = (typeof globalThis !== "undefined") ? globalThis : this;
  if (!G.$httpClient) {
    function qxFetch(method, opts, cb) {
      var o = { url: opts.url, method: method, headers: opts.headers || {} };
      if (opts.body !== undefined && opts.body !== null) o.body = String(opts.body);
      $task.fetch(o).then(function (resp) {
        var status = (resp && (resp.statusCode !== undefined ? resp.statusCode : resp.status)) || 0;
        cb(null, { status: status, statusCode: status, headers: (resp && resp.headers) || {} }, (resp && resp.body !== undefined) ? resp.body : "");
      }, function (err) {
        var msg = (err && (err.error || err.message)) ? (err.error || err.message) : String(err);
        cb({ error: msg });
      });
    }
    G.$httpClient = {
      get: function (opts, cb) { qxFetch("GET", opts, cb); },
      post: function (opts, cb) { qxFetch("POST", opts, cb); },
      put: function (opts, cb) { qxFetch("PUT", opts, cb); }
    };
  }
  if (!G.$persistentStore) {
    G.$persistentStore = {
      read: function (k) { try { return $prefs.valueForKey(k); } catch (e) { return null; } },
      write: function (v, k) { try { return $prefs.setValueForKey(String(v), k); } catch (e) { return false; } }
    };
  }
  if (!G.$notification) {
    G.$notification = { post: function (t, s, b) { try { $notify(String(t || ""), String(s || ""), String(b || "")); } catch (e) {} } };
  }
})();


var STORE_DRAFTS = "jd_jdook_drafts_v1";
var STORE_NOTIFIED = "jd_jdook_notified_v1";
var STORE_LATEST = "jd_jdook_cookie_latest";
var DRAFT_LIMIT = 10;

var STORE_UPLOADED = "jd_jdook_uploaded_v1";
var STORE_LAST_TRY = "jd_jdook_upload_last_try_v1";
var STORE_WS_UPLOADED = "jd_jdook_wskey_uploaded_v1";
var STORE_WS_LAST_TRY = "jd_jdook_wskey_upload_last_try_v1";
var STORE_WEB_UPLOADED = "jd_jdook_web_uploaded_v1";
var STORE_WEB_LAST_TRY = "jd_jdook_web_upload_last_try_v1";
var STORE_LAST_PIN = "jd_jdook_last_pin_v1";
var STORE_LOCK = "jd_cookie_upload_lock_v1";
var UPLOAD_RETRY_MS = 60000;
var UPLOAD_LOCK_MS = 25000;
var HTTP_TIMEOUT_SEC = 15;

var RE_UUID = /^(?:[0-9a-fA-F]{32,40}|\d{8,24}-\d{8,24}|[A-Za-z0-9+/]{20,28}={0,2})$/;
// JDOOK README：iPhone 的 uuid 必填，32–40 位十六进制。抓 JD_COOKIE 的 uuid 只认这个严格格式
var RE_UUID_STRICT = /^[0-9a-fA-F]{32,40}$/;
var RE_D_BRAND = /^[A-Za-z0-9 ._-]{2,20}$/;
var RE_D_MODEL = /^[A-Za-z0-9 .,_-]{2,24}$/;
var RE_OS = /^\d+(?:\.\d+){0,2}$/;
var RE_BUILD = /^\d{4,8}$/;
var RE_CLIENT = /^\d+(?:\.\d+){1,3}$/;
var RE_AREA = /^\d{1,4}(?:_\d{1,7}){2,3}$/;
var RE_COORD = /^-?\d{1,3}\.\d+$/;
var RE_SCREEN = /^\d{2,5}[*x]\d{2,5}$/;
var RE_UNION = /^o[A-Za-z0-9_-]{10,40}$/;
var RE_PARTNER = /^[A-Za-z0-9._-]{1,32}$/;

var REQUIRED = [
  "pt_key", "pt_pin", "user_agent", "uuid", "eid_token",
  "d_brand", "d_model", "os_version", "build", "client_version"
];

// ------------------------- 基础工具 -------------------------

function log(msg) {
  try { console.log("[JDOOK] " + msg); } catch (e) {}
}

function storeGet(key) {
  try {
    var v = $persistentStore.read(key);
    return (v === null || v === undefined) ? "" : String(v);
  } catch (e) {
    return "";
  }
}

function storeSet(key, value) {
  try { $persistentStore.write(String(value), key); } catch (e) {}
}

function readJSON(key) {
  try {
    var raw = storeGet(key);
    if (!raw) return {};
    var v = JSON.parse(raw);
    return (v && typeof v === "object") ? v : {};
  } catch (e) {
    return {};
  }
}

function writeJSON(key, value) {
  try { storeSet(key, JSON.stringify(value)); } catch (e) {}
}

function notify(title, subtitle, body) {
  try {
    $notification.post(String(title || ""), String(subtitle || ""), String(body || ""));
  } catch (e) {}
}

function cfg() {
  var base = PANEL_URL;
  var id = APP_KEY;
  var secret = APP_SECRET;
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg) {
      var a = null;
      if (typeof arg === "string") {
        var t = arg.trim();
        if (t.charAt(0) === "{") {
          a = JSON.parse(t);
        } else {
          // 小火箭 argument=QL_BASE=...&QL_CLIENT_ID=...&QL_CLIENT_SECRET=...
          a = {};
          t.split(/[&;]/).forEach(function (part) {
            var i = part.indexOf("=");
            if (i <= 0) return;
            var k = part.slice(0, i).trim();
            var v = part.slice(i + 1).trim();
            try { v = decodeURIComponent(v); } catch (e) {}
            if (k) a[k] = v;
          });
        }
      } else if (typeof arg === "object") {
        a = arg;
      }
      if (a && typeof a === "object") {
        if (a.QL_BASE) base = a.QL_BASE;
        if (a.QL_CLIENT_ID) id = a.QL_CLIENT_ID;
        if (a.QL_CLIENT_SECRET) secret = a.QL_CLIENT_SECRET;
      }
    }
  } catch (e) {}
  var b = String(base || "").trim().replace(/\/+$/, "");
  var i = String(id || "").trim();
  var s = String(secret || "").trim();
  if (!/^https?:\/\//i.test(b) || !i || !s) return { base: "", id: "", secret: "" };
  return {
    base: b,
    id: i,
    secret: s
  };
}

// 面板参数没配好时，30 分钟内只提示一次，避免刷屏
var STORE_CFG_WARN = "jd_cookie_upload_cfg_warn_v1";
function warnConfigOnce() {
  var now = Date.now();
  var last = parseInt(storeGet(STORE_CFG_WARN), 10) || 0;
  if (now - last < 1800000) return;
  storeSet(STORE_CFG_WARN, now);
  var rawInfo = "";
  try {
    var a = (typeof $argument !== "undefined") ? $argument : undefined;
    var s = (a === undefined) ? "undefined" : (typeof a === "string" ? a : JSON.stringify(a));
    s = String(s).replace(/QL_CLIENT_SECRET=[^&;\s]*/g, "QL_CLIENT_SECRET=***");
    if (s.length > 180) s = s.slice(0, 180) + "...";
    rawInfo = " | $argument(" + (typeof a) + ")=" + s;
  } catch (e) {}
  log("未配置面板参数：请点开本模块 → 编辑参数，填写 面板地址 / AppKey / AppSecret 三项" + rawInfo);
  notify("JDOOK 配置未生效", "模块参数没正确传进脚本", "请检查模块「编辑参数」或文本里的 argument" + rawInfo);
}

// 短期锁：同一时刻只允许一个脚本上下文发上传请求，拿不到锁就直接跳过
function acquireLock() {
  var now = Date.now();
  var until = parseInt(storeGet(STORE_LOCK), 10) || 0;
  if (until > now) return false;
  storeSet(STORE_LOCK, now + UPLOAD_LOCK_MS);
  return true;
}

function releaseLock() {
  storeSet(STORE_LOCK, "0");
}

// 记住最近一次带 pt_pin 的账号；wskey-only 请求（pin_hash/whwswswws）没有明文 pin 时沿用这个账号。
function rememberPin(pin) {
  try {
    pin = String(pin || "").trim();
    if (pin) storeSet(STORE_LAST_PIN, pin);
  } catch (e) {}
}

function readLastPin() {
  var pin = "";
  try { pin = storeGet(STORE_LAST_PIN).trim(); } catch (e) {}
  if (pin) return pin;
  try {
    var latest = storeGet(STORE_LATEST);
    var m = /(?:^|[;&\s])pt_pin=([^;&\s]+)/.exec(latest);
    if (m) {
      pin = decodeCookieValue(m[1]).trim();
      if (pin) return pin;
    }
  } catch (e) {}
  return "";
}

function headerValue(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    try {
      var v = headers.get(name);
      return (v == null) ? "" : String(v);
    } catch (e) {}
  }
  if (typeof headers === "object") {
    var want = String(name).toLowerCase();
    var keys = Object.keys(headers);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === want) {
        var hv = headers[keys[i]];
        if (Array.isArray(hv)) return hv.join(", ");
        return (hv == null) ? "" : String(hv);
      }
    }
  }
  return "";
}

function safeDecode(s) {
  var t = String(s == null ? "" : s).replace(/\+/g, "%20");
  try { return decodeURIComponent(t); } catch (e) { return t; }
}

function decodeCookieValue(s) {
  var t = String(s == null ? "" : s).trim();
  if (t.length >= 2 && t.charAt(0) === '"' && t.charAt(t.length - 1) === '"') t = t.slice(1, -1);
  try { return decodeURIComponent(t); } catch (e) { return t; }
}

function parseCookie(cookie) {
  var out = {};
  String(cookie || "").split(";").forEach(function (part) {
    var idx = part.indexOf("=");
    if (idx <= 0) return;
    var k = part.slice(0, idx).trim();
    if (!k) return;
    out[k] = part.slice(idx + 1).trim();
  });
  return out;
}

function getCookieCI(cookies, name) {
  var want = String(name).toLowerCase();
  var keys = Object.keys(cookies);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === want) return cookies[keys[i]];
  }
  return "";
}

function formPairs(text) {
  var out = {};
  String(text || "").split("&").forEach(function (pair) {
    if (!pair) return;
    var idx = pair.indexOf("=");
    var k = idx < 0 ? safeDecode(pair) : safeDecode(pair.slice(0, idx));
    var v = idx < 0 ? "" : safeDecode(pair.slice(idx + 1));
    if (k && !Object.prototype.hasOwnProperty.call(out, k)) out[k] = v;
  });
  return out;
}

function collectObject(out, obj, depth) {
  if (!obj || typeof obj !== "object" || depth > 4) return;
  if (Array.isArray(obj)) {
    obj.forEach(function (item) {
      if (item && typeof item === "object") collectObject(out, item, depth + 1);
    });
    return;
  }
  Object.keys(obj).forEach(function (k) {
    var v = obj[k];
    if (v == null) return;
    if (typeof v === "object") {
      collectObject(out, v, depth + 1);
    } else if (typeof v === "string") {
      var sv = v.trim();
      if (sv && (sv.charAt(0) === "{" || sv.charAt(0) === "[") && depth < 4) {
        try { collectObject(out, JSON.parse(sv), depth + 1); } catch (e) {
          if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = String(v);
        }
      } else if (sv.indexOf("=") >= 0 && sv.indexOf("&") >= 0 && depth < 4) {
        parseParamTextInto(out, sv, depth + 1);
      } else if (!Object.prototype.hasOwnProperty.call(out, k)) {
        out[k] = String(v);
      }
    } else if (!Object.prototype.hasOwnProperty.call(out, k)) {
      out[k] = String(v);
    }
  });
}

function parseParamTextInto(out, text, depth) {
  if (text == null || depth > 4) return;
  var raw = String(text).trim();
  if (!raw) return;

  if (raw.charAt(0) === "{" || raw.charAt(0) === "[") {
    try {
      collectObject(out, JSON.parse(raw), depth + 1);
    } catch (e) {}
    return;
  }
  if (raw.indexOf("=") >= 0) {
    var pairs = formPairs(raw);
    Object.keys(pairs).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = pairs[k];
    });
    Object.keys(pairs).forEach(function (k) {
      var v = pairs[k];
      if (!v) return;
      var t = v.trim();
      if (t.charAt(0) === "{" || t.charAt(0) === "[") {
        parseParamTextInto(out, t, depth + 1);
      } else if (t.indexOf("=") >= 0 && t.indexOf("&") >= 0) {
        parseParamTextInto(out, t, depth + 1);
      }
    });
  }
}

function pick(params, names) {
  for (var i = 0; i < names.length; i++) {
    if (Object.prototype.hasOwnProperty.call(params, names[i]) && params[names[i]]) {
      return params[names[i]];
    }
  }
  var lower = {};
  Object.keys(params).forEach(function (k) { lower[k.toLowerCase()] = params[k]; });
  for (var j = 0; j < names.length; j++) {
    var v = lower[String(names[j]).toLowerCase()];
    if (v) return v;
  }
  return "";
}

function b64DecodeText(str) {
  var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  str = String(str || "").replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, "");
  while (str.length % 4) str += "=";
  var bytes = [], bits = 0, val = 0;
  for (var i = 0; i < str.length; i++) {
    var c = str.charAt(i);
    if (c === "=") break;
    var idx = abc.indexOf(c);
    if (idx < 0) continue;
    val = (val << 6) | idx; bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((val >> bits) & 0xff); }
  }
  try { return decodeURIComponent(escape(String.fromCharCode.apply(null, bytes))); }
  catch (e) { try { return String.fromCharCode.apply(null, bytes); } catch (e2) { return ""; } }
}

// tttparams（带二进制前缀的 base64 JSON，可能带一位干扰码）→ area/longitude/latitude
function tttJson(raw) {
  raw = String(raw || "");
  var marker = raw.indexOf("eyJ");
  if (marker < 0) return null;
  if (marker > 0) raw = raw.slice(marker % 4);
  raw = raw.replace(/=+$/, "");
  var pad = (4 - raw.length % 4) % 4;
  for (var k = 0; k < pad; k++) raw += "=";
  var decoded = b64DecodeText(raw);
  var st = decoded.indexOf("{"), en = decoded.lastIndexOf("}");
  if (st < 0 || en <= st) return null;
  var text = decoded.slice(st, en + 1);
  for (var i = 0; i < 4; i++) {
    try { var o = JSON.parse(text); return (o && typeof o === "object") ? o : null; }
    catch (e) { var cut = text.lastIndexOf(","); if (cut <= 0) return null; text = text.slice(0, cut) + "}"; }
  }
  return null;
}

function locationFromTtt(text) {
  if (!text) return {};
  var m = /tttparams=([^&#\s]+)/.exec(String(text));
  if (!m) m = /tttparams=([^&#\s]+)/.exec(safeDecode(String(text)));
  if (!m) return {};
  var raw = safeDecode(m[1]);
  var data = tttJson(raw);
  if (!data && raw.length >= 2) { var s = raw.replace(/=+$/, ""); data = tttJson(s.slice(0, -2) + s.slice(-1)); }
  if (!data) return {};
  var out = {};
  ['gps_area', 'un_area', 'lbsArea', 'area'].forEach(function (k) {
    var v = String(data[k] == null ? "" : data[k]).trim();
    if (!out.area && RE_AREA.test(v)) out.area = v;
  });
  var lng = String(data.lng == null ? "" : data.lng).trim();
  var lat = String(data.lat == null ? "" : data.lat).trim();
  if (RE_COORD.test(lng) && RE_COORD.test(lat)) { out.longitude = lng; out.latitude = lat; }
  return out;
}

function valid(re, value) { return !!value && re.test(value); }
function looksCipher(value) { return /^R4i/.test(String(value || "")); }

function hashStr(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return h.toString(16);
}

function buildCookie(f) {
  var parts = [
    "pt_key=" + f.pt_key,
    "pt_pin=" + f.pt_pin,
    "User-Agent=" + f.user_agent,
    "uuid=" + f.uuid,
    "x-api-eid-token=" + f.eid_token
  ];
  if (f.wg_token) parts.push("wg-sdk-token=" + f.wg_token);
  parts.push("d_brand=" + f.d_brand);
  parts.push("d_model=" + f.d_model);
  parts.push("osVersion=" + f.os_version);
  parts.push("build=" + f.build);
  parts.push("clientVersion=" + f.client_version);
  if (f.screen) parts.push("screen=" + f.screen);
  if (f.openudid) parts.push("openudid=" + f.openudid);
  if (f.partner) parts.push("partner=" + f.partner);
  if (f.union_id) parts.push("unionId=" + f.union_id);
  if (f.area) parts.push("area=" + f.area);
  if (f.longitude) parts.push("longitude=" + f.longitude);
  if (f.latitude) parts.push("latitude=" + f.latitude);
  if (f.tttparams) parts.push("tttparams=" + f.tttparams);
  return parts.join(";");
}

function parseJSONMaybe(text) {
  try { return JSON.parse(text); } catch (e) { return null; }
}

// ------------------------- HTTP（Surge / Shadowrocket 兼容） -------------------------

function httpRequest(method, url, headers, body, timeoutSec) {
  return new Promise(function (resolve, reject) {
    var m = String(method || "GET").toLowerCase();
    if (typeof $httpClient[m] !== "function") {
      reject(new Error("$httpClient 不支持方法 " + method));
      return;
    }
    var opts = { url: url, headers: headers || {}, timeout: timeoutSec || HTTP_TIMEOUT_SEC };
    if (body !== undefined && body !== null) opts.body = String(body);
    try {
      // 必须保持 $httpClient 作为 receiver：小火箭里 $httpClient 是 Objective-C 桥接对象，
      // 把方法取出来单独调用（fn(opts, cb)）会报 "self type check failed for Objective-C instance method"
      $httpClient[m](opts, function (err, resp, data) {
        if (err) {
          var text = typeof err === "string" ? err : (err.error || err.message || JSON.stringify(err));
          reject(new Error("网络请求失败：" + text));
          return;
        }
        var status = 0;
        if (resp) {
          if (resp.statusCode !== undefined) status = Number(resp.statusCode);
          else if (resp.status !== undefined) status = Number(resp.status);
        }
        var bodyText = "";
        if (data !== undefined && data !== null) {
          bodyText = (typeof data === "string") ? data : JSON.stringify(data);
        }
        resolve({ status: status, body: bodyText });
      });
    } catch (e) {
      reject(new Error("$httpClient 调用失败：" + ((e && e.message) ? e.message : e)));
    }
  });
}

async function requestText(method, url, headers, bodyText) {
  return await httpRequest(method, url, headers, bodyText, HTTP_TIMEOUT_SEC);
}

async function qlToken(base, id, secret) {
  var url = base + "/api/open-api/token";
  var headers = { "Content-Type": "application/json", "Accept": "application/json" };
  var r = await requestText("POST", url, headers,
    JSON.stringify({ app_key: id, app_secret: secret }));
  var j = parseJSONMaybe(r.body) || {};
  var token = j.data && j.data.access_token;
  if (r.status < 200 || r.status >= 300 || !token) {
    throw new Error("获取呆呆面板 token 失败 (HTTP " + r.status
      + (j.error ? ": " + j.error : "") + ")");
  }
  return token;
}

async function qlApi(base, token, method, path, bodyObj) {
  var headers = { "Authorization": "Bearer " + token, "Accept": "application/json" };
  var bodyText;
  if (bodyObj !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyText = JSON.stringify(bodyObj);
  }
  var r = await requestText(method, base + path, headers, bodyText);
  var j = parseJSONMaybe(r.body) || {};
  if (r.status < 200 || r.status >= 300) {
    throw new Error(method + " " + path + " 失败 (HTTP " + r.status
      + ((j.error || j.message) ? ": " + (j.error || j.message) : "") + ")");
  }
  return (j.data !== undefined) ? j.data : j;
}

function envArray(list) {
  if (Array.isArray(list)) return list;
  if (list && Array.isArray(list.data)) return list.data;
  return [];
}

async function qlFindEnv(base, token, envName) {
  var list = await qlApi(base, token, "GET",
    "/api/envs?names=" + encodeURIComponent(envName) + "&page_size=100");
  var arr = envArray(list);
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].name === envName) return arr[i];
  }
  return null;
}

async function qlFindJDEnv(base, token) {
  return await qlFindEnv(base, token, "JD_COOKIE");
}

// ------------------------- JD_COOKIE 上传 -------------------------

function pinOfCookieLine(line) {
  var m = /(?:^|[;&\s])pt_pin=([^;&\s]+)/.exec(String(line || ""));
  return m ? decodeCookieValue(m[1]).trim() : "";
}

function mergeJDCookie(existing, cookieLine, pin) {
  var text = String(existing || "").replace(/\r/g, "").replace(/&pt_key=/g, "\npt_key=");
  var lines = text.split("\n").map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
  var replaced = false;
  for (var i = 0; i < lines.length; i++) {
    if (pinOfCookieLine(lines[i]) === pin) {
      lines[i] = cookieLine;
      replaced = true;
    }
  }
  if (!replaced) lines.push(cookieLine);
  return lines.join("\n");
}

async function uploadToQinglong(pin, cookieLine) {
  var c = cfg();
  if (!(c.base && c.id && c.secret)) return;
  var sig = hashStr(cookieLine);
  var uploaded = readJSON(STORE_UPLOADED);
  if (uploaded[pin] === sig) return;

  var lastTry = readJSON(STORE_LAST_TRY);
  var now = Date.now();
  if (lastTry[pin] && now - lastTry[pin] < UPLOAD_RETRY_MS) return;
  lastTry[pin] = now;
  writeJSON(STORE_LAST_TRY, lastTry);

  if (!acquireLock()) return;
  try {
    var token = await qlToken(c.base, c.id, c.secret);
    var env = await qlFindJDEnv(c.base, token);
    var env2 = env;
    var changed = false;

    if (!env) {
      // 面板没有 JD_COOKIE：直接以第一条 CK 创建（原 Egern 版这里只会报错）
      await qlApi(c.base, token, "POST", "/api/envs", {
        name: "JD_COOKIE",
        value: cookieLine,
        remarks: pin
      });
      env2 = await qlFindJDEnv(c.base, token);
      if (!env2) throw new Error("创建 JD_COOKIE 后回读不到");
      if (String(env2.value || "").replace(/\r/g, "").trim() !== cookieLine) {
        throw new Error("创建 JD_COOKIE 后回读校验不一致");
      }
      changed = true;
    } else {
      var oldText = String(env.value || "").replace(/\r/g, "").trim();
      var merged = mergeJDCookie(env.value, cookieLine, pin);
      if (oldText !== merged) {
        await qlApi(c.base, token, "PUT", "/api/envs/" + encodeURIComponent(String(env.id)), {
          name: "JD_COOKIE",
          value: merged,
          remarks: env.remarks || pin
        });
        env2 = await qlFindJDEnv(c.base, token);
        var newText = String((env2 && env2.value) || "").replace(/\r/g, "").trim();
        if (newText !== merged) throw new Error("更新后回读校验不一致");
        changed = true;
      }
    }

    uploaded[pin] = sig;
    writeJSON(STORE_UPLOADED, uploaded);
    var lines = String((env2 && env2.value) || "").replace(/\r/g, "").split("\n")
      .filter(function (s) { return !!s.trim(); });
    log("账号 " + pin + (changed
      ? " 已自动上传呆呆面板 JD_COOKIE（共 " + lines.length + " 个账号）"
      : " 呆呆面板 JD_COOKIE 已是最新"));
    notify("JDOOK 自动上传成功", "账号 " + pin, changed ? "呆呆面板 JD_COOKIE 已更新" : "呆呆面板 JD_COOKIE 已是最新");
  } catch (err) {
    var msg = (err && err.message) ? err.message : String(err);
    log("账号 " + pin + " 自动上传呆呆面板失败: " + msg);
    notify("JDOOK 自动上传失败", "账号 " + pin, msg);
  } finally {
    releaseLock();
  }
}

// ------------------------- JD_WSCK（wskey）上传 -------------------------

function pinOfWskeyLine(line) {
  var m = /(?:^|[;&\s])(?:pt_)?pin=([^;&\s]+)/.exec(String(line || ""));
  return m ? decodeCookieValue(m[1]).trim() : "";
}

function wskeyOfWskeyLine(line) {
  var m = /(?:^|[;&\s])wskey=([^;&\s]+)/.exec(String(line || ""));
  return m ? m[1].trim() : "";
}

// JD_WSCK 每行一个账号：pin=jd_xxx;wskey=AAJ...;（& 与换行都认，写回统一用换行）
// 抓到的 Cookie 只有 wskey 没有 pin 时，写 `wskey=AAJ...;`，续期时用 genToken 返回的 pt_pin 识别账号。
function mergeWskey(existing, wskeyLine, pin) {
  var text = String(existing || "").replace(/\r/g, "");
  var lines = text.split(/[&\n]+/).map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
  var pinL = String(pin || "").toLowerCase();
  var newKey = wskeyOfWskeyLine(wskeyLine);
  var out = [];
  var done = false;
  for (var i = 0; i < lines.length; i++) {
    var linePin = pinOfWskeyLine(lines[i]).toLowerCase();
    var lineKey = wskeyOfWskeyLine(lines[i]);
    var sameKey = !!(newKey && lineKey === newKey);
    if (pinL && (linePin === pinL || sameKey)) {
      // 同 pin 或同 wskey：合并为一行（带 pin 的版本），顺带清掉重复行
      if (!done) { out.push(wskeyLine); done = true; }
    } else if (!pinL && sameKey) {
      // 无 pin 的请求只按 wskey 去重；已有行可能带 pin，保持不变，不降级
      if (!done) { out.push(lines[i]); done = true; }
    } else {
      out.push(lines[i]);
    }
  }
  if (!done) out.push(wskeyLine);
  return out.join("\n");
}

async function uploadWskeyToQinglong(pin, wskey, pinFromHistory) {
  var c = cfg();
  if (!(c.base && c.id && c.secret)) return;
  var pinText = String(pin || "").trim();
  var label = pinText || "未识别(仅wskey)";
  var pinNote = pinFromHistory ? "（pin 取自上次 JD_COOKIE）" : "";
  var wskeyLine = (pinText ? "pin=" + pinText + ";" : "") + "wskey=" + wskey + ";";
  var sig = hashStr(wskeyLine);
  var uid = pinText || ("wskey:" + hashStr(wskey));
  var uploaded = readJSON(STORE_WS_UPLOADED);
  if (uploaded[uid] === sig) return;

  var lastTry = readJSON(STORE_WS_LAST_TRY);
  var now = Date.now();
  if (lastTry[uid] && now - lastTry[uid] < UPLOAD_RETRY_MS) return;
  lastTry[uid] = now;
  writeJSON(STORE_WS_LAST_TRY, lastTry);

  if (!acquireLock()) return;
  try {
    var token = await qlToken(c.base, c.id, c.secret);
    var env = await qlFindEnv(c.base, token, "JD_WSCK");
    var changed = false;
    if (!env) {
      await qlApi(c.base, token, "POST", "/api/envs", {
        name: "JD_WSCK",
        value: wskeyLine,
        remarks: "JDOOK wskey"
      });
      env = await qlFindEnv(c.base, token, "JD_WSCK");
      if (!env) throw new Error("创建 JD_WSCK 后回读不到");
      if (String(env.value || "").replace(/\r/g, "").trim() !== wskeyLine) {
        throw new Error("创建 JD_WSCK 后回读校验不一致");
      }
      changed = true;
    } else {
      var oldText = String(env.value || "").replace(/\r/g, "").trim();
      var merged = mergeWskey(env.value, wskeyLine, pin);
      if (oldText !== merged.trim()) {
        await qlApi(c.base, token, "PUT", "/api/envs/" + encodeURIComponent(String(env.id)), {
          name: "JD_WSCK",
          value: merged,
          remarks: env.remarks || "JD_WSCK"
        });
        var env2 = await qlFindEnv(c.base, token, "JD_WSCK");
        if (!env2 || String(env2.value || "").replace(/\r/g, "").trim() !== merged.trim()) {
          throw new Error("更新 JD_WSCK 后回读校验不一致");
        }
        changed = true;
      }
    }

    uploaded[uid] = sig;
    writeJSON(STORE_WS_UPLOADED, uploaded);
    log("账号 " + label + pinNote + (changed
      ? " 已采集 wskey 并上传呆呆面板 JD_WSCK"
      : " 呆呆面板 JD_WSCK 已是最新"));
    notify("JDOOK 已采集 wskey", "账号 " + label + pinNote,
      changed ? "呆呆面板 JD_WSCK 已更新" : "呆呆面板 JD_WSCK 已是最新");
  } catch (err) {
    var msg = (err && err.message) ? err.message : String(err);
    log("账号 " + label + " 上传 wskey 失败: " + msg);
    notify("JDOOK wskey 上传失败", "账号 " + label, msg);
  } finally {
    releaseLock();
  }
}

// ------------------------- WEBJD_COOKIE（网页签到中心 thor）上传 -------------------------

function webAccountOfLine(line) {
  var s = String(line || "");
  var m = /(?:^|[;&\s])pin=([^;&\s]+)/.exec(s);
  if (!m) m = /(?:^|[;&\s])_pst=([^;&\s]+)/.exec(s);
  return m ? decodeCookieValue(m[1]).trim() : "";
}

function mergeWebjd(existing, webLine, account) {
  var text = String(existing || "").replace(/\r/g, "");
  var lines = text.split(/[&\n]+/).map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
  var key = String(account || "").toLowerCase();
  var out = [];
  var done = false;
  for (var i = 0; i < lines.length; i++) {
    var k = webAccountOfLine(lines[i]).toLowerCase();
    if (key && k === key) {
      if (!done) { out.push(webLine); done = true; }
    } else {
      out.push(lines[i]);
    }
  }
  if (!done) out.push(webLine);
  return out.join("\n");
}

async function uploadWebjdCookie(account, cookieText) {
  var c = cfg();
  if (!(c.base && c.id && c.secret)) return;
  var webLine = String(cookieText || "").replace(/\r?\n/g, " ").trim();
  if (!webLine) return;
  var key = account || ("web:" + hashStr(webLine));
  var sig = hashStr(webLine);
  var uploaded = readJSON(STORE_WEB_UPLOADED);
  if (uploaded[key] === sig) return;

  var lastTry = readJSON(STORE_WEB_LAST_TRY);
  var now = Date.now();
  if (lastTry[key] && now - lastTry[key] < UPLOAD_RETRY_MS) return;
  lastTry[key] = now;
  writeJSON(STORE_WEB_LAST_TRY, lastTry);

  if (!acquireLock()) return;
  try {
    var token = await qlToken(c.base, c.id, c.secret);
    var env = await qlFindEnv(c.base, token, "WEBJD_COOKIE");
    var changed = false;
    if (!env) {
      await qlApi(c.base, token, "POST", "/api/envs", {
        name: "WEBJD_COOKIE",
        value: webLine,
        remarks: "JDOOK web"
      });
      env = await qlFindEnv(c.base, token, "WEBJD_COOKIE");
      if (!env) throw new Error("创建 WEBJD_COOKIE 后回读不到");
      if (String(env.value || "").replace(/\r/g, "").trim() !== webLine) {
        throw new Error("创建 WEBJD_COOKIE 后回读校验不一致");
      }
      changed = true;
    } else {
      var oldText = String(env.value || "").replace(/\r/g, "").trim();
      var merged = mergeWebjd(env.value, webLine, key);
      if (oldText !== merged.trim()) {
        await qlApi(c.base, token, "PUT", "/api/envs/" + encodeURIComponent(String(env.id)), {
          name: "WEBJD_COOKIE",
          value: merged,
          remarks: env.remarks || "WEBJD_COOKIE"
        });
        var env2 = await qlFindEnv(c.base, token, "WEBJD_COOKIE");
        if (!env2 || String(env2.value || "").replace(/\r/g, "").trim() !== merged.trim()) {
          throw new Error("更新 WEBJD_COOKIE 后回读校验不一致");
        }
        changed = true;
      }
    }
    uploaded[key] = sig;
    writeJSON(STORE_WEB_UPLOADED, uploaded);
    log("网页版账号 " + key + (changed
      ? " 已上传呆呆面板 WEBJD_COOKIE"
      : " 呆呆面板 WEBJD_COOKIE 已是最新"));
    notify("JDOOK 已采集网页版 Cookie", "账号 " + key,
      changed ? "呆呆面板 WEBJD_COOKIE 已更新" : "呆呆面板 WEBJD_COOKIE 已是最新");
  } catch (err) {
    var msg = (err && err.message) ? err.message : String(err);
    log("网页版账号 " + key + " 上传 WEBJD_COOKIE 失败: " + msg);
    notify("JDOOK WEBJD_COOKIE 上传失败", "账号 " + key, msg);
  } finally {
    releaseLock();
  }
}

// ------------------------- 微信小程序「京东快递小哥」unionId 抓取 -------------------------

// unionId 来源：请求头 lanlv-key，或 URL 参数 / 请求体 JSON 里的 unionId（不是 shareUnionId）
function extractUnionId(headers, url, body) {
  var u = headerValue(headers, "lanlv-key").trim();
  if (u && RE_UNION.test(u)) return u;
  var tmp = {};
  var i = String(url || "").indexOf("?");
  if (i >= 0) parseParamTextInto(tmp, url.slice(i + 1), 0);
  if (body) parseParamTextInto(tmp, body, 0);
  u = pick(tmp, ["unionId", "unionid", "union_id"]).trim();
  return (u && RE_UNION.test(u)) ? u : "";
}

// 小程序请求头 ptkey/ptKey 带的是本号 pt_key，用草稿里的 pt_key 反查 pt_pin
function findPinByPtKey(key) {
  key = String(key || "").trim();
  if (!key) return "";
  var drafts = readJSON(STORE_DRAFTS);
  var keys = Object.keys(drafts);
  for (var i = 0; i < keys.length; i++) {
    var d = drafts[keys[i]] || {};
    if (d.pt_key && d.pt_key === key) return keys[i];
  }
  return "";
}

// ------------------------- 主流程 -------------------------

async function main() {
  try {
    var req = (typeof $request !== "undefined" && $request) ? $request : null;
    if (!req) return;
    var c0 = cfg();
    if (!(c0.base && c0.id && c0.secret)) {
      warnConfigOnce();
    } else {
      // 配置自检：每小时最多一次，把脚本实际读到的面板地址原样（带引号转义）弹出来，便于排查换行/空格/粘错
      var dbgAt = parseInt(storeGet("jd_cfg_dbg_at_v1"), 10) || 0;
      if (Date.now() - dbgAt > 3600000) {
        storeSet("jd_cfg_dbg_at_v1", Date.now());
        var dbgBase = JSON.stringify(c0.base);
        log("配置自检：base=" + dbgBase + " keyLen=" + c0.id.length + " secretLen=" + c0.secret.length);
        notify("JDOOK 配置自检", "脚本读到的面板地址", dbgBase + "  keyLen=" + c0.id.length + " secretLen=" + c0.secret.length);
      }
    }
    var headers = req.headers || {};
    var url = String(req.url || "");
    var method = String(req.method || "").toUpperCase();

    var body = "";
    try {
      if (typeof req.body === "string") body = req.body;
      else if (req.body !== undefined && req.body !== null) body = String(req.body);
    } catch (e) { body = ""; }

    var cookie = parseCookie(headerValue(headers, "cookie"));

    // 网页版 Cookie（www.jd.com 登录后）带 thor：整段 Cookie 写入面板 WEBJD_COOKIE，
    // 供「自动评价」「网页签到中心」用（脚本直接用这段 Cookie 发请求，__jda 等字段也会读）
    var rawCookie = headerValue(headers, "cookie").trim();
    var thor = decodeCookieValue(getCookieCI(cookie, "thor")).trim();
    var webPin = decodeCookieValue(getCookieCI(cookie, "pin")).trim();
    var webPst = decodeCookieValue(getCookieCI(cookie, "_pst")).trim();
    if (thor && thor.length >= 16 && (webPin || webPst) && rawCookie) {
      await uploadWebjdCookie(webPin || webPst, rawCookie);
    }

    var ptKey = decodeCookieValue(getCookieCI(cookie, "pt_key")).trim();
    var ptPin = decodeCookieValue(getCookieCI(cookie, "pt_pin")).trim();
    if (ptPin) rememberPin(ptPin);

    // 心跳日志：10 分钟内只打一次，方便在小火箭日志里确认脚本是否在跑
    if (ptKey && ptPin && String(headerValue(headers, "user-agent")).indexOf("jdapp;") === 0) {
      var hb = parseInt(storeGet("jd_hb_v1"), 10) || 0;
      var hbNow = Date.now();
      if (hbNow - hb > 600000) {
        storeSet("jd_hb_v1", hbNow);
        log("心跳：收到京东 App 请求，账号 " + ptPin + "，脚本运行正常");
      }
    }

    // 同一份 Cookie 里带 wskey（微信小程序 / 京东 App 均可）时，先把长效凭据送进 JD_WSCK；
    // 之后由面板的 jdook_wskey_refresh.py 定时续出新的 pt_key。
    var wskeyRaw = decodeCookieValue(getCookieCI(cookie, "wskey")).trim();
    var wsPin = decodeCookieValue(getCookieCI(cookie, "pin")).trim() || ptPin;
    if (wsPin) rememberPin(wsPin);
    var pinFromHistory = false;
    if (!wsPin && wskeyRaw && wskeyRaw.length >= 16) {
      // 这种 Cookie 只有 wskey/whwswswws/pin_hash 没有明文 pin：沿用上次 JD_COOKIE 抓到的账号
      wsPin = readLastPin();
      if (wsPin) pinFromHistory = true;
    }
    if (wskeyRaw && wskeyRaw.length >= 16) {
      await uploadWskeyToQinglong(wsPin, wskeyRaw, pinFromHistory);
    } else if (wskeyRaw) {
      log("请求带 wskey 但过短未上传: len=" + wskeyRaw.length);
    }

    // 微信小程序「京东快递小哥」（qiwei-front.jdl.com / jingxiaoge-api-out.jdl.com）：
    // 请求头 lanlv-key 或请求体 JSON 的 unionId 就是微信 unionId；请求头 ptkey/ptKey 是本号 pt_key。
    // 这条请求通常没有 pt_key Cookie、UA 也不是 jdapp;，要在 JD_COOKIE 采集之前单独处理。
    var unionVal = extractUnionId(headers, url, body);
    if (unionVal) {
      var reqKey = headerValue(headers, "ptkey").trim() || headerValue(headers, "pt_key").trim() || ptKey;
      var upin = findPinByPtKey(reqKey) || readLastPin();
      if (upin) {
        var udrafts = readJSON(STORE_DRAFTS);
        var udraft = udrafts[upin] || {};
        if (udraft.union_id !== unionVal) {
          udraft.union_id = unionVal;
          udrafts[upin] = udraft;
          writeJSON(STORE_DRAFTS, udrafts);
          log("账号 " + upin + " 抓到 unionId，已写入草稿");
        }
        var umiss = REQUIRED.filter(function (k) { return !udraft[k]; });
        if (umiss.length === 0) {
          var uline = buildCookie(udraft);
          var usig = hashStr(uline);
          var uuploaded = readJSON(STORE_UPLOADED);
          if (uuploaded[upin] !== usig) {
            log("账号 " + upin + " unionId 已齐，上传完整 CK");
            await uploadToQinglong(upin, uline);
          }
        } else {
          log("账号 " + upin + " 抓到 unionId，但草稿缺 " + umiss.join(", ") + "，未上传");
        }
      } else {
        log("抓到 unionId 但无法对应账号（请求头没有 ptKey，草稿里也匹配不到）");
      }
    }

    if (!ptKey || !ptPin) return;

    // 只采 jdapp UA 的请求；浏览器/网页版请求（UA 非 jdapp;）即使带 pt_key 也不动 JD_COOKIE，
    // 避免把网页版 pt_key 覆盖到 App CK 上
    var ua = headerValue(headers, "user-agent").trim();
    var uaOk = ua.indexOf("jdapp;") === 0;
    if (!uaOk) return;

    var params = {};
    var q = url.indexOf("?");
    if (q >= 0) parseParamTextInto(params, url.slice(q + 1), 0);
    if (body) parseParamTextInto(params, body, 0);
    var fn = pick(params, ["functionId"]).trim();

    var eid = "";
    var eidSrc = "none";
    eid = headerValue(headers, "x-api-eid-token").trim();
    if (eid) eidSrc = "header";
    if (!eid) {
      eid = pick(params, ["x-api-eid-token", "eid_token"]).trim();
      if (eid) eidSrc = "params";
    }
    if (!eid) {
      var cookieKeys = Object.keys(cookie);
      for (var ci = 0; ci < cookieKeys.length; ci++) {
        if (/^3AB9D23F7A4B3C/i.test(cookieKeys[ci])) {
          eid = decodeCookieValue(cookie[cookieKeys[ci]]).trim();
          if (eid) { eidSrc = "cookie"; break; }
        }
      }
    }

    var wg = headerValue(headers, "wg-sdk-token").trim()
      || pick(params, ["wg-sdk-token", "wg_token"]).trim();

    var uuid = pick(params, ["uuid"]).trim();
    var dBrand = pick(params, ["d_brand"]).trim();
    var dModel = pick(params, ["d_model", "dModel"]).trim();
    var osVersion = pick(params, ["osVersion", "os_version"]).trim();
    var build = pick(params, ["build"]).trim();
    var clientVersion = pick(params, ["clientVersion", "client_version"]).trim();
    // 扩展抓包字段：守护豆田 area/longitude/latitude、快递小哥 unionId、屏幕/partner/openudid 等
    var screen = pick(params, ["screen"]).trim();
    var openudid = pick(params, ["openudid"]).trim();
    var partner = pick(params, ["partner"]).trim();
    var unionId = pick(params, ["unionId", "unionid", "union_id"]).trim();
    var area = pick(params, ["area", "gps_area", "un_area", "lbsArea"]).trim();
    var longitude = pick(params, ["longitude", "lng", "geoLng", "gcLng", "realTimeLng", "realtimeLongitude"]).trim();
    var latitude = pick(params, ["latitude", "lat", "geoLat", "gcLat", "realTimeLat", "realtimeLatitude"]).trim();
    var tttparamsRaw = pick(params, ["tttparams"]).trim();
    var loc = locationFromTtt(headerValue(headers, "referer"));
    if (!loc.area && !loc.longitude && tttparamsRaw) loc = locationFromTtt("tttparams=" + tttparamsRaw);
    if (!loc.area && !loc.longitude) {
      var pkeys = Object.keys(params);
      for (var pi = 0; pi < pkeys.length; pi++) {
        var lc = locationFromTtt(params[pkeys[pi]]);
        if (lc.area || lc.longitude) { loc = lc; break; }
      }
    }
    if (!area && loc.area) area = loc.area;
    if (!longitude && loc.longitude) longitude = loc.longitude;
    if (!latitude && loc.latitude) latitude = loc.latitude;
    var rawKeys = Object.keys(params).filter(function (k) {
      return /^(uuid|d_brand|d_model|dmodel|osversion|os_version|build|clientversion|client_version|x-api-eid-token|eid_token|wg-sdk-token|wg_token)$/i.test(k);
    }).join(",");
    var rawInvalid = [];
    if (uuid && !valid(RE_UUID_STRICT, uuid)) rawInvalid.push("uuid");
    if (dBrand && (!valid(RE_D_BRAND, dBrand) || looksCipher(dBrand))) rawInvalid.push("d_brand");
    if (dModel && (!valid(RE_D_MODEL, dModel) || looksCipher(dModel))) rawInvalid.push("d_model");
    if (osVersion && (!valid(RE_OS, osVersion) || looksCipher(osVersion))) rawInvalid.push("os_version");
    if (build && (!valid(RE_BUILD, build) || looksCipher(build))) rawInvalid.push("build");
    if (clientVersion && (!valid(RE_CLIENT, clientVersion) || looksCipher(clientVersion))) rawInvalid.push("client_version");
    if (eid && !(eid.indexOf("jdd") === 0 && eid.length >= 100 && eid.length <= 400)) rawInvalid.push("eid_token");

    if (uaOk) {
      if (!clientVersion) {
        var mVer = /jdapp;[^;]*;([^;]+);/.exec(ua);
        if (mVer && mVer[1]) clientVersion = mVer[1].trim();
      }
      if (!build) {
        var mBuild = /appBuild\/(\d{4,8})/.exec(ua);
        if (mBuild && mBuild[1]) build = mBuild[1].trim();
      }
    }

    var incoming = {};
    incoming.pt_key = ptKey;
    incoming.pt_pin = ptPin;
    if (uaOk) incoming.user_agent = ua;
    if (valid(RE_UUID_STRICT, uuid)) incoming.uuid = uuid;
    if (eid && eid.indexOf("jdd") === 0 && eid.length >= 100 && eid.length <= 400) incoming.eid_token = eid;
    if (valid(RE_D_BRAND, dBrand) && !looksCipher(dBrand)) incoming.d_brand = dBrand;
    if (valid(RE_D_MODEL, dModel) && !looksCipher(dModel)) incoming.d_model = dModel;
    if (valid(RE_OS, osVersion) && !looksCipher(osVersion)) incoming.os_version = osVersion;
    if (valid(RE_BUILD, build) && !looksCipher(build)) incoming.build = build;
    if (valid(RE_CLIENT, clientVersion) && !looksCipher(clientVersion)) incoming.client_version = clientVersion;
    if (wg && wg.indexOf("jdd01") === 0 && wg.length >= 100) incoming.wg_token = wg;
    if (valid(RE_UUID, openudid)) incoming.openudid = openudid;
    if (valid(RE_SCREEN, screen)) incoming.screen = screen;
    if (valid(RE_PARTNER, partner)) incoming.partner = partner;
    if (valid(RE_UNION, unionId)) incoming.union_id = unionId;
    if (valid(RE_AREA, area)) incoming.area = area;
    if (valid(RE_COORD, longitude) && valid(RE_COORD, latitude)) { incoming.longitude = longitude; incoming.latitude = latitude; }
    if (tttparamsRaw) incoming.tttparams = tttparamsRaw;

    var drafts = readJSON(STORE_DRAFTS);
    var draft = drafts[ptPin] || {};
    var changed = false;
    // 旧草稿里的 uuid 如果是 23 位数字这类不合规值，清掉等新的 32–40 位十六进制 uuid
    if (draft.uuid && !valid(RE_UUID_STRICT, draft.uuid)) { delete draft.uuid; changed = true; }
    Object.keys(incoming).forEach(function (k) {
      if (draft[k] !== incoming[k]) {
        draft[k] = incoming[k];
        changed = true;
      }
    });
    drafts[ptPin] = draft;

    var pinKeys = Object.keys(drafts);
    if (pinKeys.length > DRAFT_LIMIT) {
      var trim = pinKeys.length - DRAFT_LIMIT;
      pinKeys.slice(0, trim).forEach(function (k) { delete drafts[k]; });
    }
    if (changed) writeJSON(STORE_DRAFTS, drafts);

    var missing = REQUIRED.filter(function (k) { return !draft[k]; });
    if (missing.length === 0) {
      var cookieLine = buildCookie(draft);
      var sig = hashStr(cookieLine);
      try { storeSet(STORE_LATEST, cookieLine); } catch (e) {}
      var c = cfg();
      var qlReady = !!(c.base && c.id && c.secret);
      if (!qlReady) {
        var notified = readJSON(STORE_NOTIFIED);
        if (notified[ptPin] !== sig) {
          notified[ptPin] = sig;
          writeJSON(STORE_NOTIFIED, notified);
          log("JDOOK_JD_COOKIE=" + cookieLine);
          notify("JDOOK 京东抓参完成", "账号 " + ptPin,
            "完整 CK 已写入日志 JDOOK_JD_COOKIE= 与 storage[" + STORE_LATEST + "]；未配置自动上传");
        }
      } else {
        var uploaded = readJSON(STORE_UPLOADED);
        if (uploaded[ptPin] !== sig) {
          log("账号 " + ptPin + " 字段齐全，开始自动上传呆呆面板");
          await uploadToQinglong(ptPin, cookieLine);
        }
      }
    } else if (changed || body) {
      log("账号 " + ptPin + " 已收集字段缺 " + missing.join(", ")
        + " | method=" + (method || "-") + " | fn=" + (fn || "-")
        + " | body=" + (body ? body.length + "B" : "空")
        + " | eid=" + eidSrc + (eid ? "(" + eid.length + "B)" : "")
        + " | keys=" + (rawKeys || "-")
        + " | invalid=" + (rawInvalid.length ? rawInvalid.join(",") : "-")
        + " | 已收: " + Object.keys(draft).join(","));
    }
  } catch (err) {
    try { console.log("[JDOOK] 小火箭脚本异常: " + ((err && err.message) || err)); } catch (e) {}
  }
}

(async function () {
  try { await main(); }
  catch (e) { try { console.log("[JDOOK] 未预期错误：" + ((e && e.message) || e)); } catch (e2) {} }
  finally { try { $done({}); } catch (e) {} }
})();
