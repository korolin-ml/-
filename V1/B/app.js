function pageOne() {
  root.innerHTML = `<section><div class="line"><h2>Сеансы</h2>${btn("create", "Новая бронь", "main")}</div><div class="tools">${txt("date", "Дата", store.date || "", "date")}${select("roomf", "Зал", [["", "Все"], ...rooms()], store.room)}${btn("reset", "Все даты")}</div><div id="schedule"></div></section><section><h2>Заявки и решения</h2><div id="inbox"></div></section>`;
  const render = () => {
    store.date = val("date");
    store.room = val("roomf");
    const rows = data.sessions.filter(
      (x) =>
        (!store.date || store.date === x.day) &&
        (!store.room || store.room === x.room),
    );
    listing(
      "schedule",
      rows,
      ["Дело", "Зал", "Дата", "Начало", "Конец", "Клиент", "Состояние"],
      (x) => [
        item("pick", x.case_id, "№ " + x.case_id),
        esc(x.room),
        showDate(x.day),
        time(x.start),
        time(x.finish),
        x.owner,
        badge(x.state),
      ],
      [
        [
          "По времени",
          (a, b) => a.day.localeCompare(b.day) || a.start - b.start,
        ],
        ["По залу", (a, b) => a.room.localeCompare(b.room)],
      ],
      { pick: (k) => go(3, k) },
    );
  };
  render();
  $("#date").onchange = $("#roomf").onchange = render;
  on("reset", () => {
    store.date = "";
    store.room = "";
    draw();
  });
  on("create", () => go(3, 0));
  casesTable("inbox", data.cases, (k) => go(2, k));
}
function editor() {
  const c = caseRow(selected);
  if (!c) {
    root.innerHTML = `<section><h2>Создать бронь</h2>${select("owner", "Клиент", persons())}${seriesForm()}<div class="row">${btn("book", "Проверить бронь", "main")}${btn("return", "Отмена")}</div></section>`;
    dateList();
    on("book", () =>
      send(
        "book",
        { ...seriesData(), owner: val("owner") },
        { preview: approvePreview },
      ),
    );
    on("return", previous);
    return;
  }
  const list = data.sessions.filter((x) => x.case_id === c.id);
  root.innerHTML = `<section>${stampLine(c)}<p>${summary(c.payload)}</p><div class="row">${btn("back", "К заявке")}${c.state === "sent" ? btn("approve", "Проверить серию", "main") : ""}${btn("add", "Новая бронь")}</div>${calendar(list)}<div class="row">${list
    .filter((s) => s.state !== "cancelled")
    .map((s) => item("cancel", s.id, "Отменить № " + s.id, "warn"))
    .join("")}</div></section>`;
  on("approve", () => send("approve", basis(c), { preview: approvePreview }));
  on("back", () => go(2, c.id));
  on("add", () => go(3, 0));
  actions({
    cancel: (k) =>
      send(
        "cancel",
        { ...basis(c), session: +k },
        { preview: () => "<p>Это время станет свободным.</p>" },
      ),
  });
}
function paint() {
  [pageOne, desk2, editor, desk4][tab - 1]();
}
init();
