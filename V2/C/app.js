let chosenTask = 0;
const linked = (t) => data.sessions.find((x) => x.id === t.session_id),
  units = (t) => data.assignments.filter((x) => x.task_id === t.id);
function activeTask() {
  return (
    data.tasks.find((t) => t.id === chosenTask) ||
    data.tasks.find((t) => ["new", "packed"].includes(t.state)) ||
    data.tasks[0]
  );
}
function reference(t) {
  const x = linked(t);
  return { ...basis(caseRow(x.case_id)), task: t.id, session: x.id };
}
function caption(t) {
  const x = linked(t);
  return `Лист ${t.id} · ${x.room} · ${showDate(x.day)} ${time(x.start)} · ${titleOf(t.state)}`;
}
function chooser(t) {
  return select(
    "task",
    "Задание",
    data.tasks.map((a) => [a.id, caption(a)]),
    t.id,
  );
}
function bindTask() {
  if ($("#task"))
    $("#task").onchange = () => {
      chosenTask = num("task");
      draw();
    };
}
function reservation(t) {
  const x = linked(t);
  return `<div class="note"><b>Сеанс № ${x.id} · Дело № ${x.case_id} · ред. ${caseRow(x.case_id).version}</b><br>${esc(x.owner)} · ${x.room} · ${showDate(x.day)}, ${time(x.start)}–${time(x.finish)}</div>`;
}
function busyOther(t, k) {
  const x = linked(t);
  return data.assignments.find(
    (a) =>
      a.device === k &&
      a.task_id !== t.id &&
      a.day === x.day &&
      a.start < x.finish &&
      x.start < a.finish,
  );
}
function route() {
  const day =
    store.day ||
    data.assignments[0]?.day ||
    data.sessions[0]?.day ||
    week(data.day, 4);
  root.innerHTML = `<section><div class="toolbar"><h2>Маршрут приборов</h2><div class="tools">${txt("date", "Дата", day, "date")}</div></div><div id="routes"></div></section><section><h2>Задания</h2><div id="tasks"></div></section>`;
  function list() {
    store.day = val("date");
    const lines = data.gear.map((g) => ({
      label: g.code + " · " + g.title,
      items: data.assignments
        .filter((v) => v.device === g.code && v.day === store.day)
        .map((x) => ({ ...x, id: x.session_id })),
    }));
    const clashes = [];
    for (const t of data.tasks.filter(
      (t) => linked(t).day === store.day && t.state === "new",
    ))
      for (const k of t.needs) {
        const other = busyOther(t, k);
        if (other) clashes.push({ k, t, other });
      }
    $("#routes").innerHTML =
      rail("Инв. код", lines) +
      lines
        .map(
          (r) =>
            `<div class="act"><b>${esc(r.label)}</b>${r.items.map((x) => item("track", x.id, x.room + " " + time(x.start) + "–" + time(x.finish))).join("") || "<span>Свободен</span>"}</div>`,
        )
        .join("") +
      clashes
        .map(
          ({ k, t, other }) =>
            `<div class="note">${item("clash", t.id, `${k}: пересечение № ${other.session_id} и № ${t.session_id}`, "warn")}</div>`,
        )
        .join("");
    const rows = data.tasks
      .filter((t) => linked(t).day === store.day)
      .map((t) => ({
        ...t,
        ...{ room: linked(t).room, owner: linked(t).owner },
      }));
    listing(
      "tasks",
      rows,
      ["Лист", "Зал", "Время", "Приборы", "Этап", ""],
      (t) => [
        t.id,
        t.room,
        time(linked(t).start) + "–" + time(linked(t).finish),
        esc(t.needs.join(", ")),
        badge(t.state),
        item("open", t.id, "Открыть"),
      ],
      [
        ["По залу", (a, b) => a.room.localeCompare(b.room) || a.id - b.id],
        [
          "По времени",
          (a, b) => linked(a).start - linked(b).start || a.id - b.id,
        ],
      ],
      { open: (k) => pick(k) },
    );
    actions(
      {
        track: (k) =>
          pick(data.tasks.find((t) => t.session_id === Number(k)).id),
        clash: (k) => {
          const p = clashes.find((x) => x.t.id === +k);
          choice(
            "Две брони, один прибор",
            calendar([
              linked(p.t),
              data.sessions.find((s) => s.id === p.other.session_id),
            ]),
            [
              ["yes", "Подобрать комплект"],
              ["no", "Закрыть"],
            ],
          ).then((v) => {
            if (v === "yes") pick(k);
          });
        },
      },
      $("#routes"),
    );
  }
  function pick(k) {
    chosenTask = +k;
    go(2, linked(activeTask()).case_id);
  }
  list();
  $("#date").onchange = list;
}
function empty() {
  root.innerHTML =
    "<section>Нет заданий. Подтвердите бронь в B, затем обновите этот список.</section>";
}
function pack() {
  const t = activeTask();
  if (!t) return empty();
  const x = linked(t),
    chosen = units(t);
  root.innerHTML = `<div class="split"><section>${chooser(t)}${reservation(t)}<h2>Потребность: ${esc(t.needs.join(", "))}</h2>${devices(data.gear, chosen.length ? chosen.map((v) => v.device) : t.needs)}<div class="row">${["new", "packed"].includes(t.state) ? btn("pack", "Зарезервировать", "main") : ""}${btn("list", "К листу подготовки")}</div></section><section><h2>Доступность на время сеанса</h2>${data.gear
    .map((g) => {
      const a = busyOther(t, g.code);
      return `<div class="sheet"><b>${esc(choiceDevice(g))}</b><p class="${a ? "bad" : "ind"}">${a ? "Сеанс № " + a.session_id + " в " + a.room + ", " + time(a.start) + "–" + time(a.finish) : chosen.some((v) => v.device === g.code) ? "В этом комплекте" : "Свободен"}</p></div>`;
    })
    .join("")}</section></div>`;
  bindTask();
  on("pack", () => {
    const pick = selectedDevices();
    send(
      "pack",
      { ...reference(t), devices: pick },
      {
        done: () => {
          chosenTask = t.id;
          tab = 3;
        },
      },
    );
  });
  on("list", () => go(3, x.case_id));
}
function prepare() {
  const t = activeTask();
  if (!t) return empty();
  const refs = reference(t),
    ls = units(t);
  const mic = data.gear.filter((x) => x.kind === "mic");
  const prior = ls
    .filter((x) => mic.some((m) => m.code === x.device))
    .map((x) => x.device);
  root.innerHTML = `<div class="split"><section>${chooser(t)}${reservation(t)}<h2>Проверено: ${ls.filter((x) => x.checked).length} из ${t.needs.length}</h2>${ls.map((a) => `<div class="record"><b>${a.device}</b>${a.checked ? "Готово" : "Не проверено"}${t.state === "packed" ? item("check", a.device, a.checked ? "Снять отметку" : "Проверить") : ""}</div>`).join("") || '<p class="empty">Сначала подберите комплект.</p>'}<div class="row">${btn("back", "К подбору")}${["new", "packed"].includes(t.state) ? btn("ready", "Подтвердить готовность", "main") : badge(t.state)}</div></section><section><h2>Замена микрофона</h2>${
    prior.length && t.state === "packed"
      ? `<p>Меняется только выбранный интервал. Новый прибор нужно проверить ещё раз.</p><div class="fields">${select("old", "Старый", prior)}${select(
          "device",
          "Новый",
          mic.map((g) => [g.code, choiceDevice(g)]),
          mic.find((g) => !prior.includes(g.code))?.code,
        )}</div>${btn("swap", "Заменить микрофон")}`
      : "<p>Для замены нужен незакрытый комплект с микрофоном.</p>"
  }</section></div>`;
  bindTask();
  on("back", () => go(2, refs.caseId));
  on("swap", () =>
    send("swap", { ...refs, old: val("old"), device: val("device") }),
  );
  actions({
    check: (k) =>
      send("check", {
        ...refs,
        device: k,
        checked: !ls.find((x) => x.device === k).checked,
      }),
  });
  on("ready", () => send("ready", refs));
}
function failures() {
  const tasks = data.tasks.filter((t) => ["new", "packed"].includes(t.state)),
    t = tasks.find((x) => x.id === chosenTask) || tasks[0];
  const x = t && linked(t);
  const missing = data.tasks.filter((t) =>
    ["new", "problem", "packed"].includes(t.state),
  );
  const reason = (t) =>
    t.reason ||
    (t.state === "packed"
      ? "Не завершена проверка"
      : t.needs.some((k) => busyOther(t, k))
        ? "Занят прибор"
        : "Нет резерва");
  const groups = [...new Set(missing.map(reason))];
  root.innerHTML = `<div class="split"><section><h2>Сеансы без готового комплекта</h2>${
    groups
      .map(
        (k) =>
          `<h3>${esc(k)} · ${missing.filter((t) => reason(t) === k).length}</h3>` +
          missing
            .filter((t) => reason(t) === k)
            .map((s) => `<p>${esc(caption(s))}</p>`)
            .join(""),
      )
      .join("") || "<p>Все задания обработаны.</p>"
  }</section><section><h2>Предложение переноса</h2>${
    t
      ? `${select(
          "task",
          "Лист",
          tasks.map((v) => [v.id, caption(v)]),
          t.id,
        )}<div class="fields">${select("room", "Зал", rooms(), x.room)}${txt("day", "Дата", week(x.day, 1), "date")}${txt("start", "Начало", time(x.start), "time")}${txt("end", "Окончание", time(x.finish), "time")}</div>${txt("note", "Причина")}<div class="act">${btn("propose", "Отправить в студию", "main")}</div>`
      : "Нет сеансов для переноса."
  }</section></div>${reportSection()}`;
  bindTask();
  on("propose", () =>
    send("propose", {
      ...reference(t),
      room: val("room"),
      day: val("day"),
      start: val("start"),
      end: val("end"),
      note: val("note"),
    }),
  );
  reportBind();
}
function paint() {
  [route, pack, prepare, failures][tab - 1]();
}
init();
