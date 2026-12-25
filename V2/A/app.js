const fieldsA = calendarForm,
  dataA = formSession;
const bindA = (p) => {
  scheduleDates(p);
  if (!connected)
    $("#extraA").innerHTML =
      '<p class="note">Вы работаете без связи. Сервер проверит доступность после подключения.</p>';
};
function catalog() {
  const day = store.day || week(data.day, 4);
  root.innerHTML = `<section><div class="toolbar"><div><h2>Свободное время</h2><p class="tagline">Сравните залы. Приборы резервируются отдельно от комнаты.</p></div><div class="tools">${txt("date", "День записи", day, "date")}${btn("new", "Создать серию", "main")}</div></div><div id="tracks"></div></section><section><h2>Часы и техника</h2><p>${data.gear.map((x) => esc(choiceDevice(x))).join(" · ")}</p><div id="catalog"></div></section>`;
  const paintDay = () => {
    store.day = val("date") || day;
    $("#tracks").innerHTML = daySchedule(store.day);
    actions({
      track: (key) => {
        const x = data.sessions.find((v) => v.id === +key);
        go(3, x.case_id);
      },
    });
  };
  paintDay();
  $("#date").onchange = () => {
    store.day = val("date");
    draw();
  };
  on("new", () =>
    choose({ items: [{ day: store.day, start: "10:00", end: "11:00" }] }),
  );
  listing(
    "catalog",
    data.rooms.filter((r) => r.active),
    ["Зал", "Работает", "Свободные интервалы с учётом настройки", ""],
    (r) => {
      let cursor = r.opens,
        free = [];
      for (const x of activeDay(store.day, r.code).sort(
        (a, b) => a.start - b.start,
      )) {
        if (x.start - 10 > cursor)
          free.push(time(cursor) + "–" + time(x.start - 10));
        cursor = Math.max(cursor, x.finish + 10);
      }
      if (cursor < r.closes) free.push(time(cursor) + "–" + time(r.closes));
      return [
        `<b>${esc(r.code)} · ${esc(r.title)}</b>`,
        time(r.opens) + "–" + time(r.closes),
        `<div class="wide">${free.join(" · ") || "Нет окон"}</div>`,
        item("choose", r.code, "Выбрать", "main"),
      ];
    },
    [
      ["По коду", (a, b) => a.code.localeCompare(b.code)],
      ["По открытию", (a, b) => a.opens - b.opens],
    ],
    {
      choose: (k) =>
        choose({
          room: k,
          items: [{ day: store.day, start: "10:00", end: "11:00" }],
        }),
    },
  );
}
function mine() {
  const c = getCase();
  const lines = data.sessions.filter((x) => x.case_id === c?.id && x.id);
  root.innerHTML = `<section><div id="mine"></div></section>${c ? `<section>${stampLine(c)}<div class="row">${c.state === "revise" ? btn("edit", "Исправить заявку", "main") : ""}${btn("changes", "Мои изменения")}</div>${changes(c)}${history(c)}<h3>Сеансы по датам</h3>${calendar(lines)}<div class="row">${lines.map((x) => item("day", x.id, showDate(x.day) + " · " + x.room)).join("")}</div><div id="dayView"></div></section>` : ""}`;
  casesTable("mine", data.cases, (i) => go(3, i));
  on("edit", () => startEdit(c));
  on("changes", () => go(4, c.id));
  actions({
    day: (key) => {
      const x = lines.find((v) => v.id === +key);
      $("#dayView").innerHTML =
        `<h3>${showDate(x.day)} · ${esc(titleOf(x.state))}</h3>` +
        calendar(activeDay(x.day, x.room));
    },
  });
}
function answers() {
  const pending = data.suggestions.filter((v) => v.status === "offered");
  root.innerHTML = `<section><h2>Предложения студии</h2>${
    pending
      .map((z) => {
        const s = data.sessions.find((x) => x.id === z.session_id);
        return `<article><h3>Дело № ${z.case_id}</h3><dl><dt>Сейчас</dt><dd>${s.room}, ${showDate(s.day)} · ${time(s.start)}–${time(s.finish)}</dd><dt>Предложение</dt><dd>${z.room}, ${showDate(z.day)} · ${time(z.start)}–${time(z.finish)}</dd></dl><p>${esc(z.note)}</p><div class="row">${item("agree", z.id, "Принять перенос", "main")}${txt("reason" + z.id, "Причина отказа")}${item("decline", z.id, "Отказаться", "warn")}</div></article>`;
      })
      .join("") || '<p class="empty">Согласование переноса не требуется.</p>'
  }</section><section><h2>Мои бронирования</h2>${calendar(data.sessions.filter((x) => x.id))}${data.cases.map((c) => `<article>${stampLine(c)}${changes(c)}</article>`).join("")}</section>`;
  function respond(k, act) {
    const z = pending.find((v) => v.id === +k);
    let note = val("reason" + k);
    if (act === "decline" && !note)
      return inputError("Объясните причину", "reason" + k);
    send(act, { ...basis(caseRow(z.case_id)), offer: z.id, note });
  }
  actions({
    agree: (k) => respond(k, "agree"),
    decline: (k) => respond(k, "decline"),
  });
}
let current = null,
  editing = null,
  token = null;
function resetEditor() {
  current = null;
  editing = null;
  token = null;
}
function remember(t) {
  token = t;
}
function loadDraft(r) {
  current = r.body;
  editing = r.edit
    ? { ...caseRow(r.body.caseId), id: r.body.caseId, version: r.body.version }
    : null;
  token = r.id;
}
async function startEdit(c) {
  if (!(await leave())) return;
  resetEditor();
  current = c.payload;
  editing = c;
  go(2, c.id);
}
async function choose(p) {
  if (!(await leave())) return;
  resetEditor();
  current = p;
  go(2, 0);
}
function editor() {
  const p = current || {};
  root.innerHTML = `<div class="split"><section><h2>${editing ? "Правка дела № " + editing.id : "Новая заявка"}</h2>${editing ? `<p class="note">${esc(editing.message)}</p>` : ""}${fieldsA(p)}<div class="row">${btn("deliver", editing ? "Отправить исправление" : "Отправить заявку", "main")}${btn("saveDraft", "Сохранить черновик")}${btn("clear", "Новая форма")}</div></section><div><section id="draftBox"></section><div id="extraA"></div></div></div>`;
  bindA(current);
  displayDrafts();
  function submit(now) {
    const body = dataA();
    if (body) draftNow(body, editing, now, token);
  }
  on("deliver", () => submit(true));
  on("saveDraft", () => submit(false));
  on("clear", async () => {
    if (await leave()) {
      resetEditor();
      draw();
    }
  });
}
function paint() {
  [catalog, editor, mine, answers][tab - 1]();
}
init();
