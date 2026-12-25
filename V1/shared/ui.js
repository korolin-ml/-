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
const REV = 1;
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
  n.className = bad ? "bad" : "";
  $$(".error").forEach((el) => el.remove());
  $$("[aria-invalid]").forEach((x) => {
    x.removeAttribute("aria-invalid");
    x.removeAttribute("aria-describedby");
  });
  if (bad) {
    lastError = s;
    const x = document.getElementById(field);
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
    d.returnValue = "no";
    for (const [k] of options) on("pick-" + k, () => d.close(k));
    d.onclose = () => {
      source?.focus();
      resolve(d.returnValue);
    };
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
  for (const [k, n] of Object.entries(v || {})) {
    const x = document.getElementById(k);
    if (x && root.contains(x)) {
      if (x.type === "checkbox") x.checked = n;
      else if (x.type !== "file") x.value = n;
    }
  }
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
async function send(action, params = {}, options = {}) {
  if (busy) return null;
  busy = true;
  const key = keyForm();
  const cid = options.cid || crypto.randomUUID();
  const body = { action, commandId: cid, ...params };
  tell();
  $("#status").textContent = "Обработка команды…";
  try {
    if (options.preview) {
      const result = await request("/preview", body);
      const html =
        options.preview instanceof Function
          ? options.preview(result)
          : `<p>Проверка пройдена. Пока ничего не записано.</p><pre>${esc(JSON.stringify(result, null, 2))}</pre>`;
      if ((await choice("Проверка перед записью", html)) !== "yes") return null;
      body.serial = result.serial;
    }
    const r = await request("/command", body);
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
    if (!e.target.closest(".tools") && !e.target.hasAttribute("data-filter"))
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
