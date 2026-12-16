"use strict";
// ------------------------------------------------------------------
// Fila de Mensagens — versão Supabase (Auth + banco de dados).
// Login com e-mail/Google; clientes, modelos, envios e configurações
// ficam no Supabase, separados por vendedor pelas regras RLS. O admin tem
// uma aba Gestor para acompanhar a equipe e distribuir sem duplicar.
// A URL e a chave pública ficam em supabase-config.js.
// ------------------------------------------------------------------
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

// ---------------- cliente Supabase ----------------
var sb = null;
var configError = "";
(function initSupabase() {
  var cfg = window.SUPABASE_CONFIG || {};
  if (!cfg.url || !cfg.publishableKey) {
    configError = "Falta configurar o Supabase em supabase-config.js (URL e chave pública).";
    return;
  }
  if (!window.supabase || !window.supabase.createClient) {
    configError = "Não consegui carregar a biblioteca do Supabase. Confira sua internet e recarregue a página.";
    return;
  }
  sb = window.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
})();

// ---------------- erros em pt-BR ----------------
function friendlyError(err) {
  var msg = String((err && err.message) || err || "");
  var code = String((err && err.code) || "");
  var low = msg.toLowerCase();
  if (code === "23505" || low.indexOf("duplicate key") !== -1) {
    return "Esse telefone já está cadastrado na loja.";
  }
  if (code === "42501" || low.indexOf("permission denied") !== -1 || low.indexOf("row-level security") !== -1) {
    return "O banco recusou a operação (permissão/RLS). Confira se o SQL do schema foi rodado e se a API de dados está ativa no Supabase.";
  }
  if (low.indexOf("invalid login credentials") !== -1) return "E-mail ou senha incorretos.";
  if (low.indexOf("email not confirmed") !== -1) {
    return "Seu e-mail ainda não foi confirmado. Abra o link que o Supabase enviou para sua caixa de entrada e depois entre aqui.";
  }
  if (low.indexOf("user already registered") !== -1 || low.indexOf("already been registered") !== -1) {
    return "Já existe uma conta com esse e-mail. Use a aba Entrar.";
  }
  if (low.indexOf("password should be at least") !== -1 || low.indexOf("weak password") !== -1) {
    return "Senha fraca ou curta demais: use pelo menos 6 caracteres.";
  }
  if (low.indexOf("invalid email") !== -1 || low.indexOf("unable to validate email") !== -1) {
    return "Esse e-mail não parece válido. Confira e tente de novo.";
  }
  if (low.indexOf("rate limit") !== -1 || low.indexOf("too many requests") !== -1) {
    return "Muitas tentativas seguidas. Espere um minutinho e tente de novo.";
  }
  if (low.indexOf("failed to fetch") !== -1 || low.indexOf("network") !== -1 || low.indexOf("load failed") !== -1) {
    return "Sem conexão com o servidor. Confira sua internet e tente de novo — nada foi perdido nesta tela.";
  }
  if (low.indexOf("jwt") !== -1 || low.indexOf("session") !== -1) {
    return "Sua sessão expirou. Saia e entre de novo.";
  }
  return msg || "Algo deu errado. Tente de novo.";
}
function inAppBrowser() {
  return /WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Messenger|MicroMessenger|; wv\)/i.test(navigator.userAgent || "");
}
function webviewWarningHtml() {
  return '<div class="notice"><b>Atenção:</b> você abriu o app dentro de outro aplicativo (ex.: WhatsApp). ' +
    "Os dados agora ficam na nuvem e não somem, mas o login pode não ficar salvo nesse modo. Toque no menu (⋮ ou ⋯) e escolha " +
    "<b>“Abrir no navegador”</b> (Chrome ou Safari) para usar sem precisar entrar toda vez.</div>";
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
  var d = String(phone || "").indexOf("55") === 0 ? String(phone).slice(2) : String(phone || "");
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
function waPhone(phone) {
  return normalizePhone(phone) || String(phone || "").replace(/\D/g, "");
}
function waApiLink(phone, msg) {
  return "https://api.whatsapp.com/send?phone=" + waPhone(phone) + "&text=" + encodeURIComponent(msg);
}
function waMeLink(phone, msg) {
  return "https://wa.me/" + waPhone(phone) + "?text=" + encodeURIComponent(msg);
}
function waWebLink(phone, msg) {
  // Mesmo formato do botão "Continuar para o WhatsApp Web" da página
  // oficial do wa.me (com barra no fim e os parâmetros type/app_absent).
  // Sem isso, o WhatsApp Web abria na tela inicial, sem entrar na conversa.
  return "https://web.whatsapp.com/send/?phone=" + waPhone(phone) +
    "&text=" + encodeURIComponent(msg) + "&type=phone_number&app_absent=0";
}
function waAppLink(phone, msg) {
  return "whatsapp://send?phone=" + waPhone(phone) + "&text=" + encodeURIComponent(msg);
}
// Botão principal: no PC, direto no aplicativo do WhatsApp instalado
// (whatsapp://send), que abre na conversa do cliente com o texto.
// Testado pelo Alex: pelo WhatsApp Web o link caía na tela inicial sem
// abrir a conversa; com o app instalado no computador, funciona.
// Sem o app instalado, usar os links alternativos abaixo do botão.
// No celular, api.whatsapp.com.
function waMainLink(phone, msg) {
  return isMobile()
    ? { href: waApiLink(phone, msg), target: null }
    : { href: waAppLink(phone, msg), target: null };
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
function computeStats(contacts, sends) {
  var mk = monthKey(new Date());
  var s = { sentToday: 0, contactedMonth: 0, replies: 0, purchases: 0, total: contacts.length, queue: 0, followups: 0 };
  (sends || []).forEach(function (send) {
    if (isToday(send.sentAt)) s.sentToday++;
  });
  contacts.forEach(function (c) {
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
function ms(iso) { return iso ? new Date(iso).getTime() : null; }
function iso(ts) { return ts ? new Date(ts).toISOString() : null; }

// ---------------- app state ----------------
var state = {
  user: null,          // {id, email} do Supabase Auth (sessão real)
  profile: null,       // perfil efetivo aberto nas abas normais
  ownProfile: null,    // perfil da conta logada (define o cargo real)
  impersonating: false, // ADM dentro do perfil de outra pessoa
  data: null,          // {settings, templates, contacts, sends, activeTemplateId}
  loading: true,
  loadError: "",
  tab: "fila",
  queueMessage: null,
  queueContactId: null,
  clientSearch: "",
  clientFilter: "todos",
  clientPage: 0,
  editingClientId: null,
  statusMenuId: null,
  importText: "",
  importAlready: false,
  authMode: "entrar",
  passwordRecovery: false,
  authError: "",
  authInfo: "",
  notice: "",
  webviewWarnDismissed: false,
  busy: false,
  manager: null,       // dados da equipe, carregados só para ADM/gestor
  managerLoading: false,
  managerError: "",
  managerImportText: "",
  managerAlready: false,
  managerSelectedOwners: null, // null = todos selecionados
  managerSearch: "",
  managerResult: "",
};
var loadedUserId = null;
var loadingUserId = null;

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
  toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3200);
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
function displayName() {
  // O cabeçalho usa o nome escolhido em Ajustes ({vendedor}), não o login.
  // O login só aparece enquanto esse campo estiver vazio.
  var chosen = state.data && state.data.settings.sellerName
    ? state.data.settings.sellerName.trim() : "";
  if (chosen) return chosen;
  if (state.profile && state.profile.username) return state.profile.username;
  if (state.profile && state.profile.email) return state.profile.email.split("@")[0];
  if (!state.impersonating && state.user && state.user.email) return state.user.email.split("@")[0];
  return "Vendedor";
}
function effectiveOwnerId() {
  return state.profile ? state.profile.id : (state.user ? state.user.id : null);
}
function isImpersonating() {
  return !!(state.impersonating && state.user && state.profile &&
    state.profile.id !== state.user.id);
}
function activeTemplateKey() {
  return "fmsb:activeTemplate:" + (effectiveOwnerId() || "anon");
}
function rememberActiveTemplate(id) {
  try { localStorage.setItem(activeTemplateKey(), id); } catch (e) {}
}
function recalledActiveTemplate() {
  try { return localStorage.getItem(activeTemplateKey()); } catch (e) { return null; }
}
function queueTemplatesKey() {
  return "fmsb:queueTemplates:" + (effectiveOwnerId() || "anon");
}
function rememberQueueTemplates(ids) {
  try { localStorage.setItem(queueTemplatesKey(), JSON.stringify(ids || [])); } catch (e) {}
}
function recalledQueueTemplates() {
  try {
    var ids = JSON.parse(localStorage.getItem(queueTemplatesKey()) || "[]");
    return Array.isArray(ids) ? ids : [];
  } catch (e) { return []; }
}
function persistTemplateInQueue(id, inQueue) {
  // Salva no banco quando a coluna in_queue existe. Se o SQL ainda não foi
  // rodado, a seleção continua salva neste aparelho como reserva.
  sb.from("templates").update({ in_queue: !!inQueue }).eq("id", id)
    .then(function () {}, function () {});
}

// ---------------- mapeamento banco <-> app ----------------
function contactFromRow(r) {
  return {
    id: r.id, ownerId: r.owner_id, name: r.name || "", phone: r.phone,
    city: r.city || "", product: r.product || "",
    note: r.note || "", tag: r.tag || "",
    status: r.status, attempts: r.attempts || 0,
    createdAt: ms(r.created_at), queuedAt: ms(r.queued_at),
    lastSentAt: ms(r.last_sent_at), followupAt: ms(r.followup_at),
    statusAt: ms(r.status_at), contactedMonth: r.contacted_month || null,
  };
}
function templateFromRow(r) {
  return {
    id: r.id, name: r.name || "Novo modelo", body: r.body || "",
    createdAt: ms(r.created_at),
    inQueue: typeof r.in_queue === "boolean" ? r.in_queue : null,
  };
}
function sendFromRow(r) {
  return { id: r.id, ownerId: r.owner_id, clientId: r.client_id, templateId: r.template_id || null, sentAt: ms(r.sent_at) };
}

// Busca todas as linhas paginando (o Supabase devolve no máximo 1000 por vez).
function fetchAll(table, orderColumn, ascending, ownerId) {
  var pageSize = 1000;
  var all = [];
  function page(from) {
    var query = sb.from(table).select("*");
    // Mesmo o admin só carrega a própria base nas abas normais. A equipe
    // inteira é buscada separadamente, apenas na aba Gestor.
    if (ownerId) query = query.eq("owner_id", ownerId);
    return query
      .order(orderColumn, { ascending: ascending !== false })
      .range(from, from + pageSize - 1)
      .then(function (res) {
        if (res.error) throw res.error;
        all = all.concat(res.data || []);
        if ((res.data || []).length === pageSize) return page(from + pageSize);
        return all;
      });
  }
  return page(0);
}

function ensureProfile(user) {
  return sb.from("profiles").select("*").eq("id", user.id).maybeSingle()
    .then(function (res) {
      if (res.error) throw res.error;
      if (res.data) return res.data;
      // Conta criada antes do trigger existir: cria o profile agora.
      var username = String(user.email || "").split("@")[0];
      return sb.from("profiles")
        .upsert({
            id: user.id, username: username, email: user.email || "",
            seller_name: firstName(username.split(/[._-]/)[0]),
          },
          { onConflict: "id", ignoreDuplicates: true })
        .then(function (res2) {
          if (res2.error) throw res2.error;
          return sb.from("profiles").select("*").eq("id", user.id).single()
            .then(function (res3) {
              if (res3.error) throw res3.error;
              return res3.data;
            });
        });
    });
}

// Carrega as abas normais de um perfil. Para vendedor/gestor/crediário é o
// próprio perfil; para o ADM pode ser o perfil de outra pessoa, sem trocar
// a sessão Auth dele. Todas as operações usam effectiveOwnerId().
function loadProfileData(profile, options) {
  options = options || {};
  state.profile = profile;
  state.impersonating = !!(state.user && profile.id !== state.user.id);
  state.loading = true;
  state.loadError = "";
  if (!options.keepTab) state.tab = options.tab || "fila";
  state.editingClientId = null;
  state.clientSearch = "";
  state.clientFilter = "todos";
  state.importText = "";
  state.importAlready = false;
  var settings = {
    storeName: profile.store_name || "",
    sellerName: profile.seller_name || "",
    goal: profile.goal || 200,
  };
  if (canUseAdminControls()) {
    if (state.tab !== "ajustes") state.tab = "gestor";
    state.data = { settings: settings };
    loadingUserId = null;
    state.loading = false;
    state.queueContactId = null;
    state.queueMessage = null;
    if (state.tab === "gestor" && !state.managerLoading) return loadManager(true);
    render();
    return Promise.resolve();
  }
  render();
  return Promise.all([
    fetchAll("clients", "queued_at", true, profile.id),
    fetchAll("templates", "created_at", true, profile.id),
    fetchAll("sends", "sent_at", false, profile.id),
  ]).then(function (results) {
    var contacts = results[0].map(contactFromRow);
    var templates = results[1].map(templateFromRow);
    var sends = results[2].map(sendFromRow);
    function finish(templatesFinal) {
      var remembered = recalledActiveTemplate();
      var activeId = templatesFinal.some(function (t) { return t.id === remembered; })
        ? remembered : (templatesFinal[0] && templatesFinal[0].id);
      var validIds = {};
      templatesFinal.forEach(function (t) { validIds[t.id] = true; });
      var fromDatabase = templatesFinal
        .filter(function (t) { return t.inQueue === true; })
        .map(function (t) { return t.id; });
      var fromDevice = recalledQueueTemplates().filter(function (id) { return validIds[id]; });
      var queueTemplateIds = fromDatabase.length ? fromDatabase : fromDevice;
      if (!queueTemplateIds.length && activeId) queueTemplateIds = [activeId];
      if (queueTemplateIds.indexOf(activeId) < 0) activeId = queueTemplateIds[0];
      rememberQueueTemplates(queueTemplateIds);
      rememberActiveTemplate(activeId);
      // Se a seleção veio do aparelho e a coluna já existe no banco,
      // sincroniza para valer também nos outros aparelhos.
      if (!fromDatabase.length && templatesFinal.some(function (t) { return t.inQueue !== null; })) {
        queueTemplateIds.forEach(function (id) { persistTemplateInQueue(id, true); });
      }
      state.data = {
        settings: settings,
        templates: templatesFinal,
        contacts: contacts,
        sends: sends,
        activeTemplateId: activeId,
        queueTemplateIds: queueTemplateIds,
      };
      loadingUserId = null;
      state.loading = false;
      state.queueContactId = null;
      state.queueMessage = null;
      render();
    }
    if (templates.length) { finish(templates); return null; }
    // Primeira entrada neste perfil: cria os modelos sugeridos para ele.
    var rows = SUGGESTED_TEMPLATES.map(function (t) {
      return { owner_id: profile.id, name: t.name, body: t.body };
    });
    return sb.from("templates").insert(rows).select("*")
      .then(function (res) {
        if (res.error) throw res.error;
        finish((res.data || []).map(templateFromRow)
          .sort(function (a, b) { return a.createdAt - b.createdAt; }));
      });
  }).catch(function (err) {
    loadingUserId = null;
    state.loading = false;
    state.loadError = friendlyError(err);
    render();
  });
}
function reloadEffectiveData(options) {
  if (!state.profile) return Promise.resolve();
  options = options || {};
  if (options.keepTab == null) options.keepTab = true;
  return loadProfileData(state.profile, options);
}
function loadUserData(user, force) {
  // Recarregar durante a sessão preserva o perfil aberto pelo ADM.
  if (force && state.user && state.user.id === user.id && state.profile) {
    return reloadEffectiveData({ keepTab: true });
  }
  if (!force && (loadedUserId === user.id || loadingUserId === user.id)) return Promise.resolve();
  loadingUserId = user.id;
  state.user = { id: user.id, email: user.email || "" };
  state.loading = true;
  state.loadError = "";
  render();
  return ensureProfile(user)
    .then(function (profile) {
      state.ownProfile = profile;
      loadedUserId = user.id;
      return loadProfileData(profile, { tab: state.tab === "gestor" ? "gestor" : "fila" });
    })
    .catch(function (err) {
      loadingUserId = null;
      state.loading = false;
      state.loadError = friendlyError(err);
      render();
    });
}

function handleSession(session) {
  if (session && session.user && state.passwordRecovery) {
    state.user = { id: session.user.id, email: session.user.email || "" };
    state.loading = false;
    render();
    return;
  }
  if (session && session.user) {
    if (loadedUserId !== session.user.id) loadUserData(session.user);
  } else {
    state.user = null;
    state.profile = null;
    state.ownProfile = null;
    state.impersonating = false;
    state.data = null;
    state.manager = null;
    state.managerLoading = false;
    state.managerError = "";
    state.managerImportText = "";
    state.managerSelectedOwners = null;
    state.managerSearch = "";
    state.managerResult = "";
    if (state.tab === "gestor") state.tab = "fila";
    loadedUserId = null;
    loadingUserId = null;
    state.loading = false;
    render();
  }
}

// ---------------- auth ----------------
var LOGO_SVG = '<svg viewBox="0 0 64 64" width="76" height="76" aria-hidden="true">' +
  '<rect x="22" y="6" width="34" height="26" rx="9" fill="#464646"/>' +
  '<rect x="17" y="11" width="34" height="26" rx="9" fill="#696969"/>' +
  '<path d="M15 11h22a9 9 0 0 1 9 9v12a9 9 0 0 1-9 9H27l-12 12V41a9 9 0 0 1-9-9V20a9 9 0 0 1 9-9z" fill="#f0f0f0"/>' +
  '<rect x="17" y="20" width="20" height="5" rx="2.5" fill="#191919"/>' +
  '<rect x="17" y="29" width="14" height="5" rx="2.5" fill="#191919"/>' +
  '<circle cx="46" cy="44" r="11" fill="#25d366"/>' +
  '<path d="M40.5 44.5l3.8 3.8 7-8" fill="none" stroke="#0a2814" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function renderLoading() {
  document.getElementById("app").innerHTML =
    '<div class="auth"><div class="logo">' + LOGO_SVG + "</div>" +
    "<h1>Fila de Mensagens</h1>" +
    '<div class="loading-box"><div class="spinner"></div><p>Carregando sua base…</p></div></div>';
}
function renderLoadError() {
  document.getElementById("app").innerHTML =
    '<div class="auth"><div class="logo">' + LOGO_SVG + "</div>" +
    "<h1>Fila de Mensagens</h1>" +
    '<div class="notice error"><b>Não consegui carregar seus dados.</b><br>' + esc(state.loadError) + "</div>" +
    '<button class="btn btn-primary full-width" data-action="retry-load">Tentar de novo</button>' +
    '<div class="forgot-line"><button class="btn btn-ghost" data-action="logout">Sair e entrar com outra conta</button></div></div>';
}

function renderAuth() {
  var mode = state.authMode;
  var html = '<div class="auth">';
  html += '<div class="logo">' + LOGO_SVG + "</div>";
  html += "<h1>Fila de Mensagens</h1>";
  html += '<p class="muted">Prospecção de clientes pelo WhatsApp, um por vez, com mensagem pronta. Cada vendedor tem sua própria base, fila, modelos e meta — guardados na nuvem, acessíveis de qualquer aparelho.</p>';
  if (configError) html += '<div class="notice error">' + esc(configError) + "</div>";
  if (inAppBrowser()) html += webviewWarningHtml();
  html += '<div class="tabs-auth" role="tablist">';
  html += '<button type="button" data-action="auth-mode" data-mode="entrar" class="' + (mode === "entrar" ? "active" : "") + '">Entrar</button>';
  html += '<button type="button" data-action="auth-mode" data-mode="criar" class="' + (mode === "criar" ? "active" : "") + '">Criar conta</button>';
  html += "</div>";
  if (state.authInfo) html += '<div class="notice info">' + esc(state.authInfo) + "</div>";
  if (state.authError) html += '<div class="notice error">' + esc(state.authError) + "</div>";
  html += '<button class="btn google-button" type="button" data-action="google-login">' +
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.1 3.7-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5l-3.9 3C3.2 21.3 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4l-3.9-3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l3.9-3z"/><path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.2 2.7 1.3 6.6l3.9 3c.9-2.8 3.6-4.9 6.8-4.9z"/></svg>' +
    "<span>Continuar com Google</span></button>";
  html += '<div class="auth-divider"><span>ou use e-mail e senha</span></div>';
  if (mode === "entrar") {
    html += '<form id="login-form" novalidate>';
    html += '<label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email" placeholder="seu@email.com" required></label>';
    html += '<label class="field"><span>Senha</span><input name="password" type="password" autocomplete="current-password" placeholder="Sua senha" required></label>';
    html += '<button class="btn btn-primary full-width" type="submit">Entrar</button>';
    html += '<div class="forgot-line"><button class="btn btn-ghost" type="button" data-action="forgot-password">Esqueci minha senha</button></div>';
    html += "</form>";
  } else {
    html += '<form id="create-form" novalidate>';
    html += '<label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email" placeholder="seu@email.com" required></label>';
    html += '<label class="field"><span>Senha</span><input name="password" type="password" autocomplete="new-password" placeholder="Pelo menos 6 caracteres" required></label>';
    html += '<label class="field"><span>Repita a senha</span><input name="password2" type="password" autocomplete="new-password" placeholder="Repita a senha" required></label>';
    html += '<button class="btn btn-primary full-width" type="submit">Criar minha conta</button>';
    html += '<p class="small muted">Cada vendedor cria a própria conta com o próprio e-mail. Se o sistema pedir confirmação, abra o link enviado para seu e-mail e depois entre aqui.</p></form>';
  }
  html += "</div>";
  document.getElementById("app").innerHTML = html;
  function authBusy(form, label) {
    var btn = form.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = label; }
  }
  function authFail(err) {
    state.authError = friendlyError(err);
    renderAuth();
  }
  var loginForm = document.getElementById("login-form");
  if (loginForm) loginForm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!sb) { authFail(configError); return; }
    var fd = new FormData(loginForm);
    var email = String(fd.get("email") || "").trim();
    var password = String(fd.get("password") || "");
    if (!email || !password) {
      state.authError = "Preencha o e-mail e a senha para entrar.";
      renderAuth();
      return;
    }
    state.authError = "";
    authBusy(loginForm, "Entrando…");
    sb.auth.signInWithPassword({ email: email, password: password })
      .then(function (res) {
        if (res.error) { authFail(res.error); return; }
        state.authInfo = "";
        // onAuthStateChange carrega os dados; chamamos também por garantia.
        if (res.data && res.data.session) handleSession(res.data.session);
      }, authFail);
  });
  var createForm = document.getElementById("create-form");
  if (createForm) createForm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!sb) { authFail(configError); return; }
    var fd = new FormData(createForm);
    var email = String(fd.get("email") || "").trim();
    var password = String(fd.get("password") || "");
    var password2 = String(fd.get("password2") || "");
    if (!email || !password || !password2) {
      state.authError = "Preencha o e-mail e a senha (duas vezes) para criar a conta.";
      renderAuth();
      return;
    }
    if (password.length < 6) {
      state.authError = "A senha precisa ter pelo menos 6 caracteres.";
      renderAuth();
      return;
    }
    if (password !== password2) {
      state.authError = "As senhas não conferem. Digite a mesma senha nos dois campos.";
      renderAuth();
      return;
    }
    state.authError = "";
    authBusy(createForm, "Criando conta…");
    sb.auth.signUp({
      email: email,
      password: password,
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    }).then(function (res) {
      if (res.error) { authFail(res.error); return; }
      if (res.data && res.data.session) {
        state.authInfo = "";
        handleSession(res.data.session);
        toast("Conta criada. Bem-vindo(a)!");
      } else {
        // Confirmação de e-mail ligada no Supabase.
        state.authMode = "entrar";
        state.authInfo = "Conta criada! Enviamos um link de confirmação para " + email +
          ". Abra seu e-mail, clique no link e depois entre aqui com e-mail e senha. (Confira também a caixa de spam.)";
        renderAuth();
      }
    }, authFail);
  });
}


// ---------------- painel do gestor ----------------
var ROLE_LABEL = {
  admin: "ADM",
  gestor: "Gestor",
  vendedor: "Vendedor",
  crediario: "Crediário",
};
function ownRole() {
  return state.ownProfile ? state.ownProfile.role : null;
}
function isAdmin() {
  return ownRole() === "admin";
}
function canUseAdminControls() {
  // Controles exclusivos do ADM só aparecem no perfil do próprio ADM.
  // Dentro do perfil de outra pessoa, a tela acompanha o cargo dela.
  return isAdmin() && !isImpersonating();
}
function canManager() {
  return ownRole() === "admin" || ownRole() === "gestor";
}
function showManagerTab() {
  // A aba acompanha o perfil aberto: some dentro de Vendedor/Crediário,
  // aparece como Gestor dentro de um Gestor e como Adm no perfil do ADM.
  return canManager() && !!state.profile &&
    (state.profile.role === "admin" || state.profile.role === "gestor");
}
function managerTabLabel() {
  return !isImpersonating() && isAdmin() ? "Adm" : "Gestor";
}
function roleLabel(role) {
  return ROLE_LABEL[role] || "Vendedor";
}
function profileDisplayName(profile) {
  if (!profile) return "Vendedor";
  return (profile.seller_name || "").trim() || profile.username ||
    String(profile.email || "").split("@")[0] || "Vendedor";
}
function managerSelectedIds() {
  if (!state.manager) return [];
  var all = state.manager.profiles.filter(function (p) { return p.role !== "admin"; }).map(function (p) { return p.id; });
  if (!state.managerSelectedOwners) return all;
  return all.filter(function (id) { return state.managerSelectedOwners[id]; });
}
function loadManager(force, refreshOwnData) {
  if (!canManager() || state.managerLoading) return Promise.resolve();
  if (state.manager && !force) return Promise.resolve();
  var user = state.user;
  var profileData = state.data;
  var ownerId = effectiveOwnerId();
  var previous = state.manager;
  var now = new Date();
  var year = now.getFullYear(), month = now.getMonth(), day = now.getDate();
  state.managerLoading = true;
  state.managerError = "";
  if (state.tab === "gestor") render();
  return Promise.all([
    fetchAll("profiles", "created_at", true),
    sb.rpc("manager_team_totals", {
      p_month: monthKey(now),
      p_month_start: iso(new Date(year, month, 1).getTime()),
      p_next_month: iso(new Date(year, month + 1, 1).getTime()),
      p_today_start: iso(new Date(year, month, day).getTime()),
      p_today_end: iso(new Date(year, month, day, 23, 59, 59).getTime()),
      p_tomorrow: iso(new Date(year, month, day + 1).getTime()),
    }),
    refreshOwnData && ownerId && !canUseAdminControls() ? Promise.all([
      fetchAll("clients", "queued_at", true, ownerId),
      fetchAll("sends", "sent_at", false, ownerId),
    ]) : null,
  ]).then(function (results) {
    if (state.user !== user) return;
    if (results[1].error) throw results[1].error;
    state.manager = {
      profiles: results[0], totals: results[1].data || {},
      search: null, duplicates: null, preview: null,
    };
    state.managerLoading = false;
    if (results[2] && profileData && state.data === profileData) {
      profileData.contacts = results[2][0].map(contactFromRow);
      profileData.sends = results[2][1].map(sendFromRow);
      state.queueContactId = null;
      state.queueMessage = null;
    }
    if (state.tab !== "gestor") return;
    render();
    if (state.managerSearch.trim()) {
      var searchPage = previous && previous.search && previous.search.page;
      loadManagerList("search", searchPage || 0);
    }
    if (previous && previous.duplicates) loadManagerList("duplicates", previous.duplicates.page);
    if (state.managerImportText.trim()) checkManagerPreview();
  }).catch(function (err) {
    if (state.user !== user) return;
    state.managerLoading = false;
    state.managerError = friendlyError(err);
    if (state.tab === "gestor") render();
  });
}
function managerStatsFor(profile) {
  var stats = Object.assign({
    total: 0, queue: 0, sentToday: 0, contactedMonth: 0, replies: 0, purchases: 0, followups: 0,
  }, state.manager.totals[profile.id]);
  stats.conversion = stats.contactedMonth
    ? Math.round((stats.purchases / stats.contactedMonth) * 1000) / 10
    : null;
  return stats;
}
function managerProfileById(id) {
  if (!state.manager) return null;
  return state.manager.profiles.filter(function (p) { return p.id === id; })[0] || null;
}
function managerTransferControls(client) {
  var html = '<div class="manager-transfer">';
  html += '<select data-manager-target="' + esc(client.id) + '" aria-label="Transferir ' +
    esc(client.name || formatPhone(client.phone)) + ' para">';
  state.manager.profiles.filter(function (profile) { return profile.role !== "admin" || profile.id === client.ownerId; }).forEach(function (profile) {
    html += '<option value="' + esc(profile.id) + '"' +
      (profile.id === client.ownerId ? " selected" : "") + ">" +
      esc(profileDisplayName(profile)) + "</option>";
  });
  html += "</select>";
  html += '<button class="btn" data-action="manager-transfer" data-id="' + esc(client.id) + '">Transferir</button>';
  html += "</div>";
  return html;
}
function managerClientRow(client, allowDelete) {
  var owner = managerProfileById(client.ownerId);
  var html = '<div class="manager-client">';
  html += '<div class="manager-client-info"><b>' + esc(client.name || "Sem nome") + "</b>";
  html += '<span class="small muted">' + esc(formatPhone(client.phone)) +
    " · " + esc(STATUS_LABEL[client.status] || client.status) +
    " · com " + esc(profileDisplayName(owner)) +
    (client.city ? " · " + esc(client.city) : "") +
    (client.tag ? " · " + esc(client.tag) : "") + "</span></div>";
  html += managerTransferControls(client);
  if (allowDelete) {
    html += '<button class="btn btn-danger manager-delete" data-action="manager-delete-duplicate" data-id="' +
      esc(client.id) + '">Excluir esta cópia</button>';
  }
  html += "</div>";
  return html;
}
var MANAGER_PAGE_SIZE = 25;
var managerSearchTimer, managerPreviewTimer;

function updateManagerSection(id, html) {
  var section = document.getElementById(id);
  if (section) section.innerHTML = html;
}
function loadManagerList(kind, page) {
  var manager = state.manager;
  if (!manager || !canManager()) return;
  var search = kind === "search";
  var query = state.managerSearch.trim();
  if (search && !query) {
    manager.search = null;
    updateManagerSection("manager-search-results", managerListHtml(kind));
    return;
  }
  var request = { page: page, loading: true, rows: [] };
  manager[kind] = request;
  var id = "manager-" + kind + "-results";
  updateManagerSection(id, managerListHtml(kind));
  var params = { p_offset: page * MANAGER_PAGE_SIZE };
  if (search) params.p_query = query;
  return sb.rpc(search ? "manager_search_clients" : "manager_duplicate_clients", params)
    .then(function (res) {
      if (res.error) throw res.error;
      if (state.manager !== manager || manager[kind] !== request) return;
      var rows = res.data || [];
      if (!rows.length && page) return loadManagerList(kind, page - 1);
      request.more = rows.length > MANAGER_PAGE_SIZE;
      request.rows = rows.slice(0, MANAGER_PAGE_SIZE).map(function (row) {
        return search ? contactFromRow(row) : {
          phone: row.phone, clients: row.clients.map(contactFromRow),
        };
      });
    }).catch(function (err) {
      request.error = friendlyError(err);
    }).then(function () {
      request.loading = false;
      if (state.manager === manager && manager[kind] === request) {
        updateManagerSection(id, managerListHtml(kind));
      }
    });
}
function managerListHtml(kind) {
  var list = state.manager[kind];
  var search = kind === "search";
  function pageButton(page, label) {
    return '<button class="btn" data-action="manager-list" data-list="' + kind +
      '" data-page="' + page + '">' + label + '</button>';
  }
  if (!list) return search
    ? '<p class="small muted">Digite para localizar um cliente em qualquer base.</p>'
    : pageButton(0, "Ver duplicados");
  if (list.loading) return '<p class="small muted" role="status">Carregando…</p>';
  if (list.error) return '<p class="notice error">' + esc(list.error) + "</p>" +
    pageButton(list.page, "Tentar de novo");
  if (!list.rows.length) return '<p class="small muted">' +
    (search ? "Nenhum cliente da equipe encontrado." : "Nenhum telefone duplicado encontrado.") + "</p>";
  var html = list.rows.map(function (row) {
    if (search) return managerClientRow(row, false);
    return '<div class="manager-duplicate"><b>' + esc(formatPhone(row.phone)) + "</b>" +
      row.clients.map(function (client) { return managerClientRow(client, true); }).join("") + "</div>";
  }).join("");
  if (list.page || list.more) {
    html += '<div class="row">' + (list.page ? pageButton(list.page - 1, "Anterior") : "") +
      '<span class="pagination-info small muted">Página ' + (list.page + 1) + "</span>" +
      (list.more ? pageButton(list.page + 1, "Próxima") : "") + "</div>";
  }
  return html;
}
function managerListedClient(id, duplicates) {
  var list = state.manager[duplicates ? "duplicates" : "search"];
  if (!list || !list.rows) return null;
  var rows = duplicates ? list.rows.flatMap(function (group) { return group.clients; }) : list.rows;
  return rows.find(function (contact) { return contact.id === id; });
}
function checkManagerPreview() {
  clearTimeout(managerPreviewTimer);
  var manager = state.manager;
  if (!manager) return;
  var userId = state.user.id;
  var rows = parseList(state.managerImportText);
  var request = { rows: rows, pending: true };
  manager.preview = request;
  updateManagerSection("manager-import-preview", managerImportPreviewHtml());
  if (!rows.length) return;
  managerPreviewTimer = setTimeout(function () {
    if (state.manager !== manager || manager.preview !== request) return;
    existingPhones(rows.map(function (row) { return normalizePhone(row.phone); }), userId)
      .then(function (found) { request.found = found; })
      .catch(function (err) { request.error = friendlyError(err); })
      .then(function () {
        request.pending = false;
        if (state.manager === manager && manager.preview === request) {
          updateManagerSection("manager-import-preview", managerImportPreviewHtml());
        }
      });
  }, 300);
}
function managerImportPreviewHtml() {
  if (!state.managerImportText.trim() || !state.manager) return "";
  var preview = state.manager.preview;
  if (!preview) return "";
  if (!preview.rows.length) return '<p class="small muted">Nenhum contato reconhecido na lista.</p>';
  if (preview.pending) return '<p class="small muted" role="status">Conferindo telefones…</p>';
  if (preview.error) return '<p class="notice error">Não consegui conferir a prévia: ' +
    esc(preview.error) + '</p><button class="btn" data-action="manager-preview">Tentar de novo</button>';
  var p = previewImport(preview.rows, preview.found);
  var selected = managerSelectedIds().length;
  var html = '<div class="notice info import-preview">';
  html += "<b>" + p.valid + "</b> novo(s) para distribuir";
  if (selected > 1) html += " em rodízio entre " + selected + " pessoas";
  else if (selected === 1) html += " para a pessoa selecionada";
  if (p.dupBase) html += " · " + p.dupBase + " já está(ão) na loja e será(ão) pulado(s)";
  if (p.dupList) html += " · " + p.dupList + " repetido(s) na lista";
  if (p.invalid.length) html += " · " + p.invalid.length + " inválido(s)";
  html += "</div>";
  return html;
}
function viewManager() {
  if (!canManager()) {
    return '<section class="card empty"><p><b>Área do gestor.</b></p>' +
      '<p>Seu cargo é ' + esc(roleLabel(ownRole())) +
      ', então você vê somente a sua base.</p></section>';
  }
  if (state.managerLoading && !state.manager) {
    return '<section class="card loading-box"><div class="spinner"></div>' +
      "<p>Carregando dados da equipe…</p></section>";
  }
  if (state.managerError && !state.manager) {
    return '<section class="card"><h2>Gestor</h2>' +
      '<div class="notice error">' + esc(state.managerError) + "</div>" +
      '<p class="small muted">Confira se o SQL de consultas do painel foi executado no Supabase.</p>' +
      '<button class="btn btn-primary" data-action="manager-refresh">Tentar de novo</button></section>';
  }
  if (!state.manager) {
    return '<section class="card loading-box"><div class="spinner"></div>' +
      "<p>Preparando o painel do gestor…</p></section>";
  }

  var profiles = state.manager.profiles;
  var selectedIds = managerSelectedIds();
  var html = '<section class="card">';
  if (state.managerError) html += '<p class="notice error">' + esc(state.managerError) + "</p>";
  html += '<div class="row"><h2 class="grow">Equipe</h2>' +
    '<button class="btn" data-action="manager-refresh"' +
    (state.managerLoading ? " disabled" : "") + ">" +
    (state.managerLoading ? "Atualizando…" : "Atualizar") + "</button></div>";
  html += '<p class="small muted">Números de cada pessoa da equipe (Gestor, Vendedor e Crediário). Conversão = compras do mês ÷ contatados no mês.' +
    (canUseAdminControls() ? " Como ADM, você pode mudar cargos e entrar em qualquer perfil." : " Como Gestor, você distribui e transfere clientes, mas não muda cargos nem entra em perfil alheio.") +
    "</p>";
  html += '<div class="manager-sellers">';
  profiles.filter(function (profile) { return profile.role !== "admin"; }).forEach(function (profile) {
    var s = managerStatsFor(profile);
    html += '<article class="manager-seller">';
    html += '<div class="row"><b class="grow">' + esc(profileDisplayName(profile)) + "</b>" +
      '<span class="chip' + (profile.role === "admin" || profile.role === "gestor" ? "" : " grey") + '">' +
      esc(roleLabel(profile.role)) + "</span></div>";
    if (profile.email) html += '<p class="small muted manager-email">' + esc(profile.email) + "</p>";
    html += '<div class="manager-metrics">';
    html += '<div><b>' + s.total + "</b><span>Base</span></div>";
    html += '<div><b>' + s.queue + "</b><span>Na fila</span></div>";
    html += '<div><b>' + s.sentToday + "</b><span>Enviados hoje</span></div>";
    html += '<div><b>' + s.contactedMonth + "</b><span>Contatados no mês</span></div>";
    html += '<div><b>' + s.replies + "</b><span>Respondeu</span></div>";
    html += '<div><b>' + s.purchases + "</b><span>Comprou</span></div>";
    html += '<div><b>' + (s.conversion === null ? "—" : String(s.conversion).replace(".", ",") + "%") +
      "</b><span>Conversão</span></div>";
    html += "</div>";
    if (s.followups) {
      html += '<p class="small muted">' + s.followups + " retorno(s) vencido(s) aguardando.</p>";
    }
    if (canUseAdminControls()) {
      html += '<div class="manager-admin-actions">';
      if (profile.role === "admin") {
        html += '<p class="small muted">ADM máximo do projeto. Este cargo não pode ser alterado pelo app.</p>';
      } else {
        html += '<label class="field manager-role-field"><span>Cargo</span>' +
          '<select data-manager-role="' + esc(profile.id) + '" aria-label="Cargo de ' +
          esc(profileDisplayName(profile)) + '">' +
          ["gestor", "vendedor", "crediario"].map(function (role) {
            return '<option value="' + role + '"' +
              (profile.role === role ? " selected" : "") + ">" +
              esc(roleLabel(role)) + "</option>";
          }).join("") + "</select></label>";
      }
      if (profile.id !== state.user.id) {
        html += '<button class="btn" data-action="enter-profile" data-id="' +
          esc(profile.id) + '">Entrar neste perfil</button>';
      } else {
        html += '<span class="chip grey">Seu perfil</span>';
      }
      html += "</div>";
    }
    html += "</article>";
  });
  html += "</div></section>";

  html += '<section class="card"><h2>Importar e distribuir sem duplicar</h2>';
  html += '<p class="small muted">Cole a lista ou envie CSV/TXT. Telefones que já estiverem com qualquer pessoa da equipe são pulados. Com várias pessoas marcadas, a distribuição é em rodízio, um cliente para cada uma; com uma só marcada, vai tudo para ela.</p>';
  html += '<fieldset class="manager-fieldset"><legend>Quem recebe os clientes</legend>';
  profiles.filter(function (profile) { return profile.role !== "admin"; }).forEach(function (profile) {
    var checked = selectedIds.indexOf(profile.id) !== -1;
    html += '<label class="checkline"><input type="checkbox" data-manager-owner="' +
      esc(profile.id) + '"' + (checked ? " checked" : "") + "><span><b>" +
      esc(profileDisplayName(profile)) + "</b> (" +
      esc(roleLabel(profile.role)) + ")</span></label>";
  });
  html += "</fieldset>";
  html += '<label class="field"><span>Colar lista</span>' +
    '<textarea id="manager-import-text" rows="8" placeholder="Maria Silva - (44) 99999-8888&#10;João Santos;44988887777">' +
    esc(state.managerImportText) + "</textarea></label>";
  html += '<label class="field"><span>…ou arquivo CSV / TXT</span>' +
    '<input id="manager-import-file" type="file" accept=".csv,.txt,text/csv,text/plain" ' +
    'aria-label="Arquivo CSV ou TXT para distribuir"></label>';
  html += '<p class="small muted">Se o seletor de arquivo não abrir no aparelho, cole a lista no campo acima: o resultado é o mesmo.</p>';
  html += '<label class="checkline"><input type="checkbox" id="manager-import-already"' +
    (state.managerAlready ? " checked" : "") + ">" +
    "<span>Esses clientes <b>já receberam mensagem este mês</b> (entram como contatados, fora da fila)</span></label>";
  html += '<div id="manager-import-preview">' + managerImportPreviewHtml() + "</div>";
  if (state.managerResult) {
    html += '<div class="notice info">' + esc(state.managerResult) + "</div>";
  }
  html += '<button class="btn btn-primary import-button" data-action="manager-distribute">Distribuir clientes</button>';
  html += "</section>";

  html += '<section class="card"><h2>Telefones duplicados antigos</h2>' +
    '<p class="small muted">Confira qual cópia deve ficar, transfira ou exclua a cópia escolhida.</p>' +
    '<div id="manager-duplicates-results">' + managerListHtml("duplicates") + "</div></section>";

  html += '<section class="card"><h2>Buscar e transferir cliente</h2>';
  html += '<input id="manager-search" type="search" placeholder="Buscar por nome, telefone ou pessoa da equipe…" value="' +
    esc(state.managerSearch) + '">';
  html += '<div id="manager-search-results" aria-live="polite">' +
    managerListHtml("search") + "</div></section>";
  return html;
}
function doManagerDistribute(btn) {
  if (!canManager() || state.busy || state.managerLoading || !state.manager) return;
  var ownerIds = managerSelectedIds();
  if (!ownerIds.length) { toast("Selecione pelo menos uma pessoa para receber."); return; }
  var rows = parseList(state.managerImportText);
  if (!rows.length) { toast("Cole uma lista ou escolha um arquivo primeiro."); return; }
  var payload = rows.map(function (row) {
    return {
      name: row.name || "",
      phone: normalizePhone(row.phone) || row.phone || "",
      city: row.city || "",
      product: row.product || "",
      note: row.note || "",
      tag: row.tag || "Distribuição do gestor",
    };
  });
  state.busy = true;
  if (btn) { btn.disabled = true; btn.textContent = "Distribuindo…"; }
  sb.rpc("import_clients_distributed", {
    p_rows: payload,
    p_owner_ids: ownerIds,
    p_already_contacted: state.managerAlready,
    p_contacted_month: state.managerAlready ? monthKey(new Date()) : null,
  }).then(function (res) {
    if (res.error) throw res.error;
    var result = res.data || {};
    var perOwner = (result.per_owner || []).map(function (item) {
      return profileDisplayName(managerProfileById(item.owner_id)) + ": " + item.inserted;
    }).join(" · ");
    var skipped = Number(result.skipped_existing || 0) +
      Number(result.skipped_duplicate_list || 0) +
      Number(result.skipped_invalid || 0);
    state.managerResult =
      Number(result.inserted || 0) + " cliente(s) distribuído(s)" +
      (perOwner ? " (" + perOwner + ")" : "") +
      ". Pulados: " + skipped +
      " (" + Number(result.skipped_existing || 0) + " já na loja, " +
      Number(result.skipped_duplicate_list || 0) + " repetidos na lista, " +
      Number(result.skipped_invalid || 0) + " inválidos).";
    state.managerImportText = "";
    state.busy = false;
    toast("Distribuição concluída.");
    return loadManager(true, ownerIds.indexOf(effectiveOwnerId()) !== -1);
  }).catch(function (err) {
    state.busy = false;
    toast("Não consegui distribuir: " + friendlyError(err));
    render();
  });
}

// ---------------- app shell ----------------
var NAV = [
  { id: "fila", label: "Fila", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>' },
  { id: "clientes", label: "Clientes", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 15.3c2 .6 3.5 2.2 4 4.7"/></svg>' },
  { id: "importar", label: "Importar", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5M4 19h16"/></svg>' },
  { id: "modelos", label: "Modelos", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg>' },
  { id: "gestor", label: "Gestor", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>' },
  { id: "ajustes", label: "Ajustes", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>' },
];

function renderRecovery() {
  var html = '<div class="auth"><div class="logo">' + LOGO_SVG + "</div>";
  html += "<h1>Nova senha</h1>";
  html += '<p class="muted">Você abriu o link de redefinição enviado para seu e-mail. Escolha a nova senha da sua conta.</p>';
  if (state.authError) html += '<div class="notice error">' + esc(state.authError) + "</div>";
  html += '<form id="recovery-form" novalidate>';
  html += '<label class="field"><span>Nova senha</span><input name="next" type="password" autocomplete="new-password" placeholder="Pelo menos 6 caracteres" required></label>';
  html += '<label class="field"><span>Repita a nova senha</span><input name="next2" type="password" autocomplete="new-password" placeholder="Repita a nova senha" required></label>';
  html += '<button class="btn btn-primary full-width" type="submit">Salvar nova senha e entrar</button></form></div>';
  document.getElementById("app").innerHTML = html;
  var form = document.getElementById("recovery-form");
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fd = new FormData(form);
    var next = String(fd.get("next") || "");
    if (next.length < 6) { state.authError = "A nova senha precisa ter pelo menos 6 caracteres."; renderRecovery(); return; }
    if (next !== String(fd.get("next2") || "")) { state.authError = "As senhas não conferem."; renderRecovery(); return; }
    var btn = form.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
    sb.auth.updateUser({ password: next }).then(function (res) {
      if (res.error) { state.authError = friendlyError(res.error); renderRecovery(); return; }
      state.passwordRecovery = false;
      state.authError = "";
      toast("Senha redefinida!");
      if (state.user) loadUserData(state.user, true);
    }, function (err) { state.authError = friendlyError(err); renderRecovery(); });
  });
}

function render() {
  if (state.passwordRecovery && state.user) { renderRecovery(); return; }
  if (state.loading) { renderLoading(); return; }
  if (!state.user) { renderAuth(); return; }
  if (state.loadError || !state.data) { renderLoadError(); return; }
  var html = "";
  var adminOnly = canUseAdminControls();
  if (adminOnly && state.tab !== "ajustes") state.tab = "gestor";
  if (state.tab === "gestor" && !showManagerTab()) state.tab = "fila";
  html += '<nav class="mainnav"><div class="inner">';
  NAV.filter(function (n) {
    if (adminOnly) return n.id === "gestor" || n.id === "ajustes";
    return n.id !== "gestor" || showManagerTab();
  }).forEach(function (n) {
    var label = n.id === "gestor" ? managerTabLabel() : n.label;
    html += '<button data-action="tab" data-tab="' + n.id + '" class="' + (state.tab === n.id ? "active" : "") + '">' + n.icon + "<span>" + label + "</span></button>";
  });
  html += "</div></nav>";
  html += '<main class="wrap">';
  if (isImpersonating()) {
    html += '<div class="notice impersonating-banner"><div><b>Você está dentro do perfil de ' +
      esc(displayName()) + " (" + esc(roleLabel(state.profile.role)) + ").</b><br>" +
      '<span class="small">Fila, clientes, importação, modelos, ajustes, backup e exclusões valem para este perfil. Sua sessão continua sendo a do ADM.</span></div>' +
      '<button class="btn" data-action="exit-profile">Voltar ao meu perfil</button></div>';
  }
  if (inAppBrowser() && !state.webviewWarnDismissed) {
    html += '<div class="notice"><b>Atenção:</b> você abriu o app dentro de outro aplicativo (ex.: WhatsApp). ' +
      "Os dados ficam na nuvem e não somem, mas o login pode não ficar salvo nesse modo. Toque no menu (⋮ ou ⋯), escolha " +
      "<b>“Abrir no navegador”</b> (Chrome ou Safari) e use sempre esse navegador." +
      '<div class="row space-top-sm"><button class="btn" data-action="dismiss-webview">Entendi</button></div></div>';
  }
  if (state.notice) html += '<div class="notice info">' + esc(state.notice) + "</div>";
  if (state.tab === "fila") html += viewQueue();
  else if (state.tab === "clientes") html += viewClients();
  else if (state.tab === "importar") html += viewImport();
  else if (state.tab === "modelos") html += viewTemplates();
  else if (state.tab === "gestor") html += viewManager();
  else if (state.tab === "ajustes") html += viewSettings();
  html += "</main>";
  var sub = [roleLabel(state.profile.role), (state.data.settings.storeName || "").trim()].filter(Boolean).join(" · ");
  html += '<footer class="profilebar"><div class="profilebar-inner">';
  html += '<span class="profile-left"><span class="avatar" aria-hidden="true">' + esc(displayName().charAt(0).toUpperCase()) + "</span>";
  html += '<span class="who-wrap"><span class="who">' + esc(displayName()) + "</span>" +
    (sub ? '<span class="who-sub">' + esc(sub) + "</span>" : "") + "</span></span>";
  var brandIcon = document.querySelector('link[rel="icon"]').getAttribute("href");
  html += '<span class="brand-center"><img src="' + esc(brandIcon) + '" alt="" width="34" height="34" /><span class="brand-name">Fila de Mensagens</span></span>';
  html += '<button class="btn logout-button" data-action="logout">Sair</button>';
  html += "</div></footer>";
  document.getElementById("app").innerHTML = html;
  bindView();
}

function statsCard() {
  var s = computeStats(state.data.contacts, state.data.sends);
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

function queueTemplates() {
  var ids = state.data.queueTemplateIds || [];
  var selected = state.data.templates.filter(function (t) { return ids.indexOf(t.id) >= 0; });
  return selected.length ? selected : state.data.templates.slice(0, 1);
}
function activeTemplate() {
  var selected = queueTemplates();
  var t = selected.filter(function (x) { return x.id === state.data.activeTemplateId; })[0];
  return t || selected[0] || state.data.templates[0];
}
function orderedQueueTemplates() {
  var activeId = activeTemplate() && activeTemplate().id;
  return queueTemplates()
    .map(function (t, index) { return { template: t, index: index }; })
    .sort(function (a, b) {
      var rankA = a.template.id === activeId ? 0 : 1;
      var rankB = b.template.id === activeId ? 0 : 1;
      return rankA - rankB || a.index - b.index;
    })
    .map(function (item) { return item.template; });
}
function orderedTemplatesForModels() {
  var activeId = activeTemplate() && activeTemplate().id;
  var selectedIds = queueTemplates().map(function (t) { return t.id; });
  return state.data.templates
    .map(function (t, index) { return { template: t, index: index }; })
    .sort(function (a, b) {
      function rank(item) {
        if (item.template.id === activeId) return 0;
        if (selectedIds.indexOf(item.template.id) >= 0) return 1;
        return 2;
      }
      return rank(a) - rank(b) || a.index - b.index;
    })
    .map(function (item) { return item.template; });
}
function currentQueueContact() {
  var list = queueList(state.data.contacts);
  return list[0] || null;
}

function viewQueue() {
  var html = statsCard();
  var s = computeStats(state.data.contacts, state.data.sends);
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
  queueTemplates().forEach(function (t) {
    html += '<option value="' + esc(t.id) + '"' + (t.id === activeTemplate().id ? " selected" : "") + ">" + esc(t.name) + "</option>";
  });
  html += "</select></label>";
  html += '<div class="field"><div class="field-head"><span>Mensagem (pode editar antes de enviar)</span>' +
    '<button type="button" class="btn btn-copy" data-action="copy-message">Copiar mensagem</button></div>' +
    '<textarea id="queue-message" rows="5">' + esc(msg) + "</textarea></div>";
  html += '<a class="btn btn-wa" id="wa-main" href="' + esc(main.href) + '"' +
    (main.target ? ' target="' + main.target + '" rel="noopener"' : "") + ">Abrir no WhatsApp</a>";
  html += '<a class="btn btn-alt" id="wa-alt-me" href="' + esc(waMeLink(contact.phone, msg)) +
    '" target="_blank" rel="noopener">Link alternativo (wa.me)</a>';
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
    if (main.target) { mainEl.target = main.target; mainEl.rel = "noopener"; }
    else mainEl.removeAttribute("target");
  }
  var me = document.getElementById("wa-alt-me");
  if (me) me.href = waMeLink(contact.phone, msg);
}

// Marca status gravando no Supabase. Só muda a tela depois que o banco
// confirma; se falhar, mantém tudo como estava e avisa.
function markStatus(contact, status) {
  if (status === "enviado") {
    var template = activeTemplate();
    var ownerId = contact.ownerId || effectiveOwnerId();
    var profileData = state.data;
    return sb.rpc("record_client_send", {
      p_client_id: contact.id,
      p_owner_id: ownerId,
      p_template_id: template ? template.id : null,
      p_contacted_month: monthKey(new Date()),
    }).then(function (res) {
      if (res.error) throw res.error;
      if (state.data !== profileData) return;
      Object.assign(contact, contactFromRow(res.data.client));
      profileData.sends.unshift(sendFromRow(res.data.send));
    });
  }

  var now = Date.now();
  var patch = { status: status, status_at: iso(now) };
  var local = { status: status, statusAt: now };
  if (status === "respondeu" || status === "comprou") {
    patch.contacted_month = monthKey(new Date());
    patch.followup_at = null;
    local.contactedMonth = patch.contacted_month;
    local.followupAt = null;
  } else if (status === "nao_quer") {
    patch.followup_at = null;
    local.followupAt = null;
  } else if (status === "pendente") {
    patch.followup_at = null;
    patch.queued_at = iso(now);
    local.followupAt = null;
    local.queuedAt = now;
  }
  return sb.from("clients").update(patch).eq("id", contact.id)
    .then(function (res) {
      if (res.error) throw res.error;
      Object.assign(contact, local);
    });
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
    var pageSize = 15;
    var totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    if (state.clientPage >= totalPages) state.clientPage = totalPages - 1;
    if (state.clientPage < 0) state.clientPage = 0;
    var shown = list.slice(state.clientPage * pageSize, state.clientPage * pageSize + pageSize);
    shown.forEach(function (c) {
      var msg = renderTemplate(activeTemplate().body, c, state.data.settings);
      var main = waMainLink(c.phone, msg);
      html += '<div class="client-row"><div class="client-head"><div class="info">';
      html += "<b>" + esc(c.name || "Sem nome") + "</b>";
      html += '<span class="small muted">' + esc(formatPhone(c.phone));
      if (c.city) html += " · " + esc(c.city);
      if (c.attempts) html += " · " + c.attempts + (c.attempts === 1 ? " tentativa" : " tentativas");
      if (followupDue(c)) html += " · retorno vencido";
      else if (c.status === "enviado" && c.followupAt) html += " · retorno " + fmtDate(c.followupAt);
      html += "</span></div>";
      html += '<div class="status-wrap">';
      html += '<button type="button" class="status-chip status-' + esc(c.status) + '" data-action="status-menu" data-id="' + esc(c.id) +
        '" aria-haspopup="listbox" aria-expanded="' + (state.statusMenuId === c.id) + '" aria-label="Status de ' + esc(c.name || c.phone) + '">' +
        esc(STATUS_LABEL[c.status]) + "</button>";
      if (state.statusMenuId === c.id) {
        html += '<div class="status-menu" role="listbox">';
        Object.keys(STATUS_LABEL).forEach(function (k) {
          html += '<button type="button" class="status-option status-' + k + (c.status === k ? " current" : "") +
            '" data-action="status-pick" data-id="' + esc(c.id) + '" data-status="' + k + '" role="option" aria-selected="' + (c.status === k) + '">' +
            '<span class="status-dot"></span>' + STATUS_LABEL[k] +
            (c.status === k ? '<span class="status-check">✓</span>' : "") + "</button>";
        });
        html += "</div>";
      }
      html += "</div></div>";
      html += '<div class="client-note-row">';
      html += '<input class="client-note' + (c.note ? "" : " empty-note") + '" data-client-note="' + esc(c.id) +
        '" value="' + esc(c.note) + '" placeholder="✎ Sem observação — clique para adicionar" aria-label="Observação de ' + esc(c.name || c.phone) + '">';
      html += '<a class="icon-btn" href="' + esc(main.href) + '"' + (main.target ? ' target="' + main.target + '" rel="noopener"' : "") +
        ' aria-label="Abrir WhatsApp de ' + esc(c.name || c.phone) + '" title="Abrir no WhatsApp">' +
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="var(--wa)"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2z"/></svg></a>';
      html += '<a class="btn client-wa-web" href="' + esc(waWebLink(c.phone, msg)) +
        '" target="_blank" rel="noopener" aria-label="Abrir WhatsApp Web de ' + esc(c.name || c.phone) +
        '">WhatsApp Web</a>';
      html += '<button class="icon-btn" data-action="edit-client" data-id="' + esc(c.id) + '" aria-label="Editar ' + esc(c.name || c.phone) + '" title="Editar">✎</button>';
      html += '<button class="icon-btn" data-action="delete-client" data-id="' + esc(c.id) + '" aria-label="Excluir ' + esc(c.name || c.phone) + '" title="Excluir">✕</button>';
      html += "</div>";
      if (state.editingClientId === c.id) {
        html += '<form class="edit-client-form" data-edit-form="' + esc(c.id) + '">';
        html += '<label class="field"><span>Nome</span><input name="name" value="' + esc(c.name) + '"></label>';
        html += '<label class="field"><span>Telefone com DDD</span><input name="phone" inputmode="tel" value="' + esc(formatPhone(c.phone)) + '" required></label>';
        html += '<label class="field"><span>Cidade</span><input name="city" value="' + esc(c.city) + '"></label>';
        html += '<label class="field"><span>Produto / interesse</span><input name="product" value="' + esc(c.product) + '"></label>';
        html += '<label class="field"><span>Etiqueta</span><input name="tag" value="' + esc(c.tag) + '"></label>';
        html += '<label class="field"><span>Observação</span><input name="note" value="' + esc(c.note) + '"></label>';
        html += '<div class="row"><button class="btn btn-primary grow" type="submit">Salvar</button>' +
          '<button class="btn grow" type="button" data-action="edit-client-cancel">Cancelar</button></div></form>';
      }
    });
    if (totalPages > 1) {
      html += '<div class="pagination">';
      html += '<button class="btn" data-action="client-page" data-page="prev"' + (state.clientPage === 0 ? " disabled" : "") + ">‹ Anterior</button>";
      html += '<span class="pagination-info small muted">Página ' + (state.clientPage + 1) + " de " + totalPages + " · " + list.length + " clientes</span>";
      html += '<button class="btn" data-action="client-page" data-page="next"' + (state.clientPage >= totalPages - 1 ? " disabled" : "") + ">Próxima ›</button>";
      html += "</div>";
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
  html += '<p class="muted small">Cole a lista (nome e telefone, um por linha) ou envie um arquivo CSV do sistema da loja. Telefones fixos, sem DDD, duplicados e números que já estejam com outra pessoa da equipe são pulados automaticamente.</p>';
  html += '<label class="field"><span>Colar lista</span>' +
    '<textarea id="import-text" rows="8" placeholder="Maria Silva - (44) 99999-8888&#10;João Santos;44988887777&#10;Ana Paula, (44) 97777-6666">' + esc(state.importText) + "</textarea></label>";
  html += '<label class="field"><span>…ou arquivo CSV / TXT</span>' +
    '<input id="import-file" type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Arquivo CSV ou TXT com a lista de clientes"></label>';
  html += '<label class="checkline"><input type="checkbox" id="import-already"' + (state.importAlready ? " checked" : "") + ">" +
    "<span>Esses clientes <b>já receberam mensagem este mês</b> (entram como contatados, fora da fila)</span></label>";
  html += '<div id="import-preview">' + importPreviewHtml() + "</div>";
  html += '<button class="btn btn-primary import-button" data-action="do-import">' +
    (isImpersonating() ? "Importar para a base de " + esc(displayName()) : "Importar para minha base") +
    "</button>";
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
  html += "<b>" + p.valid + "</b> novo(s) nesta base para conferir";
  html += " · telefone de outra pessoa da equipe também é pulado na importação";
  if (p.dupBase) html += " · " + p.dupBase + " já está(ão) nesta base";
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

// Consulta no banco se os telefones já existem em qualquer conta da loja.
// A RPC devolve só telefone + se é do próprio usuário, sem revelar dono,
// nome ou outros dados de clientes de outro vendedor.
function existingPhones(phones, ownerId) {
  ownerId = ownerId || effectiveOwnerId();
  var unique = [];
  var seen = {};
  (phones || []).forEach(function (phone) {
    if (phone && !seen[phone]) { seen[phone] = true; unique.push(phone); }
  });
  if (!unique.length) return Promise.resolve({});
  var found = {};
  var batches = [];
  for (var i = 0; i < unique.length; i += 1000) batches.push(unique.slice(i, i + 1000));
  return batches.reduce(function (chain, batch) {
    return chain.then(function () {
      return sb.rpc("existing_phones_for_owner", { p_phones: batch, p_owner_id: ownerId }).then(function (res) {
        if (res.error) throw res.error;
        (res.data || []).forEach(function (row) {
          found[row.phone] = { mine: !!row.mine };
        });
      });
    });
  }, Promise.resolve()).then(function () { return found; });
}
function doImport(btn) {
  if (state.busy) return;
  var rows = parseList(state.importText);
  if (!rows.length) { toast("Cole uma lista ou escolha um arquivo primeiro."); return; }
  var seen = {};
  var payload = [];
  var invalid = 0;
  var duplicateList = 0;
  rows.forEach(function (row) {
    var phone = normalizePhone(row.phone);
    if (!phone) { invalid++; return; }
    if (seen[phone]) { duplicateList++; return; }
    seen[phone] = true;
    payload.push({
      name: row.name || "", phone: phone,
      city: row.city || "", product: row.product || "",
      note: row.note || "", tag: row.tag || "",
    });
  });
  if (!payload.length) {
    state.notice = "Nenhum cliente novo: todos eram inválidos ou repetidos na lista.";
    state.tab = "clientes";
    render();
    return;
  }
  state.busy = true;
  if (btn) { btn.disabled = true; btn.textContent = "Importando " + payload.length + " cliente(s)…"; }
  // A mesma RPC da distribuição garante, no banco, que telefone de outro
  // vendedor seja pulado sem revelar de quem ele é.
  sb.rpc("import_clients_distributed", {
    p_rows: payload,
    p_owner_ids: [effectiveOwnerId()],
    p_already_contacted: state.importAlready,
    p_contacted_month: state.importAlready ? monthKey(new Date()) : null,
  }).then(function (res) {
    if (res.error) throw res.error;
    var result = res.data || {};
    var inserted = Number(result.inserted || 0);
    var skippedExisting = Number(result.skipped_existing || 0);
    var skipped = skippedExisting + duplicateList + invalid +
      Number(result.skipped_duplicate_list || 0) + Number(result.skipped_invalid || 0);
    state.importText = "";
    state.notice = inserted
      ? inserted + " cliente(s) importado(s) para a base de " + displayName() +
        (skipped ? ". " + skipped + " pulado(s), incluindo " + skippedExisting +
          " que já estava(m) cadastrado(s) na loja." : ".")
      : "Nenhum cliente novo: " + skippedExisting +
        " já estava(m) cadastrado(s) na loja e os demais eram repetidos ou inválidos.";
    state.tab = inserted && !state.importAlready ? "fila" : "clientes";
    state.queueContactId = null;
    state.queueMessage = null;
    // Recarrega a própria base para refletir exatamente o que o banco aceitou.
    return loadUserData(state.user, true).then(function () { state.busy = false; });
  }).catch(function (err) {
    state.busy = false;
    toast("Não consegui importar: " + friendlyError(err));
    render(); // mantém o texto colado para tentar de novo
  });
}

// ---------------- templates tab ----------------
function viewTemplates() {
  var html = '<section class="card">';
  html += "<h2>Modelos de mensagem</h2>";
  html += '<p class="muted small">Toque numa variável para inserir no texto, bem onde está o cursor. Só os modelos marcados para a fila aparecem na seleção da aba Fila, e sempre fica pelo menos um.</p>';
  var selectedIds = queueTemplates().map(function (t) { return t.id; });
  orderedTemplatesForModels().forEach(function (t) {
    var isActive = t.id === activeTemplate().id;
    var inQueue = selectedIds.indexOf(t.id) >= 0;
    html += '<div class="tpl-item' + (inQueue ? " active" : "") + '">';
    html += '<div class="row"><input class="grow template-name" data-tpl-name="' + esc(t.id) + '" value="' + esc(t.name) + '" aria-label="Nome do modelo">';
    if (isActive) html += '<span class="chip">Selecionado na fila</span>';
    else if (inQueue) html += '<span class="chip">Na fila</span>';
    html += "</div>";
    html += '<div class="varbtns">';
    VARIABLES.forEach(function (v) {
      html += '<button type="button" data-action="insert-var" data-var="{' + v + '}" data-tpl="' + esc(t.id) + '">{' + v + "}</button>";
    });
    html += "</div>";
    html += '<textarea rows="4" data-tpl-body="' + esc(t.id) + '" aria-label="Texto do modelo ' + esc(t.name) + '">' + esc(t.body) + "</textarea>";
    html += '<div class="row space-top-sm">';
    if (!inQueue) html += '<button class="btn" data-action="use-template" data-id="' + esc(t.id) + '">Usar na fila</button>';
    else if (selectedIds.length > 1) html += '<button class="btn" data-action="remove-template-from-queue" data-id="' + esc(t.id) + '">Remover da fila</button>';
    html += '<button class="btn btn-danger" data-action="delete-template" data-id="' + esc(t.id) + '">Excluir modelo</button>';
    html += "</div></div>";
  });
  html += '<button class="btn btn-primary full-width" data-action="new-template">+ Novo modelo</button>';
  html += '<p class="small muted">As alterações são salvas automaticamente na nuvem.</p>';
  html += "</section>";
  return html;
}

// Salva modelo com um pequeno atraso (enquanto digita), sem travar a tela.
var templateSaveTimers = {};
function scheduleTemplateSave(t) {
  clearTimeout(templateSaveTimers[t.id]);
  templateSaveTimers[t.id] = setTimeout(function () {
    sb.from("templates").update({ name: t.name, body: t.body }).eq("id", t.id)
      .then(function (res) {
        if (res.error) toast("Não consegui salvar o modelo: " + friendlyError(res.error));
      }, function (err) {
        toast("Não consegui salvar o modelo: " + friendlyError(err));
      });
  }, 700);
}

// ---------------- settings tab ----------------
function viewSettings() {
  var st = state.data.settings;
  var impersonating = isImpersonating();
  var adminOnly = canUseAdminControls();
  var html = '<section class="card"><h2>' + (impersonating ? "Dados deste perfil" : "Meus dados") + "</h2>";
  html += '<p class="small muted">Conta: <b>' + esc(state.profile.email || state.user.email) + "</b>" +
    (adminOnly ? "" : " · " + state.data.contacts.length + " cliente(s) na base") + "</p>";
  html += '<label class="field"><span>' + (adminOnly ? "Seu nome" : "Seu nome (variável {vendedor})") +
    '</span><input id="set-seller" value="' + esc(st.sellerName) + '" placeholder="Ex.: Alex"></label>';
  html += '<label class="field"><span>' + (adminOnly ? "Nome da loja" : "Nome da loja (variável {loja})") +
    '</span><input id="set-store" value="' + esc(st.storeName) + '" placeholder="Ex.: Valdar Móveis"></label>';
  if (!adminOnly) {
    html += '<label class="field"><span>Meta de contatos por mês</span><input id="set-goal" type="number" min="1" max="100000" inputmode="numeric" value="' + esc(st.goal) + '"></label>';
  }
  html += '<p class="small muted">Salvo automaticamente na nuvem para este perfil, em qualquer aparelho.</p></section>';

  if (!adminOnly) {
    html += '<section class="card"><h2>Backup ' +
      (impersonating ? "deste perfil" : "dos meus dados") + "</h2>";
    html += '<p class="small muted">Os dados já ficam na nuvem, mas exportar um backup de vez em quando continua sendo uma boa segurança. Importar um backup substitui clientes, modelos e histórico ' +
      (impersonating ? "deste perfil" : "desta conta") + " pelos dados do arquivo.</p>";
    html += '<div class="row"><button class="btn btn-primary grow" data-action="export-backup">Exportar backup (.json)</button></div>';
    html += '<label class="field backup-field"><span>Importar backup (substitui os dados deste perfil)</span>' +
      '<input id="backup-file" type="file" accept=".json,application/json" aria-label="Arquivo de backup em JSON"></label>';
    html += '<div id="backup-confirm"></div></section>';
  }

  if (!impersonating) {
    html += '<section class="card"><h2>Senha da conta</h2>';
    html += '<form id="change-pass-form">';
    html += '<label class="field"><span>Senha atual</span><input name="current" type="password" autocomplete="current-password" required></label>';
    html += '<label class="field"><span>Nova senha</span><input name="next" type="password" autocomplete="new-password" placeholder="Pelo menos 6 caracteres" required></label>';
    html += '<button class="btn" type="submit">Trocar senha</button></form></section>';
  } else {
    html += '<section class="card"><h2>Senha da conta</h2>';
    html += '<p class="small muted">Você está operando o perfil de outra pessoa como ADM. A troca de senha fica oculta aqui para não trocar a sua senha por engano; a senha desta pessoa só pode ser alterada por ela ou por recuperação de senha no Supabase.</p></section>';
  }

  if (adminOnly) return html;

  html += '<section class="card"><h2>' +
    (impersonating ? "Excluir dados ou conta deste perfil" : "Excluir meus dados") + "</h2>";
  html += '<p class="small muted">Apaga todos os clientes, modelos e histórico ' +
    (impersonating
      ? "do perfil de <b>" + esc(displayName()) + "</b>"
      : "da conta <b>" + esc(state.user.email) + "</b>") +
    " no banco" +
    (impersonating
      ? ". <b>Excluir dados</b> mantém a conta de login da pessoa; <b>Excluir conta</b> apaga também o login e o perfil, e você volta automaticamente para o seu perfil de ADM"
      : " e sai do app. A conta continua existindo (dá para entrar de novo com a base vazia)") +
    ". Não tem como desfazer — exporte um backup antes se quiser guardar.</p>";
  html += '<div id="delete-data-zone"><div class="row">' +
    '<button class="btn btn-danger" data-action="delete-data-ask">' +
    (impersonating ? "Excluir dados deste perfil…" : "Excluir meus dados…") +
    "</button>" +
    (impersonating && isAdmin()
      ? '<button class="btn btn-danger" data-action="delete-account-ask">Excluir conta…</button>'
      : "") +
    "</div></div></section>";

  html += '<section class="card"><details class="help"><summary>Como funciona</summary>' +
    "<ul>" +
     "<li>Cargos: ADM acessa e edita tudo e pode entrar em qualquer perfil; Gestor acompanha a equipe e distribui/transfere clientes; Vendedor e Crediário veem somente a própria base, fila, modelos, contador e meta.</li>" +
    "<li>Um telefone já cadastrado com outra pessoa da equipe é pulado na importação, sem revelar de quem ele é.</li>" +
    "<li>Os dados ficam na nuvem: entre com o mesmo e-mail e senha em qualquer celular ou PC e a base está lá.</li>" +
    "<li>Na fila, abra o WhatsApp, envie e marque <b>Enviado</b>. Sem resposta, o cliente volta como retorno em 2 dias, depois em 5 dias.</li>" +
    "<li>Quem marcar <b>Não quer receber</b> sai da fila e não volta, mesmo se for importado de novo.</li>" +
    "</ul></details></section>";
  return html;
}

var settingsSaveTimer = null;
function scheduleSettingsSave() {
  clearTimeout(settingsSaveTimer);
  var ownerId = effectiveOwnerId();
  var st = {
    sellerName: state.data.settings.sellerName,
    storeName: state.data.settings.storeName,
    goal: state.data.settings.goal,
  };
  settingsSaveTimer = setTimeout(function () {
    sb.from("profiles").update({
      seller_name: st.sellerName,
      store_name: st.storeName,
      goal: Math.max(1, Number(st.goal) || 200),
    }).eq("id", ownerId)
      .then(function (res) {
        if (res.error) toast("Não consegui salvar os dados: " + friendlyError(res.error));
        else if (state.profile && state.profile.id === ownerId) {
          state.profile.seller_name = st.sellerName;
          state.profile.store_name = st.storeName;
          state.profile.goal = st.goal;
          if (state.ownProfile && state.ownProfile.id === state.profile.id) {
            state.ownProfile.seller_name = st.sellerName;
            state.ownProfile.store_name = st.storeName;
            state.ownProfile.goal = st.goal;
          }
          if (state.manager) {
            var mp = managerProfileById(ownerId);
            if (mp) {
              mp.seller_name = st.sellerName;
              mp.store_name = st.storeName;
              mp.goal = st.goal;
            }
          }
        }
      }, function (err) {
        toast("Não consegui salvar os dados: " + friendlyError(err));
      });
  }, 700);
}

// ---------------- backup ----------------
function exportBackup() {
  var payload = {
    app: "fila-de-mensagens",
    version: 2,
    email: state.profile.email || (isImpersonating() ? "" : state.user.email),
    username: displayName(),
    exportedAt: new Date().toISOString(),
    data: {
      settings: state.data.settings,
      templates: state.data.templates,
      activeTemplateId: state.data.activeTemplateId,
      queueTemplateIds: state.data.queueTemplateIds || [],
      contacts: state.data.contacts,
      sends: state.data.sends,
    },
  };
  var safeName = displayName().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  download("backup-fila-" + safeName + ".json",
    JSON.stringify(payload, null, 2), "application/json");
  toast("Backup exportado. Guarde esse arquivo!");
}

// Substitui os dados da conta pelos do backup (aceita backup da versão
// antiga, que ficava no aparelho, e da versão nova).
function importBackup(data, btn) {
  if (state.busy) return;
  state.busy = true;
  if (btn) { btn.disabled = true; btn.textContent = "Importando backup…"; }
  var ownerId = effectiveOwnerId();
  var templateIdMap = {}; // id no arquivo -> id novo no banco
  var clientIdMap = {};
  function batches(rows, size) {
    var out = [];
    for (var i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
    return out;
  }
  function insertBatches(table, rows) {
    var inserted = [];
    return batches(rows, 500).reduce(function (chain, batch) {
      return chain.then(function () {
        return sb.from(table).insert(batch).select("*").then(function (res) {
          if (res.error) throw res.error;
          inserted = inserted.concat(res.data || []);
        });
      });
    }, Promise.resolve()).then(function () { return inserted; });
  }
  var backupPhones = (data.contacts || [])
    .map(function (c) { return normalizePhone(c.phone); })
    .filter(Boolean);
  var skippedOtherSeller = 0;
  // 0) confere telefones de outros vendedores ANTES de apagar qualquer dado.
  existingPhones(backupPhones, ownerId)
    .then(function (found) {
      data.contacts = (data.contacts || []).filter(function (c) {
        var phone = normalizePhone(c.phone);
        var existing = phone && found[phone];
        if (existing && !existing.mine) { skippedOtherSeller++; return false; }
        return true;
      });
      // 1) apaga o que existe (envios primeiro, por causa das referências)
      return sb.from("sends").delete().eq("owner_id", ownerId);
    })
    .then(function (res) { if (res.error) throw res.error;
      return sb.from("clients").delete().eq("owner_id", ownerId); })
    .then(function (res) { if (res.error) throw res.error;
      return sb.from("templates").delete().eq("owner_id", ownerId); })
    .then(function (res) {
      if (res.error) throw res.error;
      // 2) modelos
      var tplRows = (data.templates || []).map(function (t) {
        return { owner_id: ownerId, name: t.name || "Novo modelo", body: t.body || "" };
      });
      if (!tplRows.length) tplRows = SUGGESTED_TEMPLATES.map(function (t) {
        return { owner_id: ownerId, name: t.name, body: t.body };
      });
      return insertBatches("templates", tplRows);
    })
    .then(function (insertedTemplates) {
      (data.templates || []).forEach(function (t, i) {
        if (t.id && insertedTemplates[i]) templateIdMap[t.id] = insertedTemplates[i].id;
      });
      if (data.activeTemplateId && templateIdMap[data.activeTemplateId]) {
        rememberActiveTemplate(templateIdMap[data.activeTemplateId]);
      }
      var importedQueueIds = (data.queueTemplateIds || [])
        .map(function (id) { return templateIdMap[id]; })
        .filter(Boolean);
      if (!importedQueueIds.length && data.activeTemplateId && templateIdMap[data.activeTemplateId]) {
        importedQueueIds = [templateIdMap[data.activeTemplateId]];
      }
      if (!importedQueueIds.length && insertedTemplates.length) {
        importedQueueIds = [insertedTemplates[0].id];
      }
      rememberQueueTemplates(importedQueueIds);
      importedQueueIds.forEach(function (id) { persistTemplateInQueue(id, true); });
      // 3) clientes (deduplicando por telefone)
      var seen = {};
      var clientRows = [];
      var oldIdsInOrder = [];
      (data.contacts || []).forEach(function (c) {
        var phone = normalizePhone(c.phone);
        if (!phone || seen[phone]) return;
        seen[phone] = true;
        oldIdsInOrder.push(c.id || null);
        clientRows.push({
          owner_id: ownerId,
          name: c.name || "", phone: phone,
          city: c.city || "", product: c.product || "",
          note: c.note || "", tag: c.tag || "",
          status: STATUS_LABEL[c.status] ? c.status : "pendente",
          attempts: Math.max(0, Number(c.attempts) || 0),
          queued_at: iso(c.queuedAt || c.createdAt || Date.now()),
          last_sent_at: iso(c.lastSentAt),
          followup_at: iso(c.followupAt),
          status_at: iso(c.statusAt || Date.now()),
          contacted_month: /^\d{4}-\d{2}$/.test(c.contactedMonth || "") ? c.contactedMonth : null,
        });
      });
      return insertBatches("clients", clientRows).then(function (insertedClients) {
        // insert devolve na ordem enviada; casa pelo telefone por segurança
        var byPhone = {};
        insertedClients.forEach(function (r) { byPhone[r.phone] = r.id; });
        clientRows.forEach(function (row, i) {
          if (oldIdsInOrder[i]) clientIdMap[oldIdsInOrder[i]] = byPhone[row.phone];
        });
        return insertedClients.length;
      });
    })
    .then(function (clientCount) {
      // 4) histórico de envios, se o backup tiver
      var sendRows = (data.sends || [])
        .filter(function (s) { return clientIdMap[s.clientId]; })
        .map(function (s) {
          return {
            owner_id: ownerId,
            client_id: clientIdMap[s.clientId],
            template_id: templateIdMap[s.templateId] || null,
            sent_at: iso(s.sentAt || Date.now()),
          };
        });
      return insertBatches("sends", sendRows).then(function () { return clientCount; });
    })
    .then(function (clientCount) {
      // 5) configurações
      var st = data.settings || {};
      return sb.from("profiles").update({
        seller_name: st.sellerName || "",
        store_name: st.storeName || "",
        goal: Math.max(1, Number(st.goal) || 200),
      }).eq("id", ownerId).then(function (res) {
        if (res.error) throw res.error;
        return clientCount;
      });
    })
    .then(function (clientCount) {
      state.busy = false;
      state.notice = "Backup importado: " + clientCount + " cliente(s) na base." +
        (skippedOtherSeller
          ? " " + skippedOtherSeller + " telefone(s) foram pulados por já estarem com outra pessoa da equipe."
          : "");
      state.tab = "fila";
      return loadUserData(state.user, true);
    })
    .catch(function (err) {
      state.busy = false;
      toast("Falha ao importar o backup: " + friendlyError(err) + " Recarregando o que ficou no banco…");
      loadUserData(state.user, true);
    });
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
    rememberActiveTemplate(qTpl.value);
    state.queueContactId = null; // regenera a mensagem com o novo modelo
    render();
  });
  var search = document.getElementById("client-search");
  if (search) search.addEventListener("input", function () {
    state.clientSearch = search.value;
    state.clientPage = 0;
    var pos = search.selectionStart;
    render();
    var again = document.getElementById("client-search");
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  });
  document.querySelectorAll("[data-client-note]").forEach(function (input) {
    input.addEventListener("change", function () {
      var c = state.data.contacts.filter(function (x) { return x.id === input.getAttribute("data-client-note"); })[0];
      if (!c || state.busy) { render(); return; }
      var note = input.value.trim();
      if (note === (c.note || "")) return;
      state.busy = true;
      input.disabled = true;
      sb.from("clients").update({ note: note }).eq("id", c.id)
        .then(function (res) {
          state.busy = false;
          if (res.error) { toast("Não consegui salvar a observação: " + friendlyError(res.error)); render(); return; }
          c.note = note;
          toast("Observação salva.");
          render();
        }, function (err) {
          state.busy = false;
          toast("Não consegui salvar a observação: " + friendlyError(err));
          render();
        });
    });
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); input.blur(); }
    });
  });
  document.querySelectorAll("[data-edit-form]").forEach(function (form) {
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (state.busy) return;
      var id = form.getAttribute("data-edit-form");
      var c = state.data.contacts.filter(function (x) { return x.id === id; })[0];
      if (!c) return;
      var fd = new FormData(form);
      var phone = normalizePhone(fd.get("phone"));
      if (!phone) { toast("Telefone inválido: precisa de DDD + celular com 9 dígitos."); return; }
      var dup = state.data.contacts.some(function (x) { return x.id !== id && x.phone === phone; });
      if (dup) { toast("Esse número já está na sua base."); return; }
      var patch = {
        name: String(fd.get("name") || "").trim(),
        phone: phone,
        city: String(fd.get("city") || "").trim(),
        product: String(fd.get("product") || "").trim(),
        tag: String(fd.get("tag") || "").trim(),
        note: String(fd.get("note") || "").trim(),
      };
      state.busy = true;
      var btn = form.querySelector('button[type="submit"]');
      if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
      var phoneCheck = phone === c.phone
        ? Promise.resolve({})
        : existingPhones([phone]);
      phoneCheck.then(function (found) {
        if (found[phone]) {
          throw new Error("Esse telefone já está cadastrado na loja.");
        }
        return sb.from("clients").update(patch).eq("id", id);
      })
        .then(function (res) {
          state.busy = false;
          if (res.error) { toast("Não consegui salvar: " + friendlyError(res.error)); render(); return; }
          Object.assign(c, patch);
          state.editingClientId = null;
          state.queueContactId = null;
          toast("Cliente atualizado.");
          render();
        }, function (err) {
          state.busy = false;
          toast("Não consegui salvar: " + friendlyError(err));
          render();
        });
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
    if (state.busy) return;
    var fd = new FormData(addOne);
    var phone = normalizePhone(fd.get("phone"));
    if (!phone) { toast("Telefone inválido: precisa de DDD + celular com 9 dígitos."); return; }
    var exists = state.data.contacts.some(function (c) { return c.phone === phone; });
    if (exists) { toast("Esse número já está na sua base."); return; }
    state.busy = true;
    var btn = addOne.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = "Adicionando…"; }
    existingPhones([phone]).then(function (found) {
      if (found[phone]) {
        throw new Error("Esse telefone já está cadastrado na loja.");
      }
      return sb.from("clients").insert({
      owner_id: effectiveOwnerId(),
      name: String(fd.get("name") || "").trim(),
        phone: phone,
      }).select("*").single();
    }).then(function (res) {
        state.busy = false;
        if (res.error) { toast("Não consegui adicionar: " + friendlyError(res.error)); render(); return; }
        state.data.contacts.push(contactFromRow(res.data));
        state.notice = "Cliente adicionado à fila.";
        state.tab = "fila";
        state.queueContactId = null;
        render();
      }, function (err) {
        state.busy = false;
        toast("Não consegui adicionar: " + friendlyError(err));
        render();
      });
  });
  document.querySelectorAll("[data-tpl-name]").forEach(function (input) {
    input.addEventListener("input", function () {
      var t = state.data.templates.filter(function (x) { return x.id === input.getAttribute("data-tpl-name"); })[0];
      if (t) { t.name = input.value; scheduleTemplateSave(t); }
    });
  });
  document.querySelectorAll("[data-tpl-body]").forEach(function (ta) {
    ta.addEventListener("input", function () {
      var t = state.data.templates.filter(function (x) { return x.id === ta.getAttribute("data-tpl-body"); })[0];
      if (t) { t.body = ta.value; scheduleTemplateSave(t); }
    });
  });

  var managerText = document.getElementById("manager-import-text");
  if (managerText) managerText.addEventListener("input", function () {
    state.managerImportText = managerText.value;
    state.managerResult = "";
    checkManagerPreview();
  });
  var managerAlready = document.getElementById("manager-import-already");
  if (managerAlready) managerAlready.addEventListener("change", function () {
    state.managerAlready = managerAlready.checked;
  });
  var managerFile = document.getElementById("manager-import-file");
  if (managerFile) managerFile.addEventListener("change", function () {
    var file = managerFile.files && managerFile.files[0];
    if (!file) return;
    file.text().then(function (text) {
      state.managerImportText = text;
      state.managerResult = "";
      render();
      checkManagerPreview();
      toast("Arquivo carregado. Confira a prévia e toque em Distribuir clientes.");
    }, function () { toast("Não consegui ler esse arquivo. Tente colar a lista."); });
  });
  document.querySelectorAll("[data-manager-owner]").forEach(function (checkbox) {
    checkbox.addEventListener("change", function () {
      if (!state.managerSelectedOwners) {
        state.managerSelectedOwners = {};
        state.manager.profiles.forEach(function (profile) {
          state.managerSelectedOwners[profile.id] = true;
        });
      }
      state.managerSelectedOwners[checkbox.getAttribute("data-manager-owner")] = checkbox.checked;
      var pv = document.getElementById("manager-import-preview");
      if (pv) pv.innerHTML = managerImportPreviewHtml();
    });
  });
  document.querySelectorAll("[data-manager-role]").forEach(function (select) {
    select.addEventListener("change", function () {
      if (!canUseAdminControls() || state.busy) { render(); return; }
      var profileId = select.getAttribute("data-manager-role");
      var profile = managerProfileById(profileId);
      var newRole = select.value;
      if (!profile || profile.role === "admin" || profile.role === newRole) { render(); return; }
      state.busy = true;
      select.disabled = true;
      sb.rpc("set_profile_role", {
        p_profile_id: profileId,
        p_role: newRole,
      }).then(function (res) {
        if (res.error) throw res.error;
        profile.role = newRole;
        if (state.profile && state.profile.id === profileId) state.profile.role = newRole;
        state.busy = false;
        toast(profileDisplayName(profile) + " agora é " + roleLabel(newRole) + ".");
        render();
      }).catch(function (err) {
        state.busy = false;
        toast("Não consegui mudar o cargo: " + friendlyError(err));
        render();
      });
    });
  });
  var managerSearch = document.getElementById("manager-search");
  if (managerSearch) managerSearch.addEventListener("input", function () {
    state.managerSearch = managerSearch.value;
    var manager = state.manager;
    clearTimeout(managerSearchTimer);
    manager.search = state.managerSearch.trim() ? { loading: true } : null;
    updateManagerSection("manager-search-results", managerListHtml("search"));
    if (manager.search) managerSearchTimer = setTimeout(function () {
      if (state.manager === manager && state.tab === "gestor") loadManagerList("search", 0);
    }, 250);
  });
  var seller = document.getElementById("set-seller");
  if (seller) seller.addEventListener("input", function () {
    state.data.settings.sellerName = seller.value;
    scheduleSettingsSave();
    var who = document.querySelector(".profilebar .who");
    var avatar = document.querySelector(".profilebar .avatar");
    if (who) who.textContent = displayName();
    if (avatar) avatar.textContent = displayName().charAt(0).toUpperCase();
  });
  var store = document.getElementById("set-store");
  if (store) store.addEventListener("input", function () { state.data.settings.storeName = store.value; scheduleSettingsSave(); });
  var goal = document.getElementById("set-goal");
  if (goal) goal.addEventListener("input", function () {
    var v = parseInt(goal.value, 10);
    if (v > 0) { state.data.settings.goal = v; scheduleSettingsSave(); }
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
        (parsed.username ? " de <b>" + esc(parsed.username) + "</b>" : "") +
        ". Importar substitui os dados atuais deste perfil no banco.</div>" +
        '<div class="row"><button class="btn btn-primary" id="backup-do">Substituir pelos dados do backup</button>' +
        '<button class="btn" id="backup-cancel">Cancelar</button></div>';
      document.getElementById("backup-cancel").addEventListener("click", function () { zone.innerHTML = ""; });
      document.getElementById("backup-do").addEventListener("click", function () {
        importBackup(data, document.getElementById("backup-do"));
      });
    }, function () { toast("Não consegui ler esse arquivo."); });
  });
  var changePass = document.getElementById("change-pass-form");
  if (changePass) changePass.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (state.busy) return;
    var fd = new FormData(changePass);
    var current = String(fd.get("current") || "");
    var next = String(fd.get("next") || "");
    if (next.length < 6) { toast("A nova senha precisa ter pelo menos 6 caracteres."); return; }
    state.busy = true;
    var btn = changePass.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = "Trocando…"; }
    // Confirma a senha atual antes de trocar.
    sb.auth.signInWithPassword({ email: state.profile.email || (isImpersonating() ? "" : state.user.email), password: current })
      .then(function (res) {
        if (res.error) throw new Error("Senha atual incorreta.");
        return sb.auth.updateUser({ password: next });
      })
      .then(function (res) {
        state.busy = false;
        if (res && res.error) { toast("Não consegui trocar: " + friendlyError(res.error)); render(); return; }
        toast("Senha trocada!");
        render();
      })
      .catch(function (err) {
        state.busy = false;
        toast(friendlyError(err));
        render();
      });
  });
}

// ---------------- global actions ----------------
document.addEventListener("click", function (ev) {
  if (state.statusMenuId && !(ev.target.closest && ev.target.closest(".status-wrap"))) {
    state.statusMenuId = null;
    render();
  }
  var el = ev.target.closest ? ev.target.closest("[data-action]") : null;
  if (!el) return;
  var action = el.getAttribute("data-action");
  if (action === "auth-mode") { state.authMode = el.getAttribute("data-mode"); state.authError = ""; renderAuth(); }
  else if (action === "google-login") {
    if (!sb) { state.authError = configError; renderAuth(); return; }
    el.disabled = true;
    var label = el.querySelector("span");
    if (label) label.textContent = "Abrindo o Google…";
    sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + window.location.pathname,
        queryParams: { prompt: "select_account" },
      },
    }).then(function (res) {
      if (res.error) { state.authError = friendlyError(res.error); renderAuth(); }
    }, function (err) { state.authError = friendlyError(err); renderAuth(); });
  }
  else if (action === "forgot-password") {
    if (!sb) { state.authError = configError; renderAuth(); return; }
    var emailInput = document.querySelector('#login-form input[name="email"]');
    var email = emailInput ? emailInput.value.trim() : "";
    if (!email) {
      state.authError = "Digite seu e-mail no campo acima e toque em “Esqueci minha senha” de novo.";
      renderAuth();
      return;
    }
    el.disabled = true;
    el.textContent = "Enviando…";
    sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname,
    }).then(function (res) {
      if (res.error) { state.authError = friendlyError(res.error); renderAuth(); return; }
      state.authError = "";
      state.authInfo = "Se existir uma conta com " + email + ", enviamos um link para redefinir a senha. Confira sua caixa de entrada e o spam.";
      renderAuth();
    }, function (err) { state.authError = friendlyError(err); renderAuth(); });
  }
  else if (action === "retry-load") {
    state.loadError = "";
    if (state.profile) reloadEffectiveData({ keepTab: true });
    else if (state.user) loadUserData(state.user, true);
  }
  else if (action === "logout") {
    state.notice = "";
    state.authError = "";
    state.authInfo = "";
    if (sb) sb.auth.signOut().then(function () { handleSession(null); }, function () { handleSession(null); });
    else handleSession(null);
  }
  else if (action === "dismiss-webview") { state.webviewWarnDismissed = true; render(); }
  else if (action === "tab") {
    state.tab = el.getAttribute("data-tab");
    state.notice = "";
    render();
    window.scrollTo(0, 0);
    if (state.tab === "gestor") loadManager(true);
  }
  else if (action === "manager-refresh") {
    if (state.busy) return;
    state.managerError = "";
    loadManager(true);
  }
  else if (action === "manager-list") {
    var listKind = el.getAttribute("data-list");
    var listPage = Number(el.getAttribute("data-page"));
    if ((listKind === "search" || listKind === "duplicates") &&
        Number.isSafeInteger(listPage) && listPage >= 0) loadManagerList(listKind, listPage);
  }
  else if (action === "manager-preview") checkManagerPreview();
  else if (action === "enter-profile") {
    if (!canUseAdminControls() || state.busy || !state.manager) return;
    var targetProfile = managerProfileById(el.getAttribute("data-id"));
    if (!targetProfile || targetProfile.id === state.user.id) return;
    state.notice = "";
    loadProfileData(targetProfile, { tab: "fila" });
    window.scrollTo(0, 0);
  }
  else if (action === "exit-profile") {
    if (!isAdmin() || state.busy || !state.ownProfile) return;
    state.notice = "";
    loadProfileData(state.ownProfile, { tab: "gestor" });
    window.scrollTo(0, 0);
  }
  else if (action === "manager-distribute") doManagerDistribute(el);
  else if (action === "manager-transfer") {
    if (!canManager() || state.busy || state.managerLoading || !state.manager) return;
    var clientId = el.getAttribute("data-id");
    var targetSelect = el.closest(".manager-client").querySelector("[data-manager-target]");
    var client = managerListedClient(clientId, !!el.closest(".manager-duplicate"));
    var newOwnerId = targetSelect ? targetSelect.value : "";
    if (!client || !newOwnerId) return;
    if (client.ownerId === newOwnerId) {
      toast("Esse cliente já está com " + profileDisplayName(managerProfileById(newOwnerId)) + ".");
      return;
    }
    state.busy = true;
    el.disabled = true;
    el.textContent = "Transferindo…";
    sb.rpc("transfer_client", {
      p_client_id: clientId,
      p_new_owner_id: newOwnerId,
    }).then(function (res) {
      if (res.error) throw res.error;
      state.busy = false;
      toast((client.name || formatPhone(client.phone)) + " transferido para " +
        profileDisplayName(managerProfileById(newOwnerId)) + ".");
      return loadManager(true, [client.ownerId, newOwnerId].indexOf(effectiveOwnerId()) !== -1);
    }).catch(function (err) {
      state.busy = false;
      toast("Não consegui transferir: " + friendlyError(err));
      render();
    });
  }
  else if (action === "manager-delete-duplicate") {
    if (!canManager() || state.busy || state.managerLoading || !state.manager) return;
    var duplicateId = el.getAttribute("data-id");
    var duplicate = managerListedClient(duplicateId, true);
    if (!duplicate) return;
    if (el.getAttribute("data-confirm") !== "1") {
      el.setAttribute("data-confirm", "1");
      el.textContent = "Confirmar exclusão desta cópia?";
      setTimeout(function () { if (!state.busy && state.tab === "gestor") render(); }, 4000);
      return;
    }
    state.busy = true;
    el.disabled = true;
    el.textContent = "Excluindo…";
    sb.from("clients").delete().eq("id", duplicateId)
      .then(function (res) {
        if (res.error) throw res.error;
        state.busy = false;
        toast("Cópia duplicada excluída.");
        return loadManager(true, duplicate.ownerId === effectiveOwnerId());
      })
      .catch(function (err) {
        state.busy = false;
        toast("Não consegui excluir: " + friendlyError(err));
        render();
      });
  }
  else if (action === "copy-message") copyText(state.queueMessage || "", "Mensagem copiada!");
  else if (action === "copy-number") {
    var c1 = currentQueueContact();
    if (c1) copyText(formatPhone(c1.phone), "Número copiado!");
  }
  else if (action === "mark") {
    var c2 = currentQueueContact();
    if (!c2 || state.busy) return;
    var status = el.getAttribute("data-status");
    state.busy = true;
    el.disabled = true;
    el.textContent = "Salvando…";
    markStatus(c2, status)
      .then(function () {
        state.busy = false;
        state.queueContactId = null;
        state.queueMessage = null;
        toast((c2.name || formatPhone(c2.phone)) + " → " + STATUS_LABEL[status]);
        render();
      })
      .catch(function (err) {
        state.busy = false;
        toast("Não consegui salvar: " + friendlyError(err));
        render();
      });
  }
  else if (action === "skip") {
    var c3 = currentQueueContact();
    if (!c3 || state.busy) return;
    var now = Date.now();
    var patch = c3.status === "pendente"
      ? { queued_at: iso(now) }
      : { followup_at: iso(now + 24 * 60 * 60 * 1000) };
    state.busy = true;
    el.disabled = true;
    sb.from("clients").update(patch).eq("id", c3.id)
      .then(function (res) {
        state.busy = false;
        if (res.error) { toast("Não consegui pular: " + friendlyError(res.error)); render(); return; }
        if (c3.status === "pendente") c3.queuedAt = now;
        else c3.followupAt = now + 24 * 60 * 60 * 1000;
        state.queueContactId = null;
        state.queueMessage = null;
        render();
      }, function (err) {
        state.busy = false;
        toast("Não consegui pular: " + friendlyError(err));
        render();
      });
  }
  else if (action === "client-filter") { state.clientFilter = el.getAttribute("data-filter"); state.clientPage = 0; render(); }
  else if (action === "client-page") {
    state.clientPage += el.getAttribute("data-page") === "next" ? 1 : -1;
    if (state.clientPage < 0) state.clientPage = 0;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  else if (action === "status-menu") {
    var sid = el.getAttribute("data-id");
    state.statusMenuId = state.statusMenuId === sid ? null : sid;
    render();
  }
  else if (action === "status-pick") {
    var pc = state.data.contacts.filter(function (x) { return x.id === el.getAttribute("data-id"); })[0];
    var newStatus = el.getAttribute("data-status");
    state.statusMenuId = null;
    if (!pc || state.busy || pc.status === newStatus) { render(); return; }
    state.busy = true;
    markStatus(pc, newStatus)
      .then(function () {
        state.busy = false;
        toast((pc.name || formatPhone(pc.phone)) + " → " + STATUS_LABEL[newStatus]);
        render();
      })
      .catch(function (err) {
        state.busy = false;
        toast("Não consegui salvar: " + friendlyError(err));
        render();
      });
  }
  else if (action === "edit-client") {
    state.editingClientId = state.editingClientId === el.getAttribute("data-id") ? null : el.getAttribute("data-id");
    render();
  }
  else if (action === "edit-client-cancel") { state.editingClientId = null; render(); }
  else if (action === "delete-client") {
    var id = el.getAttribute("data-id");
    var c4 = state.data.contacts.filter(function (x) { return x.id === id; })[0];
    if (!c4 || state.busy) return;
    if (el.getAttribute("data-confirm") === "1") {
      state.busy = true;
      el.disabled = true;
      el.textContent = "Excluindo…";
      sb.from("clients").delete().eq("id", id)
        .then(function (res) {
          state.busy = false;
          if (res.error) { toast("Não consegui excluir: " + friendlyError(res.error)); render(); return; }
          state.data.contacts = state.data.contacts.filter(function (x) { return x.id !== id; });
          state.data.sends = state.data.sends.filter(function (s) { return s.clientId !== id; });
          if (state.editingClientId === id) state.editingClientId = null;
          state.queueContactId = null;
          toast("Cliente excluído.");
          render();
        }, function (err) {
          state.busy = false;
          toast("Não consegui excluir: " + friendlyError(err));
          render();
        });
    } else {
      el.setAttribute("data-confirm", "1");
      el.textContent = "Excluir?";
      setTimeout(function () { if (!state.busy) render(); }, 3500);
    }
  }
  else if (action === "export-csv") {
    download("clientes-" + displayName().toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".csv",
      contactsCsv(state.data.contacts), "text/csv;charset=utf-8");
  }
  else if (action === "export-vcard") {
    download("clientes-" + displayName().toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".vcf",
      contactsVCard(state.data.contacts), "text/vcard;charset=utf-8");
  }
  else if (action === "do-import") doImport(el);
  else if (action === "insert-var") {
    var ta = document.querySelector('[data-tpl-body="' + el.getAttribute("data-tpl") + '"]');
    if (ta) insertAtCursor(ta, el.getAttribute("data-var"));
  }
  else if (action === "use-template") {
    var addId = el.getAttribute("data-id");
    var previousQueueIds = orderedQueueTemplates()
      .map(function (t) { return t.id; })
      .filter(function (id) { return id !== addId; });
    state.data.queueTemplateIds = [addId].concat(previousQueueIds);
    state.data.activeTemplateId = addId;
    rememberActiveTemplate(addId);
    rememberQueueTemplates(state.data.queueTemplateIds);
    persistTemplateInQueue(addId, true);
    state.queueContactId = null;
    render();
    toast("Modelo em uso na fila.");
  }
  else if (action === "remove-template-from-queue") {
    var removeId = el.getAttribute("data-id");
    var remainingIds = orderedQueueTemplates()
      .map(function (t) { return t.id; })
      .filter(function (id) { return id !== removeId; });
    if (!remainingIds.length) {
      toast("Precisa ficar pelo menos um modelo na fila.");
      return;
    }
    state.data.queueTemplateIds = remainingIds;
    if (state.data.activeTemplateId === removeId) {
      state.data.activeTemplateId = remainingIds[0];
      rememberActiveTemplate(state.data.activeTemplateId);
      state.queueContactId = null;
    }
    rememberQueueTemplates(remainingIds);
    persistTemplateInQueue(removeId, false);
    render();
    toast("Modelo removido das opções da fila.");
  }
  else if (action === "new-template") {
    if (state.busy) return;
    state.busy = true;
    el.disabled = true;
    el.textContent = "Criando…";
    sb.from("templates").insert({
      owner_id: effectiveOwnerId(),
      name: "Novo modelo",
      body: "Oi, {primeiro_nome}! Aqui é {vendedor}, da {loja}. ",
    }).select("*").single()
      .then(function (res) {
        state.busy = false;
        if (res.error) { toast("Não consegui criar: " + friendlyError(res.error)); render(); return; }
        state.data.templates.push(templateFromRow(res.data));
        render();
      }, function (err) {
        state.busy = false;
        toast("Não consegui criar: " + friendlyError(err));
        render();
      });
  }
  else if (action === "delete-template") {
    if (state.data.templates.length <= 1) { toast("Precisa ficar pelo menos um modelo."); return; }
    if (state.busy) return;
    var tid = el.getAttribute("data-id");
    state.busy = true;
    el.disabled = true;
    el.textContent = "Excluindo…";
    sb.from("templates").delete().eq("id", tid)
      .then(function (res) {
        state.busy = false;
        if (res.error) { toast("Não consegui excluir: " + friendlyError(res.error)); render(); return; }
        var orderedBeforeDelete = orderedQueueTemplates()
          .map(function (t) { return t.id; })
          .filter(function (id) { return id !== tid; });
        state.data.templates = state.data.templates.filter(function (x) { return x.id !== tid; });
        state.data.queueTemplateIds = orderedBeforeDelete;
        if (!state.data.queueTemplateIds.length && state.data.templates.length) {
          state.data.queueTemplateIds = [state.data.templates[0].id];
          persistTemplateInQueue(state.data.templates[0].id, true);
        }
        if (state.data.queueTemplateIds.indexOf(state.data.activeTemplateId) < 0) {
          state.data.activeTemplateId = state.data.queueTemplateIds[0];
          rememberActiveTemplate(state.data.activeTemplateId);
        }
        rememberQueueTemplates(state.data.queueTemplateIds);
        state.queueContactId = null;
        render();
      }, function (err) {
        state.busy = false;
        toast("Não consegui excluir: " + friendlyError(err));
        render();
      });
  }
  else if (action === "export-backup") exportBackup();
  else if (action === "delete-data-ask") {
    var zone = document.getElementById("delete-data-zone");
    zone.innerHTML = '<div class="notice error">Tem certeza? Isso apaga todos os clientes, modelos e histórico ' +
      (isImpersonating() ? "deste perfil" : "desta conta") +
      ' no banco, sem volta. A conta de login não é apagada.</div>' +
      '<div class="row"><button class="btn btn-danger" data-action="delete-data-do">Sim, excluir tudo</button>' +
      '<button class="btn" data-action="delete-data-cancel">Cancelar</button></div>';
  }
  else if (action === "delete-account-ask") {
    if (!isAdmin() || !isImpersonating() || state.busy) return;
    var accountZone = document.getElementById("delete-data-zone");
    accountZone.innerHTML = '<div class="notice error">Tem certeza? Isso exclui a conta de <b>' +
      esc(displayName()) + '</b> (' + esc(state.profile.email || "") +
      '), incluindo login, perfil, clientes, modelos e histórico. A pessoa não conseguirá mais entrar e não tem como desfazer.</div>' +
      '<div class="row"><button class="btn btn-danger" data-action="delete-account-do">Sim, excluir conta</button>' +
      '<button class="btn" data-action="delete-data-cancel">Cancelar</button></div>';
  }
  else if (action === "delete-account-do") {
    if (!isAdmin() || !isImpersonating() || state.busy || !state.ownProfile) return;
    state.busy = true;
    el.disabled = true;
    el.textContent = "Excluindo conta…";
    var targetProfileId = state.profile.id;
    var targetName = displayName();
    sb.rpc("delete_profile_account", { p_profile_id: targetProfileId })
      .then(function (res) {
        if (res.error) throw res.error;
        state.busy = false;
        state.manager = null;
        toast("Conta de " + targetName + " excluída.");
        return loadProfileData(state.ownProfile, { tab: "gestor" });
      })
      .catch(function (err) {
        state.busy = false;
        var msg = String((err && err.message) || err || "");
        if (/delete_profile_account|schema cache|function/i.test(msg)) {
          toast("Não consegui excluir a conta: rode o SQL de exclusão de conta enviado na conversa e tente de novo.");
        } else {
          toast("Não consegui excluir a conta: " + friendlyError(err));
        }
        render();
      });
  }
  else if (action === "delete-data-cancel") render();
  else if (action === "delete-data-do") {
    if (state.busy) return;
    state.busy = true;
    el.disabled = true;
    el.textContent = "Excluindo…";
    var ownerId = effectiveOwnerId();
    var wasImpersonating = isImpersonating();
    sb.from("sends").delete().eq("owner_id", ownerId)
      .then(function (res) { if (res.error) throw res.error;
        return sb.from("clients").delete().eq("owner_id", ownerId); })
      .then(function (res) { if (res.error) throw res.error;
        return sb.from("templates").delete().eq("owner_id", ownerId); })
      .then(function (res) {
        if (res.error) throw res.error;
        state.busy = false;
        toast(wasImpersonating ? "Dados deste perfil excluídos." : "Dados excluídos.");
        if (wasImpersonating) {
          state.manager = null;
          return reloadEffectiveData({ tab: "ajustes" });
        }
        return sb.auth.signOut().then(function () { handleSession(null); });
      })
      .catch(function (err) {
        state.busy = false;
        toast("Não consegui excluir: " + friendlyError(err));
        reloadEffectiveData({ keepTab: true });
      });
  }
});

// ---------------- init ----------------
(function init() {
  if (!sb) {
    state.loading = false;
    state.authError = configError;
    renderAuth();
    return;
  }
  renderLoading();
  sb.auth.onAuthStateChange(function (event, session) {
    // setTimeout: não chamar o Supabase de dentro do próprio callback.
    setTimeout(function () {
      if (event === "PASSWORD_RECOVERY") state.passwordRecovery = true;
      handleSession(session);
    }, 0);
  });
  sb.auth.getSession().then(function (res) {
    if (res.error) {
      state.loading = false;
      state.authError = friendlyError(res.error);
      renderAuth();
      return;
    }
    handleSession(res.data ? res.data.session : null);
  }, function (err) {
    state.loading = false;
    state.authError = friendlyError(err);
    renderAuth();
  });
})();
