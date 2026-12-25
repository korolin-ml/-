"use strict";
const $ = (s, el = document) => el.querySelector(s),
  $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (s) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        s
      ],
  );
const app = document.body.dataset.app,
  root = $("#content"),
  studio = document.body.dataset.theme === "studio";
const REV = 2;
let data = null,
  tab = 1,
  selected = 0,
  who =
    app === "A" ? localStorage.getItem("who") || (studio ? "M7" : "U2") : "",
  role = app === "B" ? sessionStorage.getItem("profile") || "S" : app;
let active = 0,
  dirty = false,
  store = {},
  nav = [],
  connected = false,
  lastOp = "",
  lastError = "",
  busy = false;
const btn = (id, label, style = "", attrs = "") =>
  `<button type="button" ${id ? 'id="' + id + '"' : ""} class="${style}" ${attrs}>${esc(label)}</button>`;
const item = (act, key, label, style = "") =>
  btn("", label, style, `data-action="${esc(act)}" data-key="${esc(key)}"`);
const txt = (id, label, value = "", type = "text", more = "") =>
  `<label for="${id}">${esc(label)}<input id="${id}" type="${type}" value="${esc(value)}" ${more}></label>`;
const opts = (list, value) =>
  list
    .map((e) => {
      const [key, label] = Array.isArray(e) ? e : [e, e];
      return `<option value="${esc(key)}" ${String(key) === String(value) ? "selected" : ""}>${esc(label)}</option>`;
    })
    .join("");
const select = (id, label, list, value = "") =>
  `<label for="${id}">${esc(label)}<select id="${id}">${opts(list, value)}</select></label>`;
const box = (id, label, check = false) =>
  `<label class="check"><input type="checkbox" id="${id}" ${check ? "checked" : ""}>${esc(label)}</label>`;
const val = (id) => document.getElementById(id)?.value.trim() || "",
  num = (id) => Number(val(id)),
  on = (id, fn) => {
    const t = document.getElementById(id);
    if (t) t.onclick = fn;
  };
function actions(map, el = root) {
  $$("[data-action]", el).forEach((b) => {
    if (map[b.dataset.action])
      b.onclick = () => map[b.dataset.action](b.dataset.key, b);
  });
}
const tbl = (heads, rows, empty = "Записей пока нет.") =>
  rows.length
    ? `<div class="scroll" tabindex="0" role="region" aria-label="${esc(heads.join(", "))}"><table><thead><tr>${heads.map((k) => `<th scope="col">${esc(k)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((s) => `<td>${s ?? ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : `<p class="empty">${esc(empty)}</p>`;
const showDate = (s) => (s ? s.split("-").reverse().join(".") : "нет даты"),
  caseRow = (id) => data.cases.find((x) => x.id === Number(id)),
  basis = (c) => ({ caseId: c.id, version: c.version });
const names = {
  replaced: "Заменено",
  void: "Аннулировано",
  packed: "Зарезервировано",
  new: "Черновик",
  sent: "На рассмотрении",
  reject: "Отклонено",
  revise: "Нужна правка",
  ready: "Готово",
  closed: "Закрыто",
  loan: "На руках",
  free: "Свободен",
  repair: "В мастерской",
  booked: "Подтверждено",
  review: "На подтверждении",
  cancelled: "Отменено",
  busy: "Занято",
  withdrawn: "Запрос снят",
  reserve: "Резерв",
  reserved: "В резерве",
  queue: "В очереди",
  problem: "Нужен перенос",
  expired: "Срок истёк",
  retired: "Списано",
  lost: "Утеряно",
  offer: "Предложение",
  work: "В работе",
  checked: "Проверено",
  sentBack: "На исправлении",
};
const titleOf = (v) => names[v] || v || "нет",
  badge = (v) => `<strong class="ind">${esc(titleOf(v))}</strong>`;
const stampLine = (c) =>
  `<div class="line"><h2>Дело № ${c.id} · ред. ${c.version}</h2>${badge(c.state)}</div><p class="muted">${esc(c.owner)} · Правило V${c.rule}</p>${c.message ? `<p class="note">${esc(c.message)}</p>` : ""}`;
function tell(s = "", bad = false, field = "") {
  const n = $("#notice");
  n.textContent = s;
  n.hidden = !s;
  if (s) {
    n.insertAdjacentHTML("beforeend", btn("dismiss", "Закрыть"));
    on("dismiss", () => tell());
  }
  n.className = bad ? "bad" : "";
  $$(".error").forEach((el) => el.remove());
  $$("[aria-invalid]").forEach((x) => {
    x.removeAttribute("aria-invalid");
    x.removeAttribute("aria-describedby");
  });
  if (bad) {
    lastError = s;
    const x =
      document.getElementById(field) ||
      document.getElementById(
        {
          csv: "csvfile",
          title: "csvfile",
          closes: "csvfile",
          version: "note",
          ids: "toRoom",
          devices: "equipment",
        }[field],
      );
    if (x) {
      x.setAttribute("aria-invalid", "true");
      x.setAttribute("aria-describedby", "fielderror");
      x.insertAdjacentHTML(
        "afterend",
        `<span class="error" id="fielderror">${esc(s)}</span>`,
      );
      x.focus();
    } else n.scrollIntoView({ block: "nearest" });
    diagnose();
  }
}
function diagnose() {
  if ($("#diag"))
    $("#diag").textContent =
      `API: ${connected ? "доступен" : "нет связи"}. Схема ${data?.schema ?? "не загружена"}. Последняя команда: ${lastOp || data?.events[0]?.commandId || "нет"}. Отказ: ${lastError || "нет"}.`;
}
async function request(path, body, download = false) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 6000);
  let r;
  try {
    r = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: {
        "X-Profile": role,
        "X-User": who,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    connected = false;
    $("#status").textContent = "Нет связи с сервисом";
    throw {
      message: "Сервис недоступен. Проверьте запуск API и повторите действие.",
      offline: true,
    };
  } finally {
    clearTimeout(timer);
  }
  connected = true;
  if (r.ok && download) return r.blob();
  const result = await r.json();
  if (!r.ok) throw result;
  return result;
}
function choice(
  title,
  html,
  options = [
    ["yes", "Подтвердить"],
    ["no", "Отмена"],
  ],
) {
  return new Promise((resolve) => {
    const d = $("#modal"),
      source = document.activeElement;
    $("#question").textContent = title;
    $("#details").innerHTML = html;
    $("#answers").innerHTML = options
      .map(([k, label], i) => btn("pick-" + k, label, i ? "" : "main"))
      .join("");
    function finish(answer) {
      d.close(answer);
      source?.focus();
      resolve(answer);
    }
    d.oncancel = (e) => {
      e.preventDefault();
      finish("no");
    };
    for (const [k] of options) on("pick-" + k, () => finish(k));
    d.showModal();
  });
}
function keyForm() {
  return "form:" + role + ":" + who + ":" + tab + ":" + selected;
}
function collect() {
  return Object.fromEntries(
    $$("#content input[id],#content select[id],#content textarea[id]")
      .filter((el) => el.type !== "file" && !el.closest(".tools"))
      .map((e) => [e.id, e.type === "checkbox" ? e.checked : e.value]),
  );
}
function restore(v) {
  if (studio && v?.count && v.day && $("#weeks") && $("#count")) {
    $("#count").value = v.count;
    $("#day").value = v.day;
    $("#count").onchange();
  }
  const disappeared = Object.keys(v || {}).filter(
    (k) => v[k] !== "" && !document.getElementById(k),
  );
  if (disappeared.length) {
    const labels = {
      note: "Причина",
      day: "Дата",
      point: "Пункт выдачи",
      start: "Начало",
      duration: "Минуты",
    };
    root.insertAdjacentHTML(
      "afterbegin",
      `<section><h2>Несохранённые данные</h2><p>Действие больше недоступно. Ваши значения не отправлены.</p><div class="fields">${disappeared.map((k) => txt(esc(k), labels[k] || k, v[k], "text", "readonly")).join("")}</div>${btn("closeOld", "Закрыть черновик")}</section>`,
    );
    on("closeOld", () => {
      sessionStorage.removeItem(keyForm());
      dirty = false;
      draw();
    });
  }
  for (const [k, n] of Object.entries(v || {})) {
    const x = document.getElementById(k);
    if (x && root.contains(x) && !x.closest(".tools")) {
      if (x.type === "checkbox") x.checked = n;
      else if (x.type !== "file") x.value = n;
    }
  }
  if (studio && $("#weeks")) $("#weeks").oninput();
}
async function leave() {
  if (busy) return false;
  if (!dirty) return true;
  const k = await choice(
    "Форма изменена",
    "<p>Сохранить поля на этом устройстве перед переходом?</p>",
    [
      ["save", "Сохранить"],
      ["discard", "Не сохранять"],
      ["no", "Остаться"],
    ],
  );
  if (k === "no") return false;
  if (k === "save")
    sessionStorage.setItem(keyForm(), JSON.stringify(collect()));
  else sessionStorage.removeItem(keyForm());
  dirty = false;
  return true;
}
async function go(n, id = selected, back = false) {
  if (!(await leave())) return;
  if (!back) nav.push({ n: tab, id: selected, y: scrollY });
  tab = n;
  selected = Number(id) || 0;
  tell();
  draw();
  $("#title").focus();
  scrollTo(0, 0);
}
async function previous() {
  const l = nav.at(-1);
  if (!l) return go(1, 0);
  await go(l.n, l.id, true);
  if (tab === l.n && selected === l.id) {
    nav.pop();
    scrollTo(0, l.y);
  }
}
async function refresh(quiet = false) {
  const keep = dirty ? collect() : null;
  const currentSelection =
    typeof beforeUpdate === "function" ? beforeUpdate() : null;
  const had = connected;
  const ticket = ++active;
  $("#status").textContent = "Запрашиваем данные…";
  try {
    const s = await request("/state");
    if (ticket !== active) return;
    if (s.schema !== REV)
      throw { message: `Для этого окна требуется сервис V${REV}` };
    data = s;
    sessionStorage.setItem("cache:" + role + who, JSON.stringify(s));
    if (!quiet)
      tell(
        keep
          ? "Сведения обновлены. Проверьте сохранённый ввод."
          : had
            ? "Данные обновлены."
            : "Соединение установлено.",
      );
    draw();
    if (keep) {
      restore(keep);
      dirty = true;
    }
    if (currentSelection && typeof afterUpdate === "function")
      afterUpdate(currentSelection);
    return true;
  } catch (e) {
    if (!data) {
      data =
        JSON.parse(sessionStorage.getItem("cache:" + role + who) || "null") ||
        offlineData();
      draw();
    }
    tell(e.message, true);
    diagnose();
    return false;
  }
}
function offlineData() {
  return {
    day: studio ? "2027-04-01" : "2026-04-01",
    cases: [],
    rooms: [],
    books: [],
    people: [],
    sessions: [],
    copies: [],
    loans: [],
    events: [],
    decisions: [],
    tasks: [],
    gear: [],
    repairs: [],
    defects: [],
    reserves: [],
    queue: [],
    needs: [],
    suggestions: [],
    checks: [],
    snapshots: [],
    moves: [],
    imports: [],
    assignments: [],
    works: [],
    waiting: [],
    holds: [],
  };
}
function pendingKey() {
  return "pending:" + role + ":" + who + ":" + tab;
}
async function send(action, params = {}, options = {}) {
  if (busy) return null;
  busy = true;
  const key = keyForm();
  const queued = JSON.parse(localStorage.getItem(pendingKey()) || "null");
  const same =
    queued &&
    queued.action === action &&
    JSON.stringify(queued.params) === JSON.stringify(params);
  const cid = options.cid || (same ? queued.cid : crypto.randomUUID());
  const body =
    same && !options.cid ? queued.body : { action, commandId: cid, ...params };
  tell();
  $("#status").textContent = "Обработка команды…";
  try {
    if (options.preview && !same) {
      const result = await request("/preview", body);
      const html =
        options.preview instanceof Function
          ? options.preview(result)
          : `<p>Проверка пройдена. Пока ничего не записано.</p><pre>${esc(JSON.stringify(result, null, 2))}</pre>`;
      if ((await choice("Проверка перед записью", html)) !== "yes") return null;
      body.serial = result.serial;
    }
    const cacheKey = pendingKey();
    if (!options.cid)
      localStorage.setItem(
        cacheKey,
        JSON.stringify({ cid, action, params, body }),
      );
    const r = await request("/command", body);
    localStorage.removeItem(cacheKey);
    lastOp = cid;
    dirty = false;
    sessionStorage.removeItem(key);
    if (options.done) options.done(r);
    if (r.caseId) selected = r.caseId;
    const ok = await refresh(true);
    if (ok)
      tell(
        options.message ||
          (r.caseId
            ? `Дело № ${r.caseId}. Версия ${r.version}. ${titleOf(r.state)}.`
            : "Изменения сохранены."),
      );
    return r;
  } catch (e) {
    if (!e.offline && !options.cid) localStorage.removeItem(pendingKey());
    tell(e.message || "Запрос не выполнен", true, e.field);
    if (options.fail) options.fail(e);
    return null;
  } finally {
    busy = false;
    status();
  }
}
function status() {
  $("#status").textContent = connected
    ? `API подключён · ${showDate(data?.day)}`
    : "Нет связи с сервисом";
  diagnose();
}
function history(c) {
  return tbl(
    ["Версия", "Состояние", "Содержание", "Ответ"],
    c.history.map((r) => [
      r.version,
      badge(r.state),
      `<div class="wide">${summary(r.payload)}</div>`,
      esc(r.message),
    ]),
  );
}
const viewStore = {};
function listing(
  id,
  rows,
  columns,
  render,
  sorts,
  handlers = {},
  placeholder = "Нет записей. Измените отбор или добавьте данные.",
) {
  const el = document.getElementById(id);
  const k = role + ":" + who + ":" + id;
  const state = (viewStore[k] ??= {
    q: "",
    sort: 0,
    page: 0,
    sel: null,
    top: 0,
  });
  el.innerHTML = `<div class="tools">${txt(id + "q", "Поиск", state.q, "search")}${select(
    id + "s",
    "Порядок",
    sorts.map(([n], i) => [i, n]),
    state.sort,
  )}${btn(id + "reset", "Сбросить")}</div><div class="result"></div><div class="pager"></div>`;
  function display() {
    const search = state.q.toLocaleLowerCase();
    const found = rows
      .filter(
        (v) =>
          !search ||
          [JSON.stringify(v), titleOf(v.state)]
            .join(" ")
            .toLocaleLowerCase()
            .includes(search),
      )
      .sort(sorts[state.sort][1]);
    const pages = Math.max(1, Math.ceil(found.length / 20));
    state.page = Math.min(pages - 1, state.page);
    const batch = found.slice(state.page * 20, state.page * 20 + 20);
    $(".result", el).innerHTML = tbl(
      columns,
      batch.map(render),
      search
        ? "Ничего не найдено. Измените запрос или сбросьте поиск."
        : placeholder,
    );
    $$(".result tbody tr", el).forEach((tr, i) => {
      const key = batch[i].id ?? batch[i].code;
      if (state.sel === key) tr.classList.add("chosen");
      tr.addEventListener("click", () => {
        state.sel = key;
        $$("tbody tr", el).forEach((r) =>
          r.classList.toggle("chosen", r === tr),
        );
      });
    });
    $(".pager", el).innerHTML =
      `<span>Найдено: ${found.length}</span>${pages > 1 ? btn(id + "prev", "Назад", "", !state.page ? "disabled" : "") + `<span>${state.page + 1} / ${pages}</span>` + btn(id + "next", "Далее", "", state.page === pages - 1 ? "disabled" : "") : ""}`;
    for (const [suffix, delta] of [
      ["prev", -1],
      ["next", 1],
    ])
      on(id + suffix, () => {
        state.page += delta;
        state.top = 0;
        display();
      });
    actions(handlers, el);
    const sc = $(".scroll", el);
    if (sc) {
      sc.scrollTop = state.top;
      sc.onscroll = () => (state.top = sc.scrollTop);
    }
  }
  $("#" + id + "q").oninput = (e) => {
    state.q = e.target.value;
    state.page = 0;
    state.top = 0;
    display();
  };
  $("#" + id + "s").onchange = (e) => {
    state.sort = +e.target.value;
    state.page = 0;
    display();
  };
  on(id + "reset", () => {
    state.q = "";
    state.sort = 0;
    state.page = 0;
    state.sel = null;
    state.top = 0;
    listing(id, rows, columns, render, sorts, handlers, placeholder);
  });
  display();
}
const defaults = [
  ["Сначала новые", (a, b) => b.id - a.id],
  ["По состоянию", (a, b) => a.state.localeCompare(b.state) || a.id - b.id],
  ["Сначала старые", (a, b) => a.id - b.id],
];
function journal() {
  if (app === "A") return;
  $("#journal").innerHTML =
    '<details><summary>Журнал событий</summary><div id="events"></div></details>';
  listing(
    "events",
    data.events,
    ["№", "Момент", "Автор", "Дело", "Действие", "Изменение"],
    (e) => [
      e.id,
      esc(e.at),
      esc(e.actor),
      e.case_id ? item("jump", e.case_id, "№ " + e.case_id) : "Общее",
      esc(e.kind),
      `<div class="wide">${esc(titleOf(e.was))} → ${esc(titleOf(e.now))}. ${esc(e.details)}</div>`,
    ],
    [
      ["Сначала новые", (a, b) => b.at.localeCompare(a.at) || b.id - a.id],
      ["По номеру", (a, b) => a.id - b.id],
      ["По действию", (a, b) => a.kind.localeCompare(b.kind) || a.id - b.id],
    ],
    {
      jump: (key) => {
        const c = caseRow(key);
        if (c) choice("Дело № " + key, history(c), [["no", "Закрыть"]]);
      },
    },
  );
}
function draw() {
  dirty = false;
  const old = $("#journal details")?.open;
  const title = $(`nav [data-page="${tab}"]`);
  $$("nav button").forEach((x) => {
    if (x === title) x.setAttribute("aria-current", "page");
    else x.removeAttribute("aria-current");
  });
  $("#title").textContent = title.lastChild.textContent;
  $("#version").textContent =
    "Версия " + REV + " · " + role + (who ? " · " + who : "");
  root.innerHTML = "";
  paint();
  journal();
  adminPanel();
  if (app === "B" && tab === 3) calculation();
  if (old && $("#journal details")) $("#journal details").open = true;
  status();
  const kept = sessionStorage.getItem(keyForm());
  if (kept) {
    restore(JSON.parse(kept));
    dirty = true;
    tell("Поля восстановлены. Проверьте версию перед сохранением.");
  }
}
function init() {
  let ids =
    app === "A"
      ? studio
        ? ["M7", "M8", "M9"]
        : ["U2", "U1", "U3", "U4"]
      : app === "B"
        ? [
            ["S", studio ? "Руководитель студии" : "Заведующий абонементом"],
            ["B", studio ? "Администратор студии" : "Библиотекарь"],
          ]
        : [];
  if (ids.length) {
    $("#identity").innerHTML =
      `<select id="profile" aria-label="Учебный профиль">${opts(ids, who || role)}</select>`;
    $("#profile").onchange = async (e) => {
      if (!(await leave())) {
        e.target.value = who || role;
        return;
      }
      if (app === "A") {
        who = e.target.value;
        localStorage.setItem("who", who);
      } else {
        role = e.target.value;
        sessionStorage.setItem("profile", role);
      }
      location.reload();
    };
  }
  $$("nav button").forEach((b) => (b.onclick = () => go(+b.dataset.page)));
  on("refresh", () => refresh());
  root.addEventListener("input", (e) => {
    if (e.target.closest(".tools") || e.target.hasAttribute("data-filter"))
      return;
    if ($("#notice").classList.contains("bad")) tell();
    dirty = true;
  });
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  refresh(true);
}

function inputError(text, id) {
  tell(text, true, id);
  return false;
}
const timeText = (n) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
function setClock() {
  if (role !== "S") return;
  $("#diag").insertAdjacentHTML(
    "afterend",
    `<div class="row" id="clock">${txt("modelday", "Учебная дата", data.day, "date")}${txt("modeltime", "Текущее время", timeText(data.minute), "time")}${btn("jumpClock", "Продвинуть часы")}</div>`,
  );
  on("jumpClock", () => {
    const t = val("modeltime").split(":").map(Number);
    send(
      "clock",
      { day: val("modelday"), minute: t[0] * 60 + t[1], serial: data.serial },
      {
        preview: () =>
          "<p>Перевод учебных часов необратим для этой базы. Просроченные запросы будут закрыты.</p>",
      },
    );
  });
}
function adminPanel() {
  const old = $("#clock");
  if (old) old.remove();
  setClock();
}
function exchange() {
  const el = $("#exchange");
  if (!el) return;
  if (role !== "S") {
    el.innerHTML =
      "<section>Для импорта и выгрузки нужен старший профиль.</section>";
    return;
  }
  const keep = store.exportId ?? data.snapshots?.[0]?.id;
  el.innerHTML = `<section><h2>Снимки из окна C</h2><p class="muted">Выберите код. Сохранённые строки не пересчитываются.</p><div class="row">${select("snapshotId", "Снимок", data.snapshots?.map((s) => [s.id, "№ " + s.id + " · " + showDate(s.day) + " · " + (s.filter || "все") + " · ред. " + s.serial]) || [], keep)}${btn("loadReport", "Открыть снимок")}${btn("export", "Скачать report.csv", "main")}</div><div id="reportPreview"></div></section>
 <section><h2>Импорт: ${studio ? "комнаты" : "экземпляры"}</h2><p class="muted">CSV в UTF-8. Заголовок: ${studio ? "room;title;opens;closes" : "copy;book;title;author"}</p><div class="row"><label>Источник<input type="file" id="csvfile" accept=".csv,text/csv"></label>${btn("import", "Проверить CSV", "main")}</div><div id="importFailure"></div>${tbl(
   ["Время", "Файл", "Автор", "Принято", "Пропущено", "Причина отказа"],
   (data.imports || []).map((x) => [
     esc(x.at),
     esc(x.filename),
     esc(x.actor),
     x.added,
     x.skipped,
     esc(x.reason),
   ]),
   "Файлы ещё не загружались.",
 )}</section>`;
  on("import", async () => {
    const file = $("#csvfile").files[0];
    if (!file) return inputError("Сначала выберите CSV", "csvfile");
    if (file.size > 700000)
      return inputError("Разбейте файл на части до 700 КБ", "csvfile");
    let csv;
    try {
      csv = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
    } catch {
      return inputError("Нужна кодировка UTF-8", "csvfile");
    }
    const r = await send(
      "import",
      { csv, name: file.name },
      {
        preview: (v) =>
          `<p>Принять: ${v.added}. Пропустить: ${v.skipped}.</p>` +
          tbl(
            v.headers,
            v.rows.map((r) => r.map(esc)),
          ),
        fail: (v) =>
          ($("#importFailure").innerHTML =
            `<p class="bad">${esc(v.message)}. Данные не изменены.</p>`),
      },
    );
    if (r)
      tell(
        `Принято ${r.added}, пропущено ${r.skipped}. Коды: ${r.ids.join(", ")}.`,
      );
  });
  on("loadReport", async () => {
    try {
      const m = await request("/snapshot?id=" + num("snapshotId"));
      store.exportId = m.id;
      $("#reportPreview").innerHTML = tableReport(m);
    } catch (e) {
      tell(e.message, true, e.field);
    }
  });
  on("export", async () => {
    try {
      const f = await request(
        "/report.csv?id=" + num("snapshotId"),
        null,
        true,
      );
      const link = document.createElement("a");
      link.download = "report.csv";
      link.href = URL.createObjectURL(f);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      tell("Файл report.csv подготовлен.");
    } catch (e) {
      tell(e.message, true, e.field);
    }
  });
}
function tableReport(v) {
  return (
    `<p>Версия данных: ${v.serial}${v.id ? " · Снимок № " + v.id : ""}</p>` +
    tbl(
      v.headers,
      v.rows.map((x) => x.map(esc)),
      "Совпадений нет. В CSV останется только строка заголовков.",
    ) +
    Object.entries(v.details)
      .map(
        ([k, arr]) =>
          `<details class="compact"><summary>${esc(k)}: первичные записи (${arr.length})</summary>` +
          tbl(
            studio
              ? ["Сеанс", "Дело", "Время", "Состояние"]
              : ["Экземпляр", "Дело", "Состояние", "Срок"],
            arr.map((x) =>
              studio
                ? [
                    x.id,
                    x.case_id,
                    timeText(x.start) + "–" + timeText(x.finish),
                    badge(x.state),
                  ]
                : [
                    esc(x.code || "Запрос"),
                    x.case_id || "нет",
                    badge(x.state),
                    x.due || x.until || "нет",
                  ],
            ),
          ) +
          "</details>",
      )
      .join("")
  );
}
function reportSection() {
  return `<section><h2>${studio ? "Занятость залов" : "Движение фонда"}</h2><p>${studio ? "По дню сеанса, без минут настройки." : "Остатки на текущий момент. Дата задаёт проверку просрочки."}</p><div class="row">${txt("asof", "Дата проверки", store.asof || data.day, "date")}${txt("codeFilter", studio ? "Код зала (пусто: все)" : "Код издания (пусто: все)", store.filter ?? "")}${btn("lookup", "Показать")}${btn("saveReport", "Сохранить снимок", "main")}</div><div id="summaryResults" aria-live="polite"></div></section>`;
}
function reportBind() {
  const params = () => ({
    day: (store.asof = val("asof")),
    filter: (store.filter = val("codeFilter")),
  });
  const show = async () => {
    const v = params(),
      el = $("#summaryResults");
    el.textContent = "Расчёт…";
    try {
      const m = await request("/summary?" + new URLSearchParams(v));
      store.report = m;
      el.innerHTML = tableReport(m);
      dirty = false;
    } catch (e) {
      el.textContent = e.message;
      tell(e.message, true);
    }
  };
  on("lookup", show);
  on("saveReport", async () => {
    const r = await send("snapshot", {
      ...params(),
      serial: store.report?.serial ?? data.serial,
    });
    if (r) {
      $("#summaryResults").innerHTML = tableReport(r);
      tell(`Сохранён снимок № ${r.id}. Откройте его в B4.`);
    }
  });
  if (connected) show();
}
function calculation() {
  const fields = studio
    ? txt("fromA", "Начало первой записи", "10:00", "time") +
      txt("untilA", "Конец первой записи", "11:00", "time") +
      txt("fromB", "Начало второй записи", "11:10", "time") +
      txt("untilB", "Конец второй записи", "11:40", "time")
    : txt("fromA", "Дата выдачи", "2026-12-31", "date") +
      txt("loanDays", "Дней", 2, "number");
  root.insertAdjacentHTML(
    "beforeend",
    `<details id="calculator"><summary>Проверить правило без записи в базу</summary><div class="fields tools">${fields}</div><div class="row">${btn("calculate", "Рассчитать")}</div><output id="answerRule" aria-live="polite"></output></details>`,
  );
  on("calculate", async () => {
    const el = $("#answerRule");
    el.textContent = "Расчёт…";
    const input = studio
      ? {
          start: val("fromA"),
          end: val("untilA"),
          next: val("fromB"),
          finish: val("untilB"),
        }
      : { start: val("fromA"), days: val("loanDays") };
    try {
      const r = await request("/calculate?" + new URLSearchParams(input));
      el.innerHTML = studio
        ? `<p class="note">${esc(r.result)}. ${r.gap >= 0 ? "Зазор: " + r.gap + " мин." : "Есть пересечение."}</p>`
        : `<div id="receipt" class="ticket"><h3>Расчёт срока возврата</h3><p>Выдача: ${showDate(input.start)}. Срок: ${esc(input.days)} дн.</p><p>До переноса: ${showDate(r.raw)}. Добавлено: ${r.shift} дн.</p><p class="duedate">Вернуть до ${showDate(r.result)}</p></div>${btn("printRule", "Печать расчёта")}`;
      on("printRule", () => window.print());
    } catch (e) {
      el.textContent = e.message;
      el.classList.add("bad");
    }
  });
}
const draftKey = () => `drafts:${who}`;
function drafts() {
  return JSON.parse(localStorage.getItem(draftKey()) || "[]");
}
function removeDraft(id) {
  localStorage.setItem(
    draftKey(),
    JSON.stringify(drafts().filter((r) => r.id !== id)),
  );
}
function addDraft(draft) {
  const list = drafts().filter((i) => i.id !== draft.id);
  list.push(draft);
  localStorage.setItem(draftKey(), JSON.stringify(list));
}
async function deliverDraft(id) {
  const row = drafts().find((x) => x.id === id);
  if (!row) return;
  row.pending = true;
  addDraft(row);
  return send(row.edit ? "edit" : "send", row.body, {
    cid: id,
    done: () => {
      removeDraft(id);
      if (typeof resetEditor === "function") resetEditor();
      tab = 3;
    },
    fail: (e) => {
      if (e.offline) {
        tell(
          "Нет связи. Заявка сохранена на устройстве. После подключения отправьте её из черновиков.",
          true,
        );
      } else {
        row.pending = false;
        addDraft(row);
      }
      if ($("#draftBox")) displayDrafts();
    },
  });
}
function draftNow(body, edit, sendNow, id) {
  if (busy) return;
  const row = {
    id: id || crypto.randomUUID(),
    body: { ...body, owner: who, ...(edit ? basis(edit) : {}) },
    edit: !!edit,
    pending: false,
  };
  const old = drafts().find((r) => r.id === row.id);
  if (old?.pending && JSON.stringify(old.body) !== JSON.stringify(row.body))
    return tell(
      "Сначала уточните состояние отложенной команды. Состав уже отправленного пакета менять нельзя.",
      true,
    );
  addDraft(row);
  if (typeof remember === "function") remember(row.id);
  dirty = false;
  sessionStorage.removeItem(keyForm());
  if (sendNow) return deliverDraft(row.id);
  resetEditor();
  draw();
  tell("Черновик сохранён на устройстве.");
}
function displayDrafts() {
  const panel = $("#draftBox");
  const list = drafts();
  panel.innerHTML =
    `<h2>Черновики · ${list.length}</h2>` +
    list
      .map(
        (r, i) =>
          `<article><p>${summary(r.body)}</p><p class="muted">${r.pending ? "Ответ не получен. Повтор с исходным кодом." : "На устройстве"} · ${esc(r.id.slice(0, 8))}</p><div class="row">${item("deliverDraft", r.id, "Отправить из черновиков", "main")}${r.pending ? "" : item("draftEdit", r.id, "Открыть") + item("discardDraft", r.id, "Удалить", "warn")}</div></article>`,
      )
      .join("") +
    (list.length
      ? ""
      : '<p class="muted">Оставьте заявку здесь, если хотите отправить её позже.</p>');
  actions(
    {
      deliverDraft,
      discardDraft: async (id) => {
        if (
          (await choice(
            "Удалить черновик?",
            "<p>На сервере ничего не изменится.</p>",
          )) === "yes"
        ) {
          removeDraft(id);
          resetEditor();
          draw();
        }
      },
      draftEdit: async (id) => {
        if (!(await leave())) return;
        const r = drafts().find((x) => x.id === id);
        loadDraft(r);
        draw();
      },
    },
    panel,
  );
}
function changes(c) {
  const source = c.history.filter((x) => ["sent"].includes(x.state));
  if (source.length < 2) return "";
  const old = source.at(-2).payload,
    now = source.at(-1).payload;
  const keys = studio
    ? { room: "Зал", items: "Даты и время", needs: "Оборудование" }
    : { book: "Издание", until: "Срок заявки", point: "Пункт" };
  const rep = (v) =>
    Array.isArray(v)
      ? v
          .map((y) =>
            typeof y === "string" ? y : y.day + " " + y.start + "–" + y.end,
          )
          .join(", ")
      : v;
  return (
    "<h3>Сравнение отправок</h3>" +
    tbl(
      ["Поле", "Было", "Стало"],
      Object.entries(keys)
        .filter(([k]) => JSON.stringify(now[k]) !== JSON.stringify(old[k]))
        .map(([k, v]) => [
          v,
          esc(rep(old[k])),
          `<mark>${esc(rep(now[k]))}</mark>`,
        ]),
      "Поля не менялись.",
    )
  );
}
