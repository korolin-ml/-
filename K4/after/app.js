let slotChoice = null;
function sessionOf(id) {
  return data.sessions.find((x) => x.id === Number(id));
}
function pageOne() {
  const active = data.rooms.filter((x) => x.active);
  const day = store.date ?? data.sessions[0]?.day ?? week(data.day, 4);
  root.innerHTML = `<section><div class="toolbar"><h2>План на день</h2>${btn("create", "Новая бронь", "main")}</div><div class="tools">${txt("date", "Дата", day, "date")}${select("roomf", "Зал", [["", "Все залы"], ...rooms()], store.room)}${txt("clientf", "Код клиента", store.client || "")}${box("narrow", "От 60 минут", store.narrow)}${btn("reset", "Все даты")}</div><div id="tracks"></div><div id="schedule"></div></section><section><h2>Заявки и решения</h2><div id="inbox"></div></section>`;
  const render = () => {
    store.date = val("date");
    store.narrow = $("#narrow").checked;
    store.room = val("roomf");
    store.client = val("clientf");
    const rows = data.sessions.filter(
      (x) =>
        (!store.date || store.date === x.day) &&
        (!store.room || store.room === x.room) &&
        x.owner.includes(store.client.toUpperCase()) &&
        (!store.narrow || x.finish - x.start >= 60),
    );
    $("#tracks").innerHTML = store.date
      ? daySchedule(
          store.date,
          active.filter((r) => !store.room || r.code === store.room),
        )
      : '<p class="muted">Выберите день для отображения шкалы.</p>';
    const pick = (k) => {
      store.focusSession = +k;
      go(3, sessionOf(k).case_id);
    };
    actions({ track: pick }, $("#tracks"));
    listing(
      "schedule",
      rows,
      ["Сеанс", "Зал", "Дата", "Время", "Клиент", "Состояние"],
      (x) => [
        item("pick", x.id, "№ " + x.id),
        x.room,
        showDate(x.day),
        time(x.start) + "–" + time(x.finish),
        x.owner,
        badge(x.state),
      ],
      [
        [
          "По времени",
          (a, b) => a.day.localeCompare(b.day) || a.start - b.start,
        ],
        ["По залу", (a, b) => a.room.localeCompare(b.room) || a.id - b.id],
      ],
      { pick },
    );
  };
  render();
  $("#narrow").onchange = $("#date").onchange = $("#roomf").onchange = render;
  $("#clientf").oninput = render;
  on("reset", () => {
    store = { date: "" };
    delete viewStore[role + ":" + who + ":schedule"];
    draw();
  });
  on("create", () => {
    slotChoice = null;
    go(3, 0);
  });
  casesTable("inbox", data.cases, (k) => go(2, k));
}
function deskDetail(c) {
  const el = $("#domain-detail");
  const date = c.payload.items[0].day;
  el.innerHTML = `<section><h2>Основание и соседи</h2>${daySchedule(date)}${calendar(activeDay(date))}</section>`;
  actions({ track: (k) => go(2, sessionOf(k).case_id) }, el);
}
function direct() {
  return `<section><div class="toolbar"><h2>Новая серия</h2>${btn("back", "Назад")}</div>${select("owner", "Клиент", persons(), store.person)}${calendarForm(slotChoice || {})}${btn("book", "Проверить бронь", "main")}</section>`;
}
function deskSchedules(c) {
  if (!c) return direct();
  const rows = data.sessions.filter((x) => x.case_id === c.id);
  const s =
    rows.find((x) => x.id === store.focusSession) ||
    rows.find((x) => x.state !== "cancelled") ||
    rows[0];
  const offers = data.suggestions.filter(
    (v) => v.status === "sent" && v.case_id === c.id,
  );
  return `<section>${stampLine(c)}<p>Изначально: ${summary(c.payload)}</p><div class="row">${btn("back", "К списку")}${c.state === "sent" ? btn("approve", "Проверить серию", "main") : ""}${c.allowed.includes("publish") ? btn("publish", "Подтвердить итог", "main") : ""}${btn("add", "Новая бронь")}</div>${offers.map((z) => `<div class="note"><p>${esc(z.note)}. Новое время: ${z.room} · ${showDate(z.day)}, ${time(z.start)}–${time(z.finish)}</p>${item("offer", z.id, "Передать заказчику", "main")}</div>`).join("")}${calendar(rows)}${
    s
      ? `<h3>Отдельный сеанс</h3>${select(
          "row",
          "Сеанс",
          rows.map((x) => [
            x.id,
            "№ " + x.id + " · " + showDate(x.day) + " · " + time(x.start),
          ]),
          s.id,
        )}${s.state === "cancelled" ? "<p>Эта бронь отменена.</p>" : `<div class="fields">${txt("day", "Дата", s.day, "date")}${txt("start", "Начало", time(s.start), "time")}${txt("end", "Окончание", time(s.finish), "time")}</div><div class="row">${btn("adjust", "Проверить изменение")}${btn("cancel", "Отменить сеанс", "warn")}</div>`}`
      : ""
  }</section>`;
}
function senior() {
  return `<div class="paper"><section><h2>Перенос серии</h2><p class="tagline">Выберите сеансы одной серии либо записи одного клиента в один день.</p><div class="scroll" id="selection" tabindex="0">${
    data.sessions
      .filter((x) => x.state !== "cancelled")
      .map((x) =>
        box(
          "sid" + x.id,
          `№ ${x.id} · ${x.owner} · ${x.room} · ${showDate(x.day)} ${time(x.start)}–${time(x.finish)}`,
          x.case_id === selected,
        ),
      )
      .join("") || '<p class="muted">Нужны активные брони.</p>'
  }</div><div class="row">${select("toRoom", "Новый зал", rooms(), rooms().find(([k]) => k !== data.sessions.find((x) => x.case_id === selected)?.room)?.[0] || "Y")}${btn("move", "Проверить перенос", "main")}</div></section>
 <section><h2>Подбор окна</h2><div class="fields">${select("loc", "Зал", rooms())}${txt("slotDay", "Дата", store.date || week(data.day, 4), "date")}${txt("length", "Длительность, мин", 30, "number")}</div>${btn("slots", "Найти начала")}<div id="starts" class="slot-actions"></div></section>
 <details><summary>Справочник залов</summary><div class="fields">${txt("hall", "Код")}${txt("hallName", "Название")}${txt("opens", "Открытие", "09:00", "time")}${txt("closes", "Закрытие", "19:00", "time")}</div>${btn("roomAdd", "Добавить зал")}<hr><div class="row">${select("archive", "Неактивный зал", rooms())}${btn("retire", "Перенести в архив", "warn")}</div></details><details><summary>Добавить прибор</summary><div class="fields">${txt("gearId", "Код")}${txt("gearTitle", "Название")}${select(
   "kind",
   "Тип",
   [
     ["mic", "Микрофон"],
     ["desk", "Пульт"],
   ],
 )}</div>${btn("device", "Добавить прибор")}</details></div>`;
}
function editor() {
  const c = caseRow(selected);
  root.innerHTML = `<div class="${role === "S" ? "split" : ""}">${deskSchedules(c)}${role === "S" ? senior() : ""}</div>`;
  if (!c) scheduleDates(slotChoice);
  on("back", previous);
  on("add", () => {
    slotChoice = null;
    go(3, 0);
  });
  on("approve", () => send("approve", basis(c), { preview: approvePreview }));
  on("publish", () => send("publish", basis(c)));
  actions({ offer: (id) => send("offer", { ...basis(c), offer: +id }) });
  on("book", () => {
    let b = formSession();
    if (!b) return;
    store.person = val("owner");
    send(
      "book",
      { ...b, owner: val("owner") },
      {
        preview: approvePreview,
        done: (r) => {
          store.date = b.items[0].day;
          slotChoice = null;
        },
      },
    );
  });
  if ($("#row"))
    $("#row").onchange = () => {
      store.focusSession = num("row");
      draw();
    };
  on("adjust", () =>
    send(
      "adjust",
      {
        ...basis(c),
        session: num("row"),
        day: val("day"),
        start: val("start"),
        end: val("end"),
      },
      {
        preview: () =>
          "<p>При изменении времени прежний лист подготовки заменяется новым.</p>",
      },
    ),
  );
  on("cancel", () =>
    send(
      "cancel",
      { ...basis(c), session: num("row") },
      { preview: () => "<p>Сеанс и резерв техники будут отменены.</p>" },
    ),
  );
  on("move", () => {
    const ids = $$("#selection input:checked").map((i) => +i.id.slice(3));
    if (!ids.length) return inputError("Отметьте хотя бы один сеанс", "toRoom");
    const versions = Object.fromEntries(
      ids.map((i) => {
        const k = sessionOf(i).case_id;
        return [k, caseRow(k).version];
      }),
    );
    send(
      "move",
      { ids, room: val("toRoom"), versions },
      {
        preview: (r) =>
          `<p>В зал ${esc(r.room)} будут перенесены сеансы ${r.ids.join(", ")}. Старые листы подготовки станут недействительными.</p>`,
        message: "Вся серия перенесена. В окне C доступны новые задания.",
      },
    );
  });
  on("slots", async () => {
    try {
      const r = await request(
        "/slots?" +
          new URLSearchParams({
            day: val("slotDay"),
            room: val("loc"),
            duration: num("length"),
          }),
      );
      $("#starts").innerHTML =
        r.starts.map((v) => item("slot", v, v, "main")).join("") ||
        "Подходящих окон нет.";
      actions(
        {
          slot: (st) => {
            slotChoice = {
              room: r.room,
              items: [
                { day: r.day, start: st, end: time(minutes(st) + r.duration) },
              ],
            };
            dirty = false;
            selected = 0;
            draw();
            tell("Выбранное время будет проверено заново перед записью.");
          },
        },
        $("#starts"),
      );
    } catch (e) {
      tell(e.message, true, "length");
    }
  });
  on("roomAdd", () =>
    send("room", {
      room: val("hall"),
      title: val("hallName"),
      start: val("opens"),
      end: val("closes"),
    }),
  );
  on("device", () =>
    send("device", {
      device: val("gearId"),
      title: val("gearTitle"),
      kind: val("kind"),
    }),
  );
  on("retire", () =>
    send(
      "retire",
      { room: val("archive") },
      {
        preview: () =>
          "<p>Зал исчезнет из списка для записи. История сохранится.</p>",
      },
    ),
  );
}
function audit() {
  desk4();
  $("#exchange").insertAdjacentHTML(
    "beforebegin",
    "<section><h2>Переносы</h2>" +
      tbl(
        ["Сеанс", "Зал", "Прежнее время", "Новое время", "Автор"],
        data.moves.map((m) => [
          m.session_id,
          m.old_room + " → " + m.new_room,
          showDate(m.old_day) + " " + time(m.old_start),
          showDate(m.new_day) + " " + time(m.new_start),
          esc(m.author),
        ]),
        "Переносов пока нет.",
      ) +
      "</section>",
  );
  exchange();
}
function paint() {
  [pageOne, desk2, editor, audit][tab - 1]();
}
init();
