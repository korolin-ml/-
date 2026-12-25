const persons = () =>
  data.people
    .filter((x) => x.active)
    .map((x) => [x.code, x.code + " · " + x.alias]);
function casesTable(id, rows, fn) {
  listing(
    id,
    rows,
    ["Дело", "Профиль", "Заявка", "Состояние", "Версия"],
    (c) => [
      item("open", c.id, "№ " + c.id),
      esc(c.owner),
      `<div class="wide">${summary(c.payload)}</div>`,
      badge(c.state),
      c.version,
    ],
    defaults,
    { open: fn },
  );
}
function desk2() {
  const c = caseRow(selected);
  root.innerHTML = `<section><div class="line"><h2>Поступившие заявки</h2>${btn("previous", "Назад к списку")}</div><div id="requests"></div></section><div id="details-pane"></div>`;
  on("previous", previous);
  casesTable("requests", data.cases, (i) => go(2, i));
  const pane = $("#details-pane");
  if (!c) {
    pane.innerHTML =
      "<section>Откройте дело по номеру. Здесь появится история его редакций.</section>";
    return;
  }
  pane.innerHTML = `<section id="current">${stampLine(c)}${history(c)}<div class="row">${c.state === "sent" ? txt("note", "Причина возврата или отказа") + btn("revise", "Вернуть на правку") + btn("reject", "Отклонить", "warn") : ""}${btn("process", "К проведению", "main")}${c.allowed.includes("publish") ? btn("publish", "Подтвердить итог", "main") : ""}</div></section>`;
  for (const a of ["revise", "reject"])
    on(a, () => send(a, { ...basis(c), note: val("note") }));
  on("publish", () => send("publish", basis(c)));
  on("process", () => go(3, c.id));
}
function desk4() {
  const c = caseRow(selected) || data.cases[0];
  root.innerHTML = `<section>${select(
    "record",
    "Дело",
    data.cases.map((x) => [x.id, "№ " + x.id + " · " + x.owner]),
    c?.id,
  )}${
    c
      ? stampLine(c) +
        history(c) +
        tbl(
          ["№", "Действие", "Автор", "Версия", "Данные"],
          data.events
            .filter((x) => x.case_id === c.id)
            .map((x) => [
              x.id,
              esc(x.kind),
              esc(x.actor),
              x.version,
              esc(x.details),
            ]),
        )
      : '<p class="empty">Дел пока нет.</p>'
  }</section><div id="exchange"></div>`;
  $("#record").onchange = (e) => {
    selected = +e.target.value;
    draw();
  };
}
function mine() {
  const c = caseRow(selected) || data.cases[0];
  root.innerHTML = `<section><div id="mine"></div></section>${c ? `<section>${stampLine(c)}${history(c)}${c.state === "revise" ? btn("edit", "Исправить заявку", "main") : ""}</section>` : ""}`;
  casesTable("mine", data.cases, (i) => go(3, i));
  on("edit", () => startEdit(c));
}
const commonPair = (c) => ({ caseId: c.id, version: c.version });
function detailResult(c) {
  return `<article>${stampLine(c)}<p>${summary(c.payload)}</p></article>`;
}
function week(start, n) {
  const dt = new Date(start + "T12:00Z");
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}
function getCase() {
  return caseRow(selected) || data.cases[0];
}
const time = (m) =>
  String(Math.floor(m / 60)).padStart(2, "0") +
  ":" +
  String(m % 60).padStart(2, "0");
const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const rooms = () =>
  data.rooms
    .filter((r) => r.active)
    .map((r) => [r.code, r.code + " · " + r.title]);
const summary = (p) =>
  `${esc(p.room)} · ${p.items.map((x) => showDate(x.day) + " " + esc(x.start) + "–" + esc(x.end)).join(", ")} · ${esc(p.needs.join(", "))}`;
function calendar(lines) {
  return tbl(
    ["Дата", "Зал", "Время", "Заявитель", "Состояние"],
    lines.map((x) => [
      showDate(x.day),
      esc(x.room),
      time(x.start) + "–" + time(x.finish),
      esc(x.owner),
      badge(x.state),
    ]),
    "Здесь пока нет записей.",
  );
}
function seriesForm(p = {}) {
  const t = p.items?.[0] || {};
  return `<div class="fields">${select("room", "Комната", rooms(), p.room)}${txt("day", "Первая дата", t.day || "2027-04-05", "date")}${txt("start", "Начало", t.start || "10:00", "time")}${txt("end", "Окончание", t.end || "11:00", "time")}${txt("count", "Недель", p.items?.length || 1, "number", 'min="1" max="52"')}${txt("needs", "Инв. коды через запятую", p.needs?.join(", ") || "K1")}</div><div class="row">${btn("dates", "Построить даты")}<span class="muted">Исключите ненужные даты</span></div><div class="row" id="weeks"></div>`;
}
function dateList(p) {
  const gen = () => {
    if (
      !val("day") ||
      num("count") < 1 ||
      num("count") > 52 ||
      !Number.isInteger(num("count"))
    ) {
      tell("Укажите дату и от 1 до 52 недель", true, "count");
      return;
    }
    const days =
      p?.items?.map((x) => x.day) ||
      Array.from({ length: num("count") }, (_, i) => week(val("day"), i * 7));
    $("#weeks").innerHTML = days
      .map((x) => box("week" + x, showDate(x), true))
      .join("");
    p = null;
  };
  gen();
  on("dates", gen);
  $("#day").onchange = $("#count").onchange = gen;
}
function seriesData() {
  return {
    room: val("room"),
    needs: val("needs")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    items: $$("#weeks input:checked").map((i) => ({
      day: i.id.slice(4),
      start: val("start"),
      end: val("end"),
    })),
  };
}
function approvePreview(r) {
  return `<p>Проверено сеансов: ${r.sessions.length}. После подтверждения вся серия будет записана вместе.</p>`;
}
