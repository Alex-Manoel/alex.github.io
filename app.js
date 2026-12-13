"use strict";
// ------------------------------------------------------------------
// Fila de Mensagens — versão pública simples.
// Tudo fica no localStorage deste aparelho/navegador, separado por
// perfil. Senha guardada só como hash SHA-256 com sal.
// ------------------------------------------------------------------
var PROFILES_KEY = "fmp:profiles";
var SESSION_KEY = "fmp:session";
function dataKey(id) { return "fmp:data:" + id; }

var STATUS_LABEL = {
  pendente: "Na fila",
  enviado: "Enviado",
  respondeu: "Respondeu",
  comprou: "Comprou",
  nao_quer: "Não quer receber",
};
var VARIABLES = ["primeiro_nome", "nome", "vendedor", "loja", "cidade", "produto"];
var SUGGESTED_TEMPLATES = [
  {
    name: "Oferta do mês",
    body: "Oi, {primeiro_nome}! 😊 Aqui é {vendedor}, da {loja}. Esse mês estamos com condição especial em sofás, guarda-roupas e camas, com parcelamento facilitado. Quer que eu te mande as fotos e os valores das peças em oferta?",
  },
  {
    name: "Orçamento aberto",
    body: "Oi, {primeiro_nome}! Aqui é {vendedor}, da {loja}. Você tinha pedido um orçamento com a gente e eu queria saber se ainda está procurando. Consigo segurar uma condição melhor essa semana. Quer que eu te passe os valores atualizados?",
  },
  {
    name: "Cliente antigo — recompra",
    body: "Oi, {primeiro_nome}! Aqui é {vendedor}, da {loja}. Faz um tempo que você comprou com a gente e chegou muita novidade na loja. Está pensando em trocar ou completar algum cômodo? Te mando as novidades com preço especial para cliente da casa.",
  },
  {
    name: "Última chamada (retorno)",
    body: "Oi, {primeiro_nome}, só passando para avisar que a condição especial desse mês termina essa semana. Se quiser, te mando as fotos e valores agora, sem compromisso. É só responder aqui.",
  },
];

// ---------------- storage helpers ----------------
function loadProfiles() {
  try { return JSON.parse(localStorage.getItem(PROFILES_KEY)) || []; }
  catch (e) { return []; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); }
  catch (e) { return false; }
  // Espelho no IndexedDB: se o navegador apagar o localStorage (ex.:
  // navegador interno de outro app), o perfil é restaurado daqui.
  if (key !== SESSION_KEY) idbSet(key, value);
  return true;
}
// ---------------- espelho IndexedDB ----------------
var idbPromise = null;
function idbOpen() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise(function (resolve) {
    try {
      if (!window.indexedDB) { resolve(null); return; }
      var req = indexedDB.open("fmp-db", 1);
      req.onupgradeneeded = function () { req.result.createObjectStore("kv"); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    } catch (e) { resolve(null); }
  });
  return idbPromise;
}
function idbSet(key, value) {
  idbOpen().then(function (db) {
    if (!db) return;
    try { db.transaction("kv", "readwrite").objectStore("kv").put(value, key); } catch (e) {}
  });
}
function idbDel(key) {
  idbOpen().then(function (db) {
    if (!db) return;
    try { db.transaction("kv", "readwrite").objectStore("kv").delete(key); } catch (e) {}
  });
}
function idbGetAll() {
  var timeout = new Promise(function (resolve) {
    setTimeout(function () { resolve({}); }, 800);
  });
  var read = idbOpen().then(function (db) {
    return new Promise(function (resolve) {
      if (!db) { resolve({}); return; }
      try {
        var out = {};
        var cursor = db.transaction("kv", "readonly").objectStore("kv").openCursor();
        cursor.onsuccess = function () {
          var c = cursor.result;
          if (c) { out[c.key] = c.value; c.continue(); }
          else resolve(out);
        };
        cursor.onerror = function () { resolve(out); };
      } catch (e) { resolve({}); }
    });
  });
  return Promise.race([read, timeout]);
}
function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) {}
}
function storageWorks() {
  try {
    var k = "fmp:test";
    localStorage.setItem(k, "1");
    var ok = localStorage.getItem(k) === "1";
    localStorage.removeItem(k);
    return ok;
  } catch (e) { return false; }
}
function inAppBrowser() {
  return /WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Messenger|MicroMessenger|; wv\)/i.test(navigator.userAgent || "");
}
function webviewWarningHtml() {
  return '<div class="notice"><b>Atenção:</b> você abriu o app dentro de outro aplicativo (ex.: WhatsApp). ' +
    "Nesse modo, o perfil e os clientes podem sumir ao fechar. Toque no menu (⋮ ou ⋯) e escolha " +
    "<b>“Abrir no navegador”</b> (Chrome ou Safari), entre no seu perfil lá e use sempre esse navegador.</div>";
}
function saveProfiles(p) { return storageSet(PROFILES_KEY, JSON.stringify(p)); }
function emptyData(username) {
  var seller = username ? firstName(String(username).split(/[._-]/)[0]) : "";
  return {
    settings: { storeName: "", sellerName: seller, goal: 200 },
    templates: SUGGESTED_TEMPLATES.map(function (t, i) {
      return { id: "tpl" + i, name: t.name, body: t.body };
    }),
    activeTemplateId: "tpl0",
    contacts: [],
  };
}
function loadData(id) {
  try {
    var raw = localStorage.getItem(dataKey(id));
    if (!raw) return emptyData();
    var d = JSON.parse(raw);
    if (!d.settings) d.settings = { storeName: "", sellerName: "", goal: 200 };
    if (!Array.isArray(d.templates) || !d.templates.length) d.templates = emptyData().templates;
    if (!Array.isArray(d.contacts)) d.contacts = [];
    if (!d.activeTemplateId) d.activeTemplateId = d.templates[0].id;
    return d;
  } catch (e) { return emptyData(); }
}
function saveData() {
  if (!state.profile) return;
  if (!storageSet(dataKey(state.profile.id), JSON.stringify(state.data))) {
    toast("Não consegui salvar neste aparelho (espaço cheio?). Exporte um backup.");
  }
}
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

// ---------------- password hashing ----------------
function bytesToHex(buf) {
  return Array.prototype.map.call(new Uint8Array(buf), function (b) {
    return ("0" + b.toString(16)).slice(-2);
  }).join("");
}
function hashPasswordFnv(salt, password) {
  // Fallback para contextos sem WebCrypto (ex.: página aberta via http).
  var text = salt + ":" + password;
  var h1 = 0x811c9dc5, h2 = 0x01000193;
  for (var i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193);
    h2 = Math.imul(h2 + text.charCodeAt(i), 0x85ebca6b);
  }
  return "fnv:" + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}
function hashPassword(salt, password) {
  var text = salt + ":" + password;
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return "sha256:" + bytesToHex(buf);
    }, function () { return hashPasswordFnv(salt, password); });
  }
  return Promise.resolve(hashPasswordFnv(salt, password));
}

// ---------------- phone / template logic ----------------
function normalizePhone(raw) {
  var digits = String(raw || "").replace(/\D/g, "");
  if (digits.charAt(0) === "0") digits = digits.replace(/^0+/, "");
  if ((digits.length === 12 || digits.length === 13) && digits.indexOf("55") === 0) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) return null;
  var ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  var subscriber = digits.slice(2);
  if (subscriber.length !== 9 || subscriber.charAt(0) !== "9") return null;
  return "55" + digits;
}
function formatPhone(phone) {
  var d = phone.indexOf("55") === 0 ? phone.slice(2) : phone;
  if (d.length === 11) return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  return phone;
}
function firstName(name) {
  var first = String(name || "").trim().split(/\s+/)[0] || "";
  if (!first) return "";
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}
function renderTemplate(body, contact, settings) {
  var values = {
    nome: (contact.name || "").trim(),
    primeiro_nome: firstName(contact.name),
    cidade: (contact.city || "").trim(),
    produto: (contact.product || "").trim(),
    loja: (settings.storeName || "").trim(),
    vendedor: (settings.sellerName || "").trim(),
  };
  var out = String(body || "").replace(/\{\{?\s*([a-z_]+)\s*\}?\}/gi, function (match, key) {
    var v = values[key.toLowerCase()];
    return v === undefined ? match : v;
  });
  return out
    .replace(/,\s*(da|do|de)\s*([.!?])/gi, "$2")
    .replace(/\bé\s*,\s*(da|do|de)\b/gi, "é $1")
    .replace(/[ \t]+([,.;!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +\n/g, "\n")
    .trim();
}
function isMobile() { return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent); }
function waApiLink(phone, msg) {
  return "https://api.whatsapp.com/send?phone=" + phone + "&text=" + encodeURIComponent(msg);
}
function waMeLink(phone, msg) {
  return "https://wa.me/" + phone + "?text=" + encodeURIComponent(msg);
}
function waWebLink(phone, msg) {
  return "https://web.whatsapp.com/send?phone=" + phone + "&text=" + encodeURIComponent(msg);
}
// Botão principal: no PC, WhatsApp Web em nova aba (emojis intactos,
// sem passar pelo app de desktop); no celular, api.whatsapp.com.
function waMainLink(phone, msg) {
  return isMobile()
    ? { href: waApiLink(phone, msg), newTab: false }
    : { href: waWebLink(phone, msg), newTab: true };
}

// ---------------- list parsing ----------------
var HEADER_SYNONYMS = {
  name: ["nome", "cliente", "razao social", "nome cliente", "comprador"],
  phone: ["telefone", "celular", "whatsapp", "fone", "contato", "numero", "tel", "cel"],
  city: ["cidade", "municipio", "localidade"],
  product: ["produto", "ultima compra", "item", "mercadoria", "descricao"],
  note: ["observacao", "obs", "nota", "anotacao"],
  tag: ["etiqueta", "segmento", "grupo", "categoria", "origem"],
};
function normalizeHeader(v) {
  return String(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}
function splitDelimited(line, delimiter) {
  var cells = [], current = "", inQuotes = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (line.charAt(i + 1) === '"') { current += '"'; i++; }
        else inQuotes = false;
      } else current += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { cells.push(current.trim()); current = ""; }
    else current += ch;
  }
  cells.push(current.trim());
  return cells;
}
function parseList(text) {
  var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  if (!lines.length) return [];
  var first = lines[0];
  var candidates = ["\t", ";", ","];
  var delimiter = candidates
    .map(function (d) { return { d: d, count: first.split(d).length - 1 }; })
    .sort(function (a, b) { return b.count - a.count; })[0].d;
  if (first.indexOf(delimiter) === -1) {
    return lines.map(function (line) {
      var match = line.match(/(\+?55[\s().-]*)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}/);
      var phone = match ? match[0] : "";
      var name = line.replace(phone, "").replace(/[-–—:;|]+/g, " ").replace(/\s{2,}/g, " ").trim();
      return { name: name, phone: phone, city: "", product: "", note: "", tag: "" };
    });
  }
  var grid = lines.map(function (line) { return splitDelimited(line, delimiter); });
  var headerCells = (grid[0] || []).map(normalizeHeader);
  var columnFor = {};
  Object.keys(HEADER_SYNONYMS).forEach(function (field) {
    var idx = headerCells.findIndex(function (cell) {
      return HEADER_SYNONYMS[field].some(function (syn) { return cell === syn || cell.indexOf(syn) !== -1; });
    });
    if (idx >= 0) columnFor[field] = idx;
  });
  var hasHeader = columnFor.phone !== undefined || columnFor.name !== undefined;
  var dataRows = hasHeader ? grid.slice(1) : grid;
  if (!hasHeader) {
    var width = Math.max.apply(null, grid.map(function (r) { return r.length; }));
    var bestPhone = -1, bestCount = 0;
    for (var col = 0; col < width; col++) {
      var count = grid.filter(function (r) { return normalizePhone(r[col] || ""); }).length;
      if (count > bestCount) { bestCount = count; bestPhone = col; }
    }
    columnFor.phone = bestPhone >= 0 ? bestPhone : 1;
    columnFor.name = columnFor.phone === 0 ? 1 : 0;
  }
  function cell(row, field) {
    var idx = columnFor[field];
    return idx === undefined ? "" : (row[idx] || "").trim();
  }
  return dataRows
    .filter(function (row) { return row.some(function (c) { return c.trim(); }); })
    .map(function (row) {
      return {
        name: cell(row, "name"), phone: cell(row, "phone"), city: cell(row, "city"),
        product: cell(row, "product"), note: cell(row, "note"), tag: cell(row, "tag"),
      };
    });
}
function previewImport(rows, existingPhones) {
  var seen = {}, valid = 0, dupList = 0, dupBase = 0, invalid = [];
  rows.forEach(function (row) {
    var phone = normalizePhone(row.phone);
    if (!phone) invalid.push(row);
    else if (seen[phone]) dupList++;
    else if (existingPhones[phone]) { seen[phone] = true; dupBase++; }
    else { seen[phone] = true; valid++; }
  });
  return { valid: valid, dupList: dupList, dupBase: dupBase, invalid: invalid };
}

// ---------------- dates / stats ----------------
function monthKey(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2); }
function isToday(ts) {
  if (!ts) return false;
  var d = new Date(ts), n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}
function isThisMonth(ts) { return !!ts && monthKey(new Date(ts)) === monthKey(new Date()); }
function followupDue(c) {
  if (c.status !== "enviado" || !c.followupAt) return false;
  var now = new Date();
  var endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).getTime();
  return c.followupAt <= endToday;
}
function computeStats(contacts) {
  var mk = monthKey(new Date());
  var s = { sentToday: 0, contactedMonth: 0, replies: 0, purchases: 0, total: contacts.length, queue: 0, followups: 0 };
  contacts.forEach(function (c) {
    if (isToday(c.lastSentAt)) s.sentToday++;
    if (c.contactedMonth === mk) s.contactedMonth++;
    if (c.status === "respondeu" && isThisMonth(c.statusAt)) s.replies++;
    if (c.status === "comprou" && isThisMonth(c.statusAt)) s.purchases++;
    if (c.status === "pendente") s.queue++;
    if (followupDue(c)) s.followups++;
  });
  return s;
}
function queueList(contacts) {
  var due = contacts.filter(followupDue)
    .sort(function (a, b) { return a.followupAt - b.followupAt; });
  var pending = contacts.filter(function (c) { return c.status === "pendente"; })
    .sort(function (a, b) { return (a.queuedAt || a.createdAt) - (b.queuedAt || b.createdAt); });
  return due.concat(pending);
}
function fmtDate(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

// ---------------- app state ----------------
var state = {
  profile: null,       // {id, username}
  data: null,
  tab: "fila",
  queueMessage: null,  // texto editado para o cliente atual
  queueContactId: null,
  clientSearch: "",
  clientFilter: "todos",
  importText: "",
  importAlready: false,
  authMode: null,      // null = escolher pela existência de perfis no aparelho
  authSelected: null,  // username selecionado
  authError: "",
  notice: "",
  webviewWarnDismissed: false,
};

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
var toastTimer = null;
function toast(msg) {
  var el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
}
function copyText(text, okMsg) {
  function done() { toast(okMsg || "Copiado!"); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
  } else { fallbackCopy(text); done(); }
}
function fallbackCopy(text) {
  var ta = document.createElement("textarea");
  ta.value = text;
  ta.className = "clipboard-fallback";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch (e) {}
  document.body.removeChild(ta);
}
function download(filename, content, type) {
  var url = URL.createObjectURL(new Blob([content], { type: type }));
  var a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
}
// ---------------- auth ----------------
function findProfile(username) {
  var key = String(username || "").trim().toLowerCase();
  return loadProfiles().filter(function (p) { return p.username.toLowerCase() === key; })[0] || null;
}
function createProfile(username, password) {
  username = String(username || "").trim();
  if (username.length < 2) return Promise.reject("Escolha um nome de usuário com pelo menos 2 letras.");
  if (password.length < 4) return Promise.reject("A senha precisa ter pelo menos 4 caracteres.");
  if (findProfile(username)) return Promise.reject("Já existe um perfil com esse nome neste aparelho. Use a aba Entrar.");
  var salt = uid() + uid();
  return hashPassword(salt, password).then(function (hash) {
    var profile = { id: uid(), username: username, salt: salt, hash: hash, createdAt: Date.now() };
    var profiles = loadProfiles();
    profiles.push(profile);
    var savedData = storageSet(dataKey(profile.id), JSON.stringify(emptyData(username)));
    var savedProfiles = saveProfiles(profiles);
    var readBack = loadProfiles().some(function (p) { return p.id === profile.id; });
    if (!savedData || !savedProfiles || !readBack) {
      throw "Não consegui salvar o perfil neste navegador. Abra o link direto no Chrome ou no Safari (fora do WhatsApp e fora de aba anônima/privada) e tente de novo.";
    }
    requestPersistentStorage();
    return profile;
  });
}
function loginProfile(username, password) {
  var profile = findProfile(username);
  if (!profile) return Promise.reject("Não achei esse perfil neste aparelho. Confira o nome ou crie um perfil novo.");
  password = String(password || "");
  // Aceita os dois formatos de hash: o perfil pode ter sido criado num
  // contexto sem WebCrypto (fnv) e o login feito num com (sha256), ou
  // o contrário — a senha certa nunca pode ser recusada por isso.
  var candidates = [hashPasswordFnv(profile.salt, password)];
  function check() {
    if (candidates.indexOf(profile.hash) === -1) throw "Senha incorreta para esse perfil.";
    return profile;
  }
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    var text = profile.salt + ":" + password;
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      candidates.push("sha256:" + bytesToHex(buf));
      return check();
    }, function () { return check(); });
  }
  return Promise.resolve().then(check);
}
function enterApp(profile, remember) {
  state.profile = { id: profile.id, username: profile.username };
  state.data = loadData(profile.id);
  state.tab = "fila";
  state.queueContactId = null;
  state.queueMessage = null;
  // "Manter conectado" guarda a sessão no localStorage: fechar e
  // reabrir o navegador volta direto para o perfil. Sem marcar, a
  // sessão é só da aba (sessionStorage) e pede a senha ao reabrir.
  try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
  try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  try {
    if (remember === false) sessionStorage.setItem(SESSION_KEY, profile.id);
    else localStorage.setItem(SESSION_KEY, profile.id);
  } catch (e) {}
  requestPersistentStorage();
  render();
}
function logout() {
  state.profile = null;
  state.data = null;
  state.authMode = null;
  state.authError = "";
  try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
  try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  render();
}

var WA_SVG = '<svg viewBox="0 0 24 24" width="30" height="30" fill="#fff" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2z"/></svg>';

function renderAuth() {
  var profiles = loadProfiles();
  // Só a tela inicial é escolhida automaticamente (criar, se ainda não
  // há perfil neste aparelho). Depois disso as abas sempre respondem:
  // tocar em Entrar sem perfil mostra a explicação, nunca fica morto.
  if (!state.authMode) state.authMode = profiles.length ? "entrar" : "criar";
  var mode = state.authMode;
  var html = '<div class="auth">';
  html += '<div class="logo">' + WA_SVG + "</div>";
  html += "<h1>Fila de Mensagens</h1>";
  html += '<p class="muted">Prospecção de clientes pelo WhatsApp, um por vez, com mensagem pronta. Cada perfil tem sua própria base, fila, modelos e meta.</p>';
  html += '<div class="notice">Os dados ficam salvos <b>só neste aparelho e navegador</b> — fechar e reabrir aqui não apaga nada. Se trocar de celular ou limpar o navegador, a base some — exporte um backup de vez em quando (em Ajustes). A senha separa os perfis neste aparelho; ela não recupera dados perdidos.</div>';
  if (inAppBrowser()) html += webviewWarningHtml();
  if (!storageWorks()) {
    html += '<div class="notice error"><b>Este navegador não está deixando salvar.</b> Abra o link direto no Chrome ou no Safari, fora do WhatsApp e fora de aba anônima/privada, senão o perfil some ao fechar.</div>';
  }
  html += '<div class="tabs-auth" role="tablist">';
  html += '<button type="button" data-action="auth-mode" data-mode="entrar" class="' + (mode === "entrar" ? "active" : "") + '">Entrar</button>';
  html += '<button type="button" data-action="auth-mode" data-mode="criar" class="' + (mode === "criar" ? "active" : "") + '">Criar perfil</button>';
  html += "</div>";
  if (state.authError) html += '<div class="notice error">' + esc(state.authError) + "</div>";
  if (mode === "entrar" && !profiles.length) {
    html += '<div class="notice info">Ainda não há nenhum perfil <b>neste navegador</b>. Na primeira vez, crie seu perfil com nome de usuário e senha — depois é só entrar com eles aqui.' +
      "<br><br>Se você já tinha criado um perfil e ele sumiu, ele foi criado dentro do WhatsApp ou em outro navegador/aparelho: os dados não passam de um navegador para outro. Crie o perfil aqui, no Chrome ou no Safari, que ele fica salvo ao fechar e reabrir. Se tiver um backup, importe em Ajustes depois de entrar.</div>";
    html += '<button type="button" class="btn btn-primary full-width" data-action="auth-mode" data-mode="criar">Criar meu perfil</button>';
  } else if (mode === "entrar") {
    html += '<p class="small muted profile-pick-label">Perfis neste aparelho:</p><div class="profile-pick">';
    profiles.forEach(function (p) {
      var sel = state.authSelected === p.username ? " selected" : "";
      html += '<button type="button" data-action="auth-pick" data-username="' + esc(p.username) + '" class="' + sel.trim() + '">' +
        '<span class="avatar">' + esc(p.username.charAt(0).toUpperCase()) + "</span>" + esc(p.username) + "</button>";
    });
    html += "</div>";
    html += '<form id="login-form" novalidate>';
    html += '<label class="field"><span>Nome de usuário</span><input name="username" autocomplete="username" value="' + esc(state.authSelected || "") + '" placeholder="Seu nome de usuário" required></label>';
    html += '<label class="field"><span>Senha</span><input name="password" type="password" autocomplete="current-password" placeholder="Sua senha" required></label>';
    html += '<label class="checkline"><input type="checkbox" name="remember" checked><span>Manter conectado neste aparelho (não pede senha ao reabrir)</span></label>';
    html += '<button class="btn btn-primary full-width" type="submit">Entrar</button></form>';
  } else {
    html += '<form id="create-form" novalidate>';
    html += '<label class="field"><span>Nome de usuário</span><input name="username" autocomplete="username" placeholder="Ex.: maria.vendas" required></label>';
    html += '<label class="field"><span>Senha</span><input name="password" type="password" autocomplete="new-password" placeholder="Pelo menos 4 caracteres" required></label>';
    html += '<label class="field"><span>Repita a senha</span><input name="password2" type="password" autocomplete="new-password" placeholder="Repita a senha" required></label>';
    html += '<label class="checkline"><input type="checkbox" name="remember" checked><span>Manter conectado neste aparelho (não pede senha ao reabrir)</span></label>';
    html += '<button class="btn btn-primary full-width" type="submit">Criar meu perfil</button>';
    html += '<p class="small muted">Guarde bem a senha: sem ela não dá para abrir o perfil neste aparelho.</p></form>';
  }
  html += "</div>";
  document.getElementById("app").innerHTML = html;
  function authBusy(form, label) {
    var btn = form.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = label; }
  }
  function authFail(err) {
    state.authError = String((err && err.message) || err || "Algo deu errado. Tente de novo.");
    renderAuth();
  }
  var loginForm = document.getElementById("login-form");
  if (loginForm) loginForm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fd = new FormData(loginForm);
    var username = String(fd.get("username") || "").trim();
    var password = String(fd.get("password") || "");
    if (!username || !password) {
      state.authError = "Preencha o nome de usuário e a senha para entrar.";
      renderAuth();
      return;
    }
    authBusy(loginForm, "Entrando…");
    var rememberLogin = !!fd.get("remember");
    try {
      loginProfile(username, password).then(function (profile) {
        state.authError = "";
        enterApp(profile, rememberLogin);
      }, authFail);
    } catch (err) { authFail(err); }
  });
  var createForm = document.getElementById("create-form");
  if (createForm) createForm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fd = new FormData(createForm);
    var username = String(fd.get("username") || "").trim();
    var password = String(fd.get("password") || "");
    if (!username || !password || !String(fd.get("password2") || "")) {
      state.authError = "Preencha o nome de usuário e a senha (duas vezes) para criar o perfil.";
      renderAuth();
      return;
    }
    if (password !== String(fd.get("password2"))) {
      state.authError = "As senhas não conferem. Digite a mesma senha nos dois campos.";
      renderAuth();
      return;
    }
    authBusy(createForm, "Criando…");
    var rememberCreate = !!fd.get("remember");
    try {
      createProfile(username, password).then(function (profile) {
        state.authError = "";
        enterApp(profile, rememberCreate);
        toast("Perfil criado. Bem-vindo(a), " + profile.username + "!");
      }, authFail);
    } catch (err) { authFail(err); }
  });
}

// ---------------- app shell ----------------
var NAV = [
  { id: "fila", label: "Fila", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>' },
  { id: "clientes", label: "Clientes", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 15.3c2 .6 3.5 2.2 4 4.7"/></svg>' },
  { id: "importar", label: "Importar", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5M4 19h16"/></svg>' },
  { id: "modelos", label: "Modelos", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg>' },
  { id: "ajustes", label: "Ajustes", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg>' },
];

function render() {
  if (!state.profile) { renderAuth(); return; }
  var html = "";
  html += '<header class="topbar"><div class="topbar-inner">';
  html += '<span class="avatar" aria-hidden="true">' + esc(state.profile.username.charAt(0).toUpperCase()) + "</span>";
  html += '<span class="who">' + esc(state.profile.username) + "</span>";
  if (state.data.settings.storeName) html += '<span class="muted small">' + esc(state.data.settings.storeName) + "</span>";
  html += '<span class="spacer"></span>';
  html += '<button class="btn logout-button" data-action="logout">Sair / trocar</button>';
  html += "</div></header>";
  html += '<nav class="mainnav"><div class="inner">';
  NAV.forEach(function (n) {
    html += '<button data-action="tab" data-tab="' + n.id + '" class="' + (state.tab === n.id ? "active" : "") + '">' + n.icon + "<span>" + n.label + "</span></button>";
  });
  html += "</div></nav>";
  html += '<main class="wrap">';
  if (inAppBrowser() && !state.webviewWarnDismissed) {
    html += '<div class="notice"><b>Atenção:</b> você abriu o app dentro de outro aplicativo (ex.: WhatsApp). ' +
      "Nesse modo, o perfil e os clientes podem sumir ao fechar. Toque no menu (⋮ ou ⋯), escolha " +
      "<b>“Abrir no navegador”</b> (Chrome ou Safari) e use sempre esse navegador. Por segurança, exporte um backup em Ajustes." +
      '<div class="row space-top-sm"><button class="btn" data-action="dismiss-webview">Entendi</button></div></div>';
  }
  if (state.notice) html += '<div class="notice info">' + esc(state.notice) + "</div>";
  if (state.tab === "fila") html += viewQueue();
  else if (state.tab === "clientes") html += viewClients();
  else if (state.tab === "importar") html += viewImport();
  else if (state.tab === "modelos") html += viewTemplates();
  else if (state.tab === "ajustes") html += viewSettings();
  html += "</main>";
  document.getElementById("app").innerHTML = html;
  bindView();
}

function statsCard() {
  var s = computeStats(state.data.contacts);
  var goal = Math.max(1, Number(state.data.settings.goal) || 200);
  var pct = Math.min(100, Math.round((s.contactedMonth / goal) * 100));
  var monthName = new Date().toLocaleDateString("pt-BR", { month: "long" });
  var html = '<section class="card">';
  html += '<div class="row"><b>Meta de ' + esc(monthName) + "</b><span class=\"grow\"></span>" +
    '<span class="muted small">' + s.contactedMonth + " de " + goal + " contatados (" + pct + "%)</span></div>";
  html += '<div class="goalbar"><div style="width:' + pct + '%"></div></div>';
  html += '<div class="stats">';
  html += '<div class="stat"><b>' + s.sentToday + "</b><span>Enviados hoje</span></div>";
  html += '<div class="stat"><b>' + s.contactedMonth + "</b><span>Contatados no mês</span></div>";
  html += '<div class="stat"><b>' + s.replies + "</b><span>Respostas</span></div>";
  html += '<div class="stat"><b>' + s.purchases + "</b><span>Compras</span></div>";
  html += '<div class="stat"><b>' + s.total + "</b><span>Total na base</span></div>";
  html += "</div></section>";
  return html;
}

function activeTemplate() {
  var t = state.data.templates.filter(function (x) { return x.id === state.data.activeTemplateId; })[0];
  return t || state.data.templates[0];
}
function currentQueueContact() {
  var list = queueList(state.data.contacts);
  return list[0] || null;
}

function viewQueue() {
  var html = statsCard();
  var s = computeStats(state.data.contacts);
  var contact = currentQueueContact();
  if (!state.data.contacts.length) {
    html += '<section class="card empty"><div class="big">👋</div>' +
      "<p><b>Sua base está vazia.</b></p>" +
      '<p>Importe uma lista de clientes (nome e telefone) para começar a fila. Depois, ajuste seu nome e o nome da loja em Ajustes para a mensagem sair prontinha.</p>' +
      '<button class="btn btn-primary" data-action="tab" data-tab="importar">Importar clientes</button></section>';
    return html;
  }
  if (!contact) {
    html += '<section class="card empty"><div class="big">🎉</div>' +
      "<p><b>Fila zerada por agora!</b></p>" +
      "<p>Ninguém pendente e nenhum retorno vencido. Quem foi enviado e não responder volta como retorno em 2 dias (e depois em 5 dias).</p>" +
      '<button class="btn" data-action="tab" data-tab="importar">Importar mais clientes</button></section>';
    return html;
  }
  if (state.queueContactId !== contact.id) {
    state.queueContactId = contact.id;
    state.queueMessage = renderTemplate(activeTemplate().body, contact, state.data.settings);
  }
  var msg = state.queueMessage;
  var main = waMainLink(contact.phone, msg);
  var isFollowup = followupDue(contact);
  html += '<section class="card">';
  html += '<div class="row space-bottom-xs">';
  html += isFollowup
    ? '<span class="chip warn">↩ Retorno — tentativa ' + (contact.attempts + 1) + "</span>"
    : '<span class="chip">Próximo da fila</span>';
  html += '<span class="chip grey">' + (s.queue + s.followups) + " aguardando</span>";
  if (contact.tag) html += '<span class="chip grey">' + esc(contact.tag) + "</span>";
  html += "</div>";
  html += '<p class="contact-name">' + esc(contact.name || "Sem nome") + "</p>";
  html += '<p class="muted contact-phone">' + esc(formatPhone(contact.phone));
  var extras = [contact.city, contact.product].filter(Boolean);
  if (extras.length) html += " · " + esc(extras.join(" · "));
  if (contact.note) html += "<br>" + esc(contact.note);
  html += "</p>";
  html += '<label class="field"><span>Modelo de mensagem</span><select id="queue-template">';
  state.data.templates.forEach(function (t) {
    html += '<option value="' + esc(t.id) + '"' + (t.id === activeTemplate().id ? " selected" : "") + ">" + esc(t.name) + "</option>";
  });
  html += "</select></label>";
  html += '<label class="field"><span>Mensagem (pode editar antes de enviar)</span>' +
    '<textarea id="queue-message" rows="5">' + esc(msg) + "</textarea></label>";
  html += '<a class="btn btn-wa" id="wa-main" href="' + esc(main.href) + '"' +
    (main.newTab ? ' target="_blank" rel="noopener"' : "") + ">Abrir no WhatsApp</a>";
  html += '<div class="altlinks">';
  html += '<a id="wa-alt-me" href="' + esc(waMeLink(contact.phone, msg)) + '" target="_blank" rel="noopener">Link alternativo (wa.me)</a>';
  html += '<a id="wa-alt-api" href="' + esc(waApiLink(contact.phone, msg)) + '" target="_blank" rel="noopener">Alternativo 2 (api.whatsapp.com)</a>';
  html += '<a id="wa-alt-web" href="' + esc(waWebLink(contact.phone, msg)) + '" target="_blank" rel="noopener">WhatsApp Web</a>';
  html += "</div>";
  html += '<div class="row space-top-sm">';
  html += '<button class="btn grow" data-action="copy-message">Copiar mensagem</button>';
  html += '<button class="btn grow" data-action="copy-number">Copiar número</button>';
  html += "</div>";
  html += '<div class="status-grid">';
  html += '<button class="btn btn-sent" data-action="mark" data-status="enviado">✓ Enviado</button>';
  html += '<button class="btn" data-action="mark" data-status="respondeu">💬 Respondeu</button>';
  html += '<button class="btn" data-action="mark" data-status="comprou">🛍 Comprou</button>';
  html += '<button class="btn" data-action="mark" data-status="nao_quer">🚫 Não quer receber</button>';
  html += '<button class="btn full-grid-row" data-action="skip">Pular por agora (volta no fim da fila)</button>';
  html += "</div>";
  html += '<p class="small muted followup-note">Ao marcar <b>Enviado</b>, se a pessoa não responder, ela volta como retorno em 2 dias; na segunda tentativa, em 5 dias.</p>';
  html += "</section>";
  return html;
}

function refreshQueueLinks() {
  var contact = currentQueueContact();
  if (!contact) return;
  var msg = state.queueMessage || "";
  var main = waMainLink(contact.phone, msg);
  var mainEl = document.getElementById("wa-main");
  if (mainEl) {
    mainEl.href = main.href;
    if (main.newTab) { mainEl.target = "_blank"; mainEl.rel = "noopener"; }
    else mainEl.removeAttribute("target");
  }
  var me = document.getElementById("wa-alt-me");
  var api = document.getElementById("wa-alt-api");
  var web = document.getElementById("wa-alt-web");
  if (me) me.href = waMeLink(contact.phone, msg);
  if (api) api.href = waApiLink(contact.phone, msg);
  if (web) web.href = waWebLink(contact.phone, msg);
}

function markStatus(contact, status) {
  var now = Date.now();
  contact.status = status;
  contact.statusAt = now;
  if (status === "enviado") {
    contact.attempts = (contact.attempts || 0) + 1;
    contact.lastSentAt = now;
    contact.contactedMonth = monthKey(new Date());
    var days = contact.attempts <= 1 ? 2 : 5;
    contact.followupAt = now + days * 24 * 60 * 60 * 1000;
  } else if (status === "respondeu" || status === "comprou") {
    contact.contactedMonth = monthKey(new Date());
    contact.followupAt = null;
  } else if (status === "nao_quer") {
    contact.followupAt = null;
  } else if (status === "pendente") {
    contact.followupAt = null;
    contact.queuedAt = now;
  }
  saveData();
}

// ---------------- clients tab ----------------
function viewClients() {
  var contacts = state.data.contacts;
  var html = '<section class="card">';
  html += "<h2>Clientes (" + contacts.length + ")</h2>";
  html += '<input id="client-search" type="search" placeholder="Buscar por nome ou telefone…" value="' + esc(state.clientSearch) + '">';
  html += '<div class="filters">';
  var filters = [["todos", "Todos"]].concat(Object.keys(STATUS_LABEL).map(function (k) { return [k, STATUS_LABEL[k]]; }));
  filters.forEach(function (f) {
    var count = f[0] === "todos" ? contacts.length : contacts.filter(function (c) { return c.status === f[0]; }).length;
    html += '<button data-action="client-filter" data-filter="' + f[0] + '" class="' + (state.clientFilter === f[0] ? "active" : "") + '">' + f[1] + " (" + count + ")</button>";
  });
  html += "</div>";
  var q = state.clientSearch.trim().toLowerCase();
  var qDigits = q.replace(/\D/g, "");
  var list = contacts.filter(function (c) {
    if (state.clientFilter !== "todos" && c.status !== state.clientFilter) return false;
    if (!q) return true;
    return (c.name || "").toLowerCase().indexOf(q) !== -1 ||
      (qDigits && c.phone.indexOf(qDigits) !== -1);
  }).sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
  if (!list.length) {
    html += '<div class="empty"><p>Nenhum cliente aqui' + (contacts.length ? " com esse filtro/busca" : " ainda") + ".</p>" +
      (contacts.length ? "" : '<button class="btn btn-primary" data-action="tab" data-tab="importar">Importar clientes</button>') + "</div>";
  } else {
    var shown = list.slice(0, 300);
    shown.forEach(function (c) {
      var msg = renderTemplate(activeTemplate().body, c, state.data.settings);
      var main = waMainLink(c.phone, msg);
      html += '<div class="client-row"><div class="info">';
      html += "<b>" + esc(c.name || "Sem nome") + "</b>";
      html += '<span class="small muted">' + esc(formatPhone(c.phone));
      if (c.city) html += " · " + esc(c.city);
      if (c.attempts) html += " · " + c.attempts + (c.attempts === 1 ? " tentativa" : " tentativas");
      if (followupDue(c)) html += " · retorno vencido";
      else if (c.status === "enviado" && c.followupAt) html += " · retorno " + fmtDate(c.followupAt);
      html += "</span></div>";
      html += '<select data-client-status="' + esc(c.id) + '" aria-label="Status de ' + esc(c.name || c.phone) + '">';
      Object.keys(STATUS_LABEL).forEach(function (k) {
        html += '<option value="' + k + '"' + (c.status === k ? " selected" : "") + ">" + STATUS_LABEL[k] + "</option>";
      });
      html += "</select>";
      html += '<a class="icon-btn" href="' + esc(main.href) + '"' + (main.newTab ? ' target="_blank" rel="noopener"' : "") +
        ' aria-label="Abrir WhatsApp de ' + esc(c.name || c.phone) + '" title="Abrir no WhatsApp">' +
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="var(--wa)"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2z"/></svg></a>';
      html += '<button class="icon-btn" data-action="delete-client" data-id="' + esc(c.id) + '" aria-label="Excluir ' + esc(c.name || c.phone) + '" title="Excluir">✕</button>';
      html += "</div>";
    });
    if (list.length > shown.length) {
      html += '<p class="small muted">Mostrando ' + shown.length + " de " + list.length + ". Use a busca para achar os demais.</p>";
    }
  }
  html += '<div class="row space-top-lg">';
  html += '<button class="btn" data-action="export-csv">Exportar CSV</button>';
  html += '<button class="btn" data-action="export-vcard">Exportar contatos (.vcf)</button>';
  html += "</div></section>";
  return html;
}

function contactsCsv(contacts) {
  function q(v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }
  var header = "nome;telefone;cidade;produto;etiqueta;status;tentativas;ultimo_envio;retorno";
  var lines = contacts.map(function (c) {
    return [c.name, formatPhone(c.phone), c.city, c.product, c.tag, STATUS_LABEL[c.status],
      String(c.attempts || 0),
      c.lastSentAt ? new Date(c.lastSentAt).toLocaleDateString("pt-BR") : "",
      c.followupAt ? new Date(c.followupAt).toLocaleDateString("pt-BR") : ""].map(q).join(";");
  });
  return "\ufeff" + [header].concat(lines).join("\n");
}
function contactsVCard(contacts) {
  return contacts.map(function (c) {
    return ["BEGIN:VCARD", "VERSION:3.0",
      "FN:" + (c.name || formatPhone(c.phone)),
      "TEL;TYPE=CELL:+" + c.phone,
      c.tag ? "CATEGORIES:" + c.tag : "",
      "END:VCARD"].filter(Boolean).join("\n");
  }).join("\n");
}

// ---------------- import tab ----------------
function viewImport() {
  var html = '<section class="card">';
  html += "<h2>Importar clientes</h2>";
  html += '<p class="muted small">Cole a lista (nome e telefone, um por linha) ou envie um arquivo CSV do sistema da loja. Telefones fixos, sem DDD e duplicados são descartados automaticamente.</p>';
  html += '<label class="field"><span>Colar lista</span>' +
    '<textarea id="import-text" rows="8" placeholder="Maria Silva - (44) 99999-8888&#10;João Santos;44988887777&#10;Ana Paula, (44) 97777-6666">' + esc(state.importText) + "</textarea></label>";
  html += '<label class="field"><span>…ou arquivo CSV / TXT</span>' +
    '<input id="import-file" type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Arquivo CSV ou TXT com a lista de clientes"></label>';
  html += '<label class="checkline"><input type="checkbox" id="import-already"' + (state.importAlready ? " checked" : "") + ">" +
    "<span>Esses clientes <b>já receberam mensagem este mês</b> (entram como contatados, fora da fila)</span></label>";
  html += '<div id="import-preview">' + importPreviewHtml() + "</div>";
  html += '<button class="btn btn-primary import-button" data-action="do-import">Importar para minha base</button>';
  html += "</section>";
  html += '<section class="card"><h2>Adicionar um cliente</h2>';
  html += '<form id="add-one-form">';
  html += '<label class="field"><span>Nome</span><input name="name" placeholder="Nome do cliente"></label>';
  html += '<label class="field"><span>Telefone com DDD</span><input name="phone" inputmode="tel" placeholder="(44) 99999-8888" required></label>';
  html += '<button class="btn full-width" type="submit">Adicionar à fila</button></form></section>';
  return html;
}
function importPreviewHtml() {
  if (!state.importText.trim()) return "";
  var rows = parseList(state.importText);
  var existing = {};
  state.data.contacts.forEach(function (c) { existing[c.phone] = true; });
  var p = previewImport(rows, existing);
  var html = '<div class="notice info import-preview">';
  html += "<b>" + p.valid + "</b> novo(s) para importar";
  if (p.dupBase) html += " · " + p.dupBase + " já está(ão) na sua base";
  if (p.dupList) html += " · " + p.dupList + " repetido(s) na lista";
  if (p.invalid.length) {
    html += " · " + p.invalid.length + " descartado(s) (fixo, sem DDD ou inválido)";
    var sample = p.invalid.slice(0, 5).map(function (r) {
      return esc((r.name || "sem nome") + " — " + (r.phone || "sem telefone"));
    }).join("<br>");
    html += '<div class="small space-top-xs">' + sample + (p.invalid.length > 5 ? "<br>…" : "") + "</div>";
  }
  html += "</div>";
  return html;
}
function doImport() {
  var rows = parseList(state.importText);
  if (!rows.length) { toast("Cole uma lista ou escolha um arquivo primeiro."); return; }
  var existing = {};
  state.data.contacts.forEach(function (c) { existing[c.phone] = true; });
  var now = Date.now();
  var added = 0;
  rows.forEach(function (row, i) {
    var phone = normalizePhone(row.phone);
    if (!phone || existing[phone]) return;
    existing[phone] = true;
    var c = {
      id: uid() + i, name: row.name || "", phone: phone,
      city: row.city || "", product: row.product || "",
      note: row.note || "", tag: row.tag || "",
      status: "pendente", attempts: 0,
      createdAt: now + i, queuedAt: now + i,
      lastSentAt: null, followupAt: null, statusAt: now, contactedMonth: null,
    };
    if (state.importAlready) {
      c.status = "enviado";
      c.attempts = 1;
      c.contactedMonth = monthKey(new Date());
    }
    state.data.contacts.push(c);
    added++;
  });
  saveData();
  state.importText = "";
  state.notice = added
    ? added + " cliente(s) importado(s) para o perfil " + state.profile.username + "."
    : "Nenhum cliente novo: todos já estavam na base ou eram inválidos.";
  state.tab = added && !state.importAlready ? "fila" : "clientes";
  state.queueContactId = null;
  render();
}

// ---------------- templates tab ----------------
function viewTemplates() {
  var html = '<section class="card">';
  html += "<h2>Modelos de mensagem</h2>";
  html += '<p class="muted small">Toque numa variável para inserir no texto, bem onde está o cursor. Na fila, a variável é trocada pelos dados de cada cliente.</p>';
  state.data.templates.forEach(function (t) {
    var isActive = t.id === activeTemplate().id;
    html += '<div class="tpl-item' + (isActive ? " active" : "") + '">';
    html += '<div class="row"><input class="grow template-name" data-tpl-name="' + esc(t.id) + '" value="' + esc(t.name) + '" aria-label="Nome do modelo">';
    if (isActive) html += '<span class="chip">Em uso na fila</span>';
    html += "</div>";
    html += '<div class="varbtns">';
    VARIABLES.forEach(function (v) {
      html += '<button type="button" data-action="insert-var" data-var="{' + v + '}" data-tpl="' + esc(t.id) + '">{' + v + "}</button>";
    });
    html += "</div>";
    html += '<textarea rows="4" data-tpl-body="' + esc(t.id) + '" aria-label="Texto do modelo ' + esc(t.name) + '">' + esc(t.body) + "</textarea>";
    html += '<div class="row space-top-sm">';
    if (!isActive) html += '<button class="btn" data-action="use-template" data-id="' + esc(t.id) + '">Usar na fila</button>';
    html += '<button class="btn btn-danger" data-action="delete-template" data-id="' + esc(t.id) + '">Excluir modelo</button>';
    html += "</div></div>";
  });
  html += '<button class="btn btn-primary full-width" data-action="new-template">+ Novo modelo</button>';
  html += '<p class="small muted">As alterações são salvas automaticamente neste aparelho.</p>';
  html += "</section>";
  return html;
}

// ---------------- settings tab ----------------
function viewSettings() {
  var st = state.data.settings;
  var html = '<section class="card"><h2>Meus dados</h2>';
  html += '<p class="small muted">Perfil: <b>' + esc(state.profile.username) + "</b> · " + state.data.contacts.length + " cliente(s) na base</p>";
  html += '<label class="field"><span>Seu nome (variável {vendedor})</span><input id="set-seller" value="' + esc(st.sellerName) + '" placeholder="Ex.: Alex"></label>';
  html += '<label class="field"><span>Nome da loja (variável {loja})</span><input id="set-store" value="' + esc(st.storeName) + '" placeholder="Ex.: Valdar Móveis"></label>';
  html += '<label class="field"><span>Meta de contatos por mês</span><input id="set-goal" type="number" min="1" max="100000" inputmode="numeric" value="' + esc(st.goal) + '"></label>';
  html += '<p class="small muted">Salvo automaticamente neste aparelho.</p></section>';

  html += '<section class="card"><h2>Backup dos meus dados</h2>';
  html += '<p class="small muted">Como os dados ficam só neste aparelho, exporte o backup de vez em quando. Para usar em outro celular, crie o perfil lá e importe o arquivo aqui em Ajustes.</p>';
  html += '<div class="row"><button class="btn btn-primary grow" data-action="export-backup">Exportar backup (.json)</button></div>';
  html += '<label class="field backup-field"><span>Importar backup (substitui os dados deste perfil)</span>' +
    '<input id="backup-file" type="file" accept=".json,application/json" aria-label="Arquivo de backup em JSON"></label>';
  html += '<div id="backup-confirm"></div></section>';

  html += '<section class="card"><h2>Senha do perfil</h2>';
  html += '<form id="change-pass-form">';
  html += '<label class="field"><span>Senha atual</span><input name="current" type="password" autocomplete="current-password" required></label>';
  html += '<label class="field"><span>Nova senha</span><input name="next" type="password" autocomplete="new-password" placeholder="Pelo menos 4 caracteres" required></label>';
  html += '<button class="btn" type="submit">Trocar senha</button></form></section>';

  html += '<section class="card"><h2>Excluir este perfil</h2>';
  html += '<p class="small muted">Apaga o perfil <b>' + esc(state.profile.username) + "</b> e todos os dados dele <b>neste aparelho</b>. Não tem como desfazer — exporte um backup antes se quiser guardar.</p>";
  html += '<div id="delete-profile-zone"><button class="btn btn-danger" data-action="delete-profile-ask">Excluir meu perfil…</button></div></section>';

  html += '<section class="card"><details class="help"><summary>Como funciona</summary>' +
    "<ul>" +
    "<li>Cada perfil é separado: clientes, fila, modelos, contador e meta são só seus.</li>" +
    "<li>Os dados ficam no navegador deste aparelho. Outro aparelho = base vazia, até você importar o backup.</li>" +
    "<li>Use sempre o mesmo navegador (Chrome ou Safari). Abrir o link dentro do WhatsApp pode apagar o perfil ao fechar; fechar e reabrir no navegador certo não apaga nada.</li>" +
    "<li>Na fila, abra o WhatsApp, envie e marque <b>Enviado</b>. Sem resposta, o cliente volta como retorno em 2 dias, depois em 5 dias.</li>" +
    "<li>Quem marcar <b>Não quer receber</b> sai da fila e não volta, mesmo se for importado de novo.</li>" +
    "</ul></details></section>";
  return html;
}

// ---------------- bindings ----------------
function insertAtCursor(textarea, text) {
  var start = textarea.selectionStart == null ? textarea.value.length : textarea.selectionStart;
  var end = textarea.selectionEnd == null ? textarea.value.length : textarea.selectionEnd;
  textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
  var pos = start + text.length;
  textarea.focus();
  try { textarea.setSelectionRange(pos, pos); } catch (e) {}
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function bindView() {
  var qMsg = document.getElementById("queue-message");
  if (qMsg) qMsg.addEventListener("input", function () {
    state.queueMessage = qMsg.value;
    refreshQueueLinks();
  });
  var qTpl = document.getElementById("queue-template");
  if (qTpl) qTpl.addEventListener("change", function () {
    state.data.activeTemplateId = qTpl.value;
    saveData();
    state.queueContactId = null; // regenera a mensagem com o novo modelo
    render();
  });
  var search = document.getElementById("client-search");
  if (search) search.addEventListener("input", function () {
    state.clientSearch = search.value;
    var pos = search.selectionStart;
    render();
    var again = document.getElementById("client-search");
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  });
  document.querySelectorAll("[data-client-status]").forEach(function (sel) {
    sel.addEventListener("change", function () {
      var c = state.data.contacts.filter(function (x) { return x.id === sel.getAttribute("data-client-status"); })[0];
      if (c) {
        markStatus(c, sel.value);
        toast((c.name || formatPhone(c.phone)) + " → " + STATUS_LABEL[sel.value]);
        render();
      }
    });
  });
  var importText = document.getElementById("import-text");
  if (importText) importText.addEventListener("input", function () {
    state.importText = importText.value;
    var pv = document.getElementById("import-preview");
    if (pv) pv.innerHTML = importPreviewHtml();
  });
  var importAlready = document.getElementById("import-already");
  if (importAlready) importAlready.addEventListener("change", function () {
    state.importAlready = importAlready.checked;
  });
  var importFile = document.getElementById("import-file");
  if (importFile) importFile.addEventListener("change", function () {
    var file = importFile.files && importFile.files[0];
    if (!file) return;
    file.text().then(function (text) {
      state.importText = text;
      render();
      toast("Arquivo carregado. Confira a prévia e toque em Importar.");
    }, function () { toast("Não consegui ler esse arquivo. Tente colar a lista."); });
  });
  var addOne = document.getElementById("add-one-form");
  if (addOne) addOne.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fd = new FormData(addOne);
    var phone = normalizePhone(fd.get("phone"));
    if (!phone) { toast("Telefone inválido: precisa de DDD + celular com 9 dígitos."); return; }
    var exists = state.data.contacts.some(function (c) { return c.phone === phone; });
    if (exists) { toast("Esse número já está na sua base."); return; }
    var now = Date.now();
    state.data.contacts.push({
      id: uid(), name: String(fd.get("name") || "").trim(), phone: phone,
      city: "", product: "", note: "", tag: "",
      status: "pendente", attempts: 0, createdAt: now, queuedAt: now,
      lastSentAt: null, followupAt: null, statusAt: now, contactedMonth: null,
    });
    saveData();
    state.notice = "Cliente adicionado à fila.";
    state.tab = "fila";
    state.queueContactId = null;
    render();
  });
  document.querySelectorAll("[data-tpl-name]").forEach(function (input) {
    input.addEventListener("input", function () {
      var t = state.data.templates.filter(function (x) { return x.id === input.getAttribute("data-tpl-name"); })[0];
      if (t) { t.name = input.value; saveData(); }
    });
  });
  document.querySelectorAll("[data-tpl-body]").forEach(function (ta) {
    ta.addEventListener("input", function () {
      var t = state.data.templates.filter(function (x) { return x.id === ta.getAttribute("data-tpl-body"); })[0];
      if (t) { t.body = ta.value; saveData(); }
    });
  });
  var seller = document.getElementById("set-seller");
  if (seller) seller.addEventListener("input", function () { state.data.settings.sellerName = seller.value; saveData(); });
  var store = document.getElementById("set-store");
  if (store) store.addEventListener("input", function () { state.data.settings.storeName = store.value; saveData(); });
  var goal = document.getElementById("set-goal");
  if (goal) goal.addEventListener("input", function () {
    var v = parseInt(goal.value, 10);
    if (v > 0) { state.data.settings.goal = v; saveData(); }
  });
  var backupFile = document.getElementById("backup-file");
  if (backupFile) backupFile.addEventListener("change", function () {
    var file = backupFile.files && backupFile.files[0];
    if (!file) return;
    file.text().then(function (text) {
      var parsed;
      try { parsed = JSON.parse(text); } catch (e) { toast("Arquivo inválido: não é um backup desta fila."); return; }
      var data = parsed && parsed.data ? parsed.data : parsed;
      if (!data || !Array.isArray(data.contacts) || !Array.isArray(data.templates)) {
        toast("Arquivo inválido: não é um backup desta fila.");
        return;
      }
      var zone = document.getElementById("backup-confirm");
      zone.innerHTML = '<div class="notice">Backup com <b>' + data.contacts.length + " cliente(s)</b>" +
        (parsed.username ? " do perfil <b>" + esc(parsed.username) + "</b>" : "") +
        ". Importar substitui os dados atuais deste perfil.</div>" +
        '<div class="row"><button class="btn btn-primary" id="backup-do">Substituir pelos dados do backup</button>' +
        '<button class="btn" id="backup-cancel">Cancelar</button></div>';
      document.getElementById("backup-cancel").addEventListener("click", function () { zone.innerHTML = ""; });
      document.getElementById("backup-do").addEventListener("click", function () {
        state.data = {
          settings: data.settings || { storeName: "", sellerName: "", goal: 200 },
          templates: data.templates.length ? data.templates : emptyData().templates,
          activeTemplateId: data.activeTemplateId || (data.templates[0] && data.templates[0].id),
          contacts: data.contacts,
        };
        saveData();
        state.notice = "Backup importado: " + data.contacts.length + " cliente(s) na base.";
        state.tab = "fila";
        state.queueContactId = null;
        render();
      });
    }, function () { toast("Não consegui ler esse arquivo."); });
  });
  var changePass = document.getElementById("change-pass-form");
  if (changePass) changePass.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fd = new FormData(changePass);
    var next = String(fd.get("next") || "");
    if (next.length < 4) { toast("A nova senha precisa ter pelo menos 4 caracteres."); return; }
    loginProfile(state.profile.username, fd.get("current")).then(function () {
      var profiles = loadProfiles();
      var me = profiles.filter(function (p) { return p.id === state.profile.id; })[0];
      var salt = uid() + uid();
      return hashPassword(salt, next).then(function (hash) {
        me.salt = salt; me.hash = hash;
        saveProfiles(profiles);
        toast("Senha trocada!");
        render();
      });
    }, function () { toast("Senha atual incorreta."); });
  });
}

// ---------------- global actions ----------------
document.addEventListener("click", function (ev) {
  var el = ev.target.closest ? ev.target.closest("[data-action]") : null;
  if (!el) return;
  var action = el.getAttribute("data-action");
  if (action === "auth-mode") { state.authMode = el.getAttribute("data-mode"); state.authError = ""; renderAuth(); }
  else if (action === "auth-pick") {
    state.authSelected = el.getAttribute("data-username");
    renderAuth();
    var pw = document.querySelector('#login-form input[name="password"]');
    if (pw) pw.focus();
  }
  else if (action === "logout") { state.notice = ""; logout(); }
  else if (action === "dismiss-webview") { state.webviewWarnDismissed = true; render(); }
  else if (action === "tab") {
    state.tab = el.getAttribute("data-tab");
    state.notice = "";
    render();
    window.scrollTo(0, 0);
  }
  else if (action === "copy-message") copyText(state.queueMessage || "", "Mensagem copiada!");
  else if (action === "copy-number") {
    var c1 = currentQueueContact();
    if (c1) copyText(formatPhone(c1.phone), "Número copiado!");
  }
  else if (action === "mark") {
    var c2 = currentQueueContact();
    if (!c2) return;
    var status = el.getAttribute("data-status");
    markStatus(c2, status);
    state.queueContactId = null;
    state.queueMessage = null;
    toast((c2.name || formatPhone(c2.phone)) + " → " + STATUS_LABEL[status]);
    render();
  }
  else if (action === "skip") {
    var c3 = currentQueueContact();
    if (!c3) return;
    if (c3.status === "pendente") { c3.queuedAt = Date.now(); saveData(); }
    else { c3.followupAt = Date.now() + 24 * 60 * 60 * 1000; saveData(); }
    state.queueContactId = null;
    state.queueMessage = null;
    render();
  }
  else if (action === "client-filter") { state.clientFilter = el.getAttribute("data-filter"); render(); }
  else if (action === "delete-client") {
    var id = el.getAttribute("data-id");
    var c4 = state.data.contacts.filter(function (x) { return x.id === id; })[0];
    if (!c4) return;
    if (el.getAttribute("data-confirm") === "1") {
      state.data.contacts = state.data.contacts.filter(function (x) { return x.id !== id; });
      saveData();
      toast("Cliente excluído.");
      render();
    } else {
      el.setAttribute("data-confirm", "1");
      el.textContent = "Excluir?";
      setTimeout(function () { render(); }, 3500);
    }
  }
  else if (action === "export-csv") {
    download("clientes-" + state.profile.username + ".csv", contactsCsv(state.data.contacts), "text/csv;charset=utf-8");
  }
  else if (action === "export-vcard") {
    download("clientes-" + state.profile.username + ".vcf", contactsVCard(state.data.contacts), "text/vcard;charset=utf-8");
  }
  else if (action === "do-import") doImport();
  else if (action === "insert-var") {
    var ta = document.querySelector('[data-tpl-body="' + el.getAttribute("data-tpl") + '"]');
    if (ta) insertAtCursor(ta, el.getAttribute("data-var"));
  }
  else if (action === "use-template") {
    state.data.activeTemplateId = el.getAttribute("data-id");
    saveData();
    state.queueContactId = null;
    render();
    toast("Modelo em uso na fila.");
  }
  else if (action === "new-template") {
    var t = { id: uid(), name: "Novo modelo", body: "Oi, {primeiro_nome}! Aqui é {vendedor}, da {loja}. " };
    state.data.templates.push(t);
    saveData();
    render();
  }
  else if (action === "delete-template") {
    if (state.data.templates.length <= 1) { toast("Precisa ficar pelo menos um modelo."); return; }
    var tid = el.getAttribute("data-id");
    state.data.templates = state.data.templates.filter(function (x) { return x.id !== tid; });
    if (state.data.activeTemplateId === tid) state.data.activeTemplateId = state.data.templates[0].id;
    saveData();
    state.queueContactId = null;
    render();
  }
  else if (action === "export-backup") {
    var payload = {
      app: "fila-de-mensagens-publica",
      version: 1,
      username: state.profile.username,
      exportedAt: new Date().toISOString(),
      data: state.data,
    };
    download("backup-fila-" + state.profile.username + ".json",
      JSON.stringify(payload, null, 2), "application/json");
    toast("Backup exportado. Guarde esse arquivo!");
  }
  else if (action === "delete-profile-ask") {
    var zone = document.getElementById("delete-profile-zone");
    zone.innerHTML = '<div class="notice error">Tem certeza? Isso apaga o perfil e todos os dados dele neste aparelho, sem volta.</div>' +
      '<div class="row"><button class="btn btn-danger" data-action="delete-profile-do">Sim, excluir tudo</button>' +
      '<button class="btn" data-action="delete-profile-cancel">Cancelar</button></div>';
  }
  else if (action === "delete-profile-cancel") render();
  else if (action === "delete-profile-do") {
    var profiles = loadProfiles().filter(function (p) { return p.id !== state.profile.id; });
    saveProfiles(profiles);
    try { localStorage.removeItem(dataKey(state.profile.id)); } catch (e) {}
    idbDel(dataKey(state.profile.id));
    state.notice = "";
    logout();
    toast("Perfil excluído deste aparelho.");
  }
});

// ---------------- init ----------------
(function init() {
  function start() {
    var sessionId = null, remembered = false;
    try { sessionId = localStorage.getItem(SESSION_KEY); remembered = !!sessionId; } catch (e) {}
    if (!sessionId) {
      try { sessionId = sessionStorage.getItem(SESSION_KEY); } catch (e) {}
    }
    if (sessionId) {
      var profile = loadProfiles().filter(function (p) { return p.id === sessionId; })[0];
      if (profile) { enterApp(profile, remembered); return; }
    }
    render();
  }
  // Se o navegador apagou o localStorage mas o espelho no IndexedDB
  // sobreviveu, restaura perfis e dados antes de mostrar a tela.
  idbGetAll().then(function (mirror) {
    try {
      var localProfiles = loadProfiles();
      if (!localProfiles.length && mirror[PROFILES_KEY]) {
        Object.keys(mirror).forEach(function (k) {
          if (k === PROFILES_KEY || k.indexOf("fmp:data:") === 0) {
            try { localStorage.setItem(k, mirror[k]); } catch (e) {}
          }
        });
      } else if (localProfiles.length) {
        // Mantém o espelho em dia (ex.: perfis criados antes desta versão)
        // e restaura dados que tenham sumido do localStorage.
        idbSet(PROFILES_KEY, localStorage.getItem(PROFILES_KEY));
        localProfiles.forEach(function (p) {
          var raw = null;
          try { raw = localStorage.getItem(dataKey(p.id)); } catch (e) {}
          if (raw) idbSet(dataKey(p.id), raw);
          else if (mirror[dataKey(p.id)]) {
            try { localStorage.setItem(dataKey(p.id), mirror[dataKey(p.id)]); } catch (e) {}
          }
        });
      }
    } catch (e) {}
    start();
  }, start);
})();
