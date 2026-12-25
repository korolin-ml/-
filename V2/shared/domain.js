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
  root.innerHTML = `<section><div class="toolbar"><h2>Заявки и решения</h2>${btn("previous", "Назад к списку")}</div><div id="requests"></div></section><div id="details-pane"></div>`;
  on("previous", previous);
  casesTable("requests", data.cases, (i) => go(2, i));
  const pane = $("#details-pane");
  if (!c) {
    pane.innerHTML =
      "<section>Откройте дело по номеру. Здесь появится история его редакций.</section>";
    return;
  }
  pane.innerHTML = `<section id="current">${stampLine(c)}<p>${summary(c.payload)}</p><div class="row">${c.state === "sent" ? txt("note", "Причина возврата или отказа") + btn("revise", "Вернуть на правку") + btn("reject", "Отклонить", "warn") : ""}${btn("process", "К проведению", "main")}${c.allowed.includes("publish") ? btn("publish", "Подтвердить итог", "main") : ""}</div>${changes(c)}${history(c)}</section><div id="domain-detail"></div>`;
  for (const a of ["revise", "reject"])
    on(a, () => send(a, { ...basis(c), note: val("note") }));
  on("publish", () => send("publish", basis(c)));
  on("process", () => go(3, c.id));
  deskDetail(c);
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
function approvePreview(r) {
  return `<p>Проверено сеансов: ${r.sessions.length}. После подтверждения вся серия будет записана вместе.</p>`;
}
const fit = (v, min, max) => Math.min(max, Math.max(min, v));
function rail(
  title,
  lines,
  from = 480,
  to = 1320,
  gaps = false,
  selectedDay = "",
) {
  let begin = Math.min(
    from,
    ...lines.flatMap((r) => r.items.map((x) => Math.floor(x.start / 60) * 60)),
  );
  let stop = Math.max(
    to,
    ...lines.flatMap((r) => r.items.map((x) => Math.ceil(x.finish / 60) * 60)),
  );
  const span = stop - begin || 1,
    pc = (n) => (100 * n) / span;
  const percent = (n) => pc(n - begin);
  const ticks = Array.from({ length: 7 }, (_, i) =>
    Math.round(begin + (span * i) / 6),
  );
  const make = (r) =>
    `<div class="rail"><b>${esc(r.label)}</b><div class="track">${ticks
      .slice(1, -1)
      .map((n) => `<i style="left:${percent(n)}%"></i>`)
      .join("")}${r.items
      .map((x) => {
        const hint = [
          x.room,
          showDate(x.day),
          time(x.start),
          time(x.finish),
          x.owner || "занято",
        ].join(" · ");
        const st = `left:${percent(x.start)}%;width:${pc(x.finish - x.start)}%`;
        const bar = x.id
          ? `<span class="rail-slot ${x.conflict ? "fault" : x.case_id === selected ? "chosen" : ""}" style="${st}" title="${esc(hint)}"><button aria-label="${esc(hint)}" type="button" data-action="track" data-key="${x.id}">${esc(x.owner || x.room)}</button></span>`
          : `<span aria-label="${esc(hint)}" class="spanbar" style="${st}"></span>`;
        const edge = (a, b) =>
          `<span aria-hidden="true" class="gap" style="left:${percent(a)}%;width:${pc(b - a)}%"></span>`;
        return (
          (gaps
            ? edge(Math.max(x.start - 10, begin), x.start) +
              edge(x.finish, Math.min(x.finish + 10, stop))
            : "") + bar
        );
      })
      .join("")}</div></div>`;
  return `<div class="rail-area" tabindex="0" role="group" aria-label="${esc(title)}"><div class="rail-body"><div class="rail"><small>${esc(title)}</small><div class="axis">${ticks.map((v) => `<span>${time(v)}</span>`).join("")}</div></div>${lines.map(make).join("")}</div></div><p class="muted">${gaps ? "Полоса обозначает сеанс, штриховка показывает десять минут настройки." : "На дорожках показаны интервалы фактического резерва."}</p>`;
}
const activeDay = (day, room) =>
  data.sessions.filter(
    (x) =>
      x.day === day && x.state !== "cancelled" && (!room || x.room === room),
  );
function daySchedule(day, roomsList = data.rooms.filter((r) => r.active)) {
  const tracks = roomsList.map((r) => ({
    label: r.code + " · " + r.title,
    items: activeDay(day, r.code),
  }));
  return (
    rail(showDate(day), tracks, 480, 1320, true) +
    `<div class="slot-actions">${tracks.flatMap((r) => r.items.map((x) => (x.id ? item("track", x.id, `${x.room} ${time(x.start)}–${time(x.finish)} · № ${x.id}`) : `<span>${esc(x.room)} ${time(x.start)}–${time(x.finish)} занято</span>`))).join("") || "<span>На эту дату сеансов нет.</span>"}</div>`
  );
}
function choiceDevice(d) {
  return (
    d.code +
    " · " +
    d.title +
    " (" +
    (d.kind === "mic" ? "микрофон" : "пульт") +
    ")"
  );
}
function selectedDevices() {
  return $$("#equipment input:checked").map((x) => x.value);
}
function devices(list, picks) {
  return `<fieldset id="equipment" tabindex="-1"><legend>Оборудование</legend><div class="checkboxes">${list.map((g) => `<label class="check"><input type="checkbox" value="${esc(g.code)}" id="dev-${esc(g.code)}" ${picks.includes(g.code) ? "checked" : ""}>${esc(choiceDevice(g))}</label>`).join("")}</div></fieldset>`;
}
function calendarForm(p = {}) {
  const row = p.items?.[0] || {},
    r = rooms();
  if (!r.length && p.room) r.push([p.room, p.room]);
  const gear = data.gear.length
    ? data.gear
    : [
        { code: "K1", title: "Вокальный", kind: "mic" },
        { code: "P1", title: "Основной пульт", kind: "desk" },
      ];
  return `<div class="fields">${select("room", "Комната", r.length ? r : ["X", "Y", "Z"], p.room)}${txt("day", "Первая дата", row.day || week(data.day, 4), "date")}${txt("start", "Начало", row.start || "10:00", "time")}${txt("duration", "Длительность, мин", row.end ? minutes(row.end) - minutes(row.start) : 60, "number", 'min="1" max="1439"')}${txt("count", "Недель", p.items?.length || 1, "number", 'min="1" max="52"')}</div><div class="toolbar"><b>Даты серии</b>${btn("dates", "Перестроить по неделям")}</div><div id="weeks" class="days"></div>${devices(gear, p.needs || ["K1"])}<div id="clockResult" aria-live="polite"></div>`;
}
function scheduleDates(source) {
  function dates(initial) {
    if (
      !val("day") ||
      num("count") < 1 ||
      num("count") > 52 ||
      !Number.isInteger(num("count"))
    )
      return inputError("Укажите дату и от 1 до 52 недель", "count");
    const days =
      initial?.items?.map((x) => x.day) ||
      Array.from({ length: num("count") }, (_, i) => week(val("day"), i * 7));
    $("#weeks").innerHTML = days
      .map(
        (x) =>
          `<label><input id="week${x}" type="checkbox" checked><span>${new Date(x + "T00:00:00Z").toLocaleDateString("ru-RU", { weekday: "short", timeZone: "UTC" })} · ${showDate(x)}</span></label>`,
      )
      .join("");
    update();
  }
  function update() {
    const d = num("duration");
    const s = minutes(val("start"));
    const count = $$("#weeks input:checked").length;
    $("#clockResult").innerHTML =
      `<p class="note">Выбрано дат: ${count}. ${d > 0 && s + d < 1440 ? "Запись до " + time(s + d) + ". В студии между сеансами нужно 10 минут." : "Проверьте время в пределах одного дня."}</p>`;
    if (app === "A" && connected) {
      const room = data.rooms.find((x) => x.code === val("room"));
      if (!room || !val("day")) return;
      const base = new Date(val("day") + "T00:00:00Z").getUTCDay();
      const first = week(val("day"), -((base + 6) % 7));
      const days = Array.from({ length: 7 }, (_, i) => week(first, i));
      function issues(day) {
        return activeDay(day, room.code).filter(
          (x) => Math.max(s - x.finish, x.start - (s + d)) < 10,
        );
      }
      const dates = $$("#weeks input:checked").map((i) => i.id.slice(4));
      const near = dates.flatMap((k) => issues(k));
      $("#extraA").innerHTML =
        `<section><h2>Неделя в зале ${esc(room.code)}</h2><p class="muted">Выберите день первого сеанса. Время под кнопкой показывает занятый соседний интервал.</p><div class="tray">${days
          .map(
            (k) =>
              `<button class="leftBtn" type="button" data-action="firstDay" data-key="${k}" aria-pressed="${val("day") === k}">${showDate(k)}<span>${
                issues(k)
                  .map((x) => time(x.start) + "–" + time(x.finish))
                  .join(", ") || "Нет пересечений"
              }</span></button>`,
          )
          .join(
            "",
          )}</div>${s < room.opens || s + d > room.closes ? '<p class="bad">Запись вне рабочих часов зала.</p>' : ""}${near.length ? "<h3>Помехи в выбранные даты</h3>" + calendar(near) : "<p>Соседние сеансы не мешают выбранным датам. Окончательная проверка в студии.</p>"}</section>`;
      actions(
        {
          firstDay: (k) => {
            $("#day").value = k;
            dirty = true;
            $("#day").onchange();
          },
        },
        $("#extraA"),
      );
    }
  }
  dates(source);
  on("dates", () => dates(null));
  $("#count").onchange = $("#day").onchange = () => dates(null);
  $("#duration").oninput = $("#start").oninput = $("#weeks").oninput = update;
  $("#room").onchange = update;
}
function formSession() {
  const start = val("start"),
    end = minutes(start) + num("duration");
  if (!start || !Number.isInteger(end) || num("duration") < 1 || end >= 1440)
    return inputError(
      "Интервал должен оканчиваться в этот же день",
      "duration",
    );
  let items = $$("#weeks input:checked").map((i) => ({
    day: i.id.slice(4),
    start,
    end: time(end),
  }));
  if (!items.length) return inputError("Отметьте хотя бы одну дату", "day");
  const needs = selectedDevices();
  if (!needs.length) return inputError("Отметьте прибор", "equipment");
  return { room: val("room"), needs, items };
}
