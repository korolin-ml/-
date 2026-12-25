const fieldsA = seriesForm,
  dataA = seriesData,
  bindA = dateList;
function catalog() {
  root.innerHTML =
    '<section><h2>Режим работы</h2><div id="catalog"></div></section>';
  listing(
    "catalog",
    data.rooms,
    ["Код", "Комната", "Открытие", "Закрытие", "Действие"],
    (r) => [
      r.code,
      esc(r.title),
      time(r.opens),
      time(r.closes),
      item("choose", r.code, "Выбрать", "main"),
    ],
    [
      ["По коду", (a, b) => a.code.localeCompare(b.code)],
      ["По открытию", (a, b) => a.opens - b.opens],
    ],
    {
      choose: (k) => {
        editing = null;
        current = { room: k };
        go(2, 0);
      },
    },
  );
}
let current = null,
  editing = null;
function startEdit(c) {
  current = c.payload;
  editing = c;
  go(2, c.id);
}
function paint() {
  if (tab === 3) {
    mine();
    return;
  }
  if (tab === 4) {
    root.innerHTML = `<section><h2>Результаты рассмотрения</h2>${
      data.cases
        .filter((x) => x.state !== "sent")
        .map(detailResult)
        .join("") ||
      '<p class="empty">Ответов нет. Отправьте заявку и дождитесь решения.</p>'
    }</section>`;
    return;
  }
  if (tab === 1) {
    catalog();
    return;
  }
  root.innerHTML = `<section><h2>${editing ? "Правка дела № " + editing.id : "Новая заявка"}</h2>${editing ? `<p class="note">${esc(editing.message)}</p>` : ""}${fieldsA(current || {})}<div class="row">${btn("deliver", editing ? "Отправить исправление" : "Отправить заявку", "main")}${btn("clear", "Новая форма")}</div></section>`;
  bindA(current);
  on("clear", () => {
    current = null;
    editing = null;
    draw();
  });
  on("deliver", () =>
    send(
      editing ? "edit" : "send",
      { ...dataA(), owner: who, ...(editing ? basis(editing) : {}) },
      {
        done: () => {
          current = null;
          editing = null;
          tab = 3;
        },
      },
    ),
  );
}
init();
