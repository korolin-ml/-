const pending = () =>
  data.sessions
    .filter((x) => x.state === "booked")
    .map((x) => ({
      ...x,
      c: caseRow(x.case_id),
      ref: { session: x.id },
      line: `Сеанс ${x.id} · ${x.room} · ${showDate(x.day)} · ${time(x.start)}–${time(x.finish)}`,
    }));
const operation = "ready";
function paint() {
  if (tab === 4) {
    desk4();
    return;
  }
  const rows = pending();
  const r = rows.find((x) => x.id === selected) || rows[0];
  if (tab === 1) {
    root.innerHTML = '<section id="work"></section>';
    listing(
      "work",
      rows,
      ["Дело", "Задание", "Основание"],
      (x) => [x.c.id, x.line, item("pick", x.id, "Открыть")],
      [
        ["По поступлению", (a, b) => a.id - b.id],
        ["По делу", (a, b) => a.c.id - b.c.id],
      ],
      { pick: (s) => go(2, s) },
      "Нет новых заданий. Обновите список после подтверждения в B.",
    );
    return;
  }
  root.innerHTML = r
    ? `<section>${stampLine(r.c)}<h2>${r.line}</h2>${tab === 2 ? history(r.c) + btn("next", "К решению", "main") : btn("done", "Подтвердить готовность", "main")}</section>`
    : "<section>Ожидайте поступления работы из B.</section>";
  on("next", () => go(3, r.id));
  on("done", () =>
    send(operation, { ...basis(r.c), ...r.ref }, { done: () => (tab = 4) }),
  );
}
init();
