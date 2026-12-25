const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const [mode, addr, dir, phase] = process.argv.slice(2),
  base = +addr,
  studio = "01" === "01";
const out = path.resolve("runs"),
  screens = path.join(out, "screens");
fs.mkdirSync(screens, { recursive: true });
const origin = "http://127.0.0.1:",
  port = (i) => origin + (base + i);
const log = [],
  issues = [],
  checks = {},
  extras = {};
let context, A, B, C, browser;
const save = (name, data) => fs.writeFileSync(path.join(out, name), data);
function test(key, actual, expected, subject) {
  assert.deepEqual(actual, expected, key);
  checks[key] = {
    сценарий: subject,
    ожидание: expected,
    факт: actual,
    статус: "Пройдено",
    версия: mode.startsWith("v1") ? "V1" : "V2",
  };
  console.log(key, subject);
}
async function open(i) {
  const p = await context.newPage();
  p.on("pageerror", (e) => {
    issues.push(e.message);
    console.error(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("Failed to load resource"))
      issues.push(m.text());
  });
  p.setDefaultTimeout(4800);
  await p.goto(port(i));
  await p.waitForFunction(
    () => !!document.querySelector("#version")?.textContent,
  );
  return p;
}
async function click(p, s) {
  log.push(p.url().split(":").pop() + " " + s);
  await p.locator(s).first().click();
}
const nav = async (p, i) => {
  await click(p, `nav button[data-page="${i}"]`);
  await p.locator(`nav [aria-current][data-page="${i}"]`).waitFor();
};
const fill = async (p, id, value) => {
  await p.locator("#" + id).fill(String(value));
};
const select = async (p, id, v) => p.locator("#" + id).selectOption(String(v));
const has = (p, t) =>
  p.getByText(t, { exact: false }).first().waitFor({ state: "visible" });
async function ready(p) {
  await p.waitForFunction(
    () =>
      typeof busy !== "undefined" &&
      !busy &&
      !document.querySelector("#status").textContent.includes("Запрашиваем"),
  );
}
async function snap(p, name) {
  await ready(p);
  await p.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await p.screenshot({
    path: path.join(screens, name + ".png"),
    fullPage: true,
    animations: "disabled",
  });
}
async function reload(p) {
  const done = p.waitForResponse(
    (r) => r.url().endsWith("/state") && r.request().method() === "GET",
  );
  await click(p, "#refresh");
  await done;
  await ready(p);
}
async function mutate(p, s, exp = 200, preview = false) {
  let reply = p.waitForResponse(
    (r) => r.url().endsWith("/command") && r.request().method() === "POST",
  );
  await click(p, s);
  if (preview) await click(p, "#pick-yes");
  const res = await reply;
  const v = await res.json();
  assert.equal(res.status(), exp, JSON.stringify(v));
  await ready(p);
  return v;
}
const state = async () =>
  await (
    await fetch(port(0) + "/state", { headers: { "X-Profile": "S" } })
  ).json();
const value = (p, id) => p.locator("#" + id).inputValue();
async function v1() {
  await nav(A, 2);
  await snap(A, "V1-A");
  await mutate(A, "#deliver");
  await reload(B);
  await click(B, "[data-action=open]");
  await fill(B, "note", "Уточните данные");
  await mutate(B, "#revise");
  await reload(A);
  await click(A, "#edit");
  await fill(A, studio ? "start" : "point", studio ? "10:05" : "Север");
  await mutate(A, "#deliver");
  await reload(B);
  await click(B, "#process");
  await mutate(B, studio ? "#approve" : "#issue", 200, true);
  if (!studio) {
    await B.check("#damage");
    await mutate(B, "#return", 200, true);
  }
  await snap(B, "V1-B");
  await reload(C);
  await click(C, "[data-action=pick]");
  await click(C, "#next");
  await snap(C, "V1-C");
  await mutate(C, "#done");
  await reload(B);
  await nav(B, 2);
  await mutate(B, "#publish");
  await reload(A);
  await snap(A, "V1-result");
  const m = await state();
  test(
    "V04",
    [m.cases[0].state, m.cases[0].version],
    [studio ? "ready" : "closed", studio ? 6 : 7],
    "Полный цикл с исправлением через три окна V1",
  );
}
async function primary() {
  if (studio) {
    await click(B, "#create");
    async function applyBooking(room, start, end, ok = true) {
      await select(B, "room", room);
      await fill(B, "start", start);
      await fill(B, "end", end);
      if (ok) return await mutate(B, "#book", 200, true);
      const pr = B.waitForResponse(
        (r) => r.url().endsWith("/preview") && r.request().method() === "POST",
      );
      await click(B, "#book");
      const response = await pr;
      assert.equal(response.status(), 409);
      await ready(B);
      return await response.json();
    }
    await applyBooking("X", "10:00", "11:00");
    await click(B, "#add");
    await applyBooking("Y", "10:00", "11:00");
    await click(B, "#add");
    let err = await applyBooking("X", "10:35", "11:20", false);
    await snap(B, "V1-refusal");
    await click(B, "#return");
    if (await B.locator("#pick-discard").isVisible())
      await click(B, "#pick-discard");
    await nav(B, 1);
    await click(B, '[data-action=pick][data-key="1"]');
    await mutate(B, "[data-action=cancel]", 200, true);
    await click(B, "#add");
    await applyBooking("X", "10:35", "11:20");
    await nav(B, 1);
    await snap(B, "V1-schedule");
    await B.reload();
    await has(B, "10:35");
    const model = await state();
    test(
      "V05",
      [
        err.gap,
        model.sessions.filter((x) => x.state === "booked").map((x) => x.room),
      ],
      [-25, ["Y", "X"]],
      "П-01: отказ, отмена и повторная бронь через B",
    );
  } else {
    await click(B, "#create");
    await select(B, "copy", "K01");
    await fill(B, "days", 2);
    await mutate(B, "#issue", 200, true);
    await click(B, "#add");
    await select(B, "copy", "K01");
    const pr = B.waitForResponse(
      (r) => r.url().endsWith("/preview") && r.request().method() === "POST",
    );
    await click(B, "#issue");
    assert.equal((await pr).status(), 409);
    await ready(B);
    await snap(B, "V1-refusal");
    await click(B, "#back");
    if (await B.locator("#pick-discard").isVisible())
      await click(B, "#pick-discard");
    await nav(B, 1);
    await fill(B, "date", "2026-04-03");
    await B.check("#late");
    await has(B, "Найдено: 0");
    assert.equal(await B.locator("#loans tbody tr").count(), 0);
    await fill(B, "date", "2026-04-04");
    await B.locator("#date").blur();
    await has(B, "Просрочено");
    await snap(B, "V1-overdue");
    await click(B, "[data-action=pick]");
    await fill(B, "day", "2026-04-04");
    await mutate(B, "#return", 200, true);
    await B.reload();
    await has(B, "04.04.2026");
    const m = await state();
    test(
      "V05",
      [m.loans.length, m.loans[0].closed, m.copies[0].state],
      [1, "2026-04-04", "free"],
      "П-01: граница просрочки, отказ и возврат через B",
    );
  }
}
const api = async (role, action, params = {}, user = "") => {
  let r = await fetch(port(0) + "/command", {
    method: "POST",
    headers: {
      "X-User": user,
      "X-Profile": role,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ commandId: crypto.randomUUID(), action, ...params }),
  });
  const v = await r.json();
  assert.equal(r.status, 200, JSON.stringify(v));
  return v;
};
async function profile(p, key) {
  await Promise.all([p.waitForEvent("load"), select(p, "profile", key)]);
  await p.waitForFunction(
    () => !!document.querySelector("#version").textContent,
  );
  await ready(p);
}
const rating = async (p) => p.locator("#notice").innerText();
function noPromise(p) {
  return p.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/preview"),
  );
}
async function cancelDirty(p, num) {
  await click(p, `nav button[data-page="${num}"]`);
  await click(p, "#pick-discard");
  await p.locator(`nav [aria-current][data-page="${num}"]`).waitFor();
}
async function fit(p, screen) {
  const sizes = [
    [1366, 768, 1],
    [1366, 768, 1.25],
    [1024, 768, 2],
    [1024, 768, 1],
    [1024, 768, 1.25],
    [819, 768, 1],
    [390, 844, 1],
    [320, 760, 1],
  ];
  for (const [w, h, zoom] of sizes) {
    await p.setViewportSize({ width: w, height: h });
    let r = await p.evaluate(async (z) => {
      document.body.style.zoom = String(z);
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      return {
        doc: document.documentElement.scrollWidth,
        w: innerWidth,
        small: [...document.querySelectorAll("button")]
          .filter(
            (e) => e.offsetWidth && (e.offsetWidth < 44 || e.offsetHeight < 44),
          )
          .map((e) => [
            e.id || e.dataset.action || e.innerText,
            e.offsetWidth,
            e.offsetHeight,
          ]),
      };
    }, zoom);
    (extras.widths ??= []).push([screen, w, zoom, r.doc]);
    assert(r.doc <= w + 1, JSON.stringify([screen, w, zoom, r]));
    if (w <= 390)
      assert.deepEqual(
        r.small,
        [],
        screen + ": малая область нажатия " + JSON.stringify(r.small),
      );
    if (w == 390) await snap(p, screen + "-mobile");
  }
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.evaluate(() => (document.body.style.zoom = "1"));
}
async function multi(p, screen) {
  await ready(p);
  await snap(p, screen);
  await fit(p, screen);
}
async function walk() {
  await multi(A, "A1");
  await click(A, studio ? "#new" : '[data-action=choose][data-key="B1"]');
  await fill(A, studio ? "duration" : "point", studio ? 0 : "");
  await click(A, "#deliver");
  await has(A, studio ? "Интервал должен" : "Заполните поле");
  test(
    "U02",
    await value(A, studio ? "start" : "until"),
    studio ? "10:00" : "2026-04-14",
    "Отказ в A не стирает заполненное поле",
  );
  await snap(A, "A2-refusal");
  if (studio) {
    await fill(A, "duration", 60);
    await fill(A, "count", 3);
    await click(A, "#dates");
    await A.uncheck("#week2027-04-12");
  } else await fill(A, "point", "Центральный");
  await multi(A, "A2");
  const input = await mutate(A, "#deliver");
  test(
    "U01",
    [input.caseId, input.version],
    [1, 1],
    "Заявка на экране A принята один раз",
  );
  await reload(B);
  await click(B, "[data-action=open]");
  await fill(
    B,
    "note",
    studio ? "Нужна запись с 10:05" : "Укажите пункт Север",
  );
  await mutate(B, "#revise");
  await reload(A);
  await click(A, "#edit");
  if (studio) await fill(A, "start", "10:05");
  else await fill(A, "point", "Север");
  const r = await mutate(A, "#deliver");
  assert.equal(r.version, 3);
  await reload(B);
  await multi(B, "B2");
  await click(B, "#process");
  await multi(B, "B3");
  const passed = await mutate(B, "#approve", 200, true);
  test(
    "U03",
    passed.state,
    studio ? "booked" : "reserved",
    "Предпросмотр и проведение в B",
  );
  if (studio) {
    await nav(B, 1);
    await multi(B, "B1");
    await reload(C);
    await multi(C, "C1");
    await click(C, "[data-action=open]");
    await multi(C, "C2");
    await mutate(C, "#pack");
    const bad = await mutate(C, "#ready", 409);
    test(
      "U06",
      [bad.status, await value(C, "task")],
      [409, "1"],
      "Не все позиции готовы, выбор листа сохранён",
    );
    await snap(C, "C3-refusal");
    await mutate(C, "[data-action=check]");
    await multi(C, "C3");
    const result = await mutate(C, "#ready");
    test(
      "U05",
      result.state,
      "review",
      "Готовность отправлена на подтверждение",
    );
    await select(C, "task", 2);
    await click(C, "#back");
    await mutate(C, "#pack");
    await mutate(C, "[data-action=check]");
    await mutate(C, "#ready");
    await nav(C, 4);
    await multi(C, "C4");
  } else {
    await reload(A);
    await nav(A, 4);
    await multi(A, "A4");
    await mutate(A, "[data-action=ack]");
    await reload(B);
    await fill(B, "days", 14);
    await mutate(B, "#issue", 200, true);
    await nav(B, 1);
    await multi(B, "B1");
    await click(B, "[data-action=pick]");
    await B.check("#damage");
    await mutate(B, "#return", 200, true);
    await reload(C);
    await multi(C, "C1");
    await mutate(C, "#accept");
    await fill(C, "description", "Надрыв обложки");
    await fill(C, "duration", 0);
    const bad = await mutate(C, "#defect", 422);
    test(
      "U06",
      [bad.status, await value(C, "description")],
      [422, "Надрыв обложки"],
      "Некорректная длительность, описание сохранено",
    );
    await snap(C, "C2-refusal");
    await fill(C, "duration", 45);
    await mutate(C, "#defect");
    await fill(C, "description", "Расклейка корешка");
    await fill(C, "duration", 20);
    await select(C, "urgency", 3);
    await multi(C, "C2");
    await mutate(C, "#defect");
    await nav(C, 3);
    await multi(C, "C3");
    await fill(C, "note", "Склейка проверена");
    await mutate(C, "#pass");
    await nav(C, 4);
    await mutate(C, "#finish", 409);
    await snap(C, "C4-blocked");
    await click(C, '[data-action=inspect][data-key="1"]');
    await fill(C, "note", "Укреплена обложка");
    await mutate(C, "#pass");
    await nav(C, 4);
    await multi(C, "C4");
    const result = await mutate(C, "#finish");
    test(
      "U05",
      result.state,
      "review",
      "Оба дефекта закрыты, акт передан библиотекарю",
    );
  }
  await reload(B);
  await nav(B, 2);
  await mutate(B, "#publish");
  await reload(A);
  await nav(A, 3);
  await multi(A, "A3");
  if (studio) {
    await nav(A, 4);
    await multi(A, "A4");
  }
  await nav(B, 4);
  await multi(B, "B4");
  const m = await state(),
    last = m.cases[0];
  test(
    "E01",
    [last.id, last.state, last.history.slice(0, 3).map((x) => x.state)],
    [1, studio ? "ready" : "closed", ["sent", "revise", "sent"]],
    "П-07: правка под тем же номером и итог в A",
  );
  assert.equal(m.cases.length, 1);
  test(
    "R01",
    extras.widths.length,
    96,
    "Восемь размеров и масштабов на всех 12 экранах",
  );
}
async function files() {
  await nav(B, 4);
  const folder = path.resolve("data");
  const upload = async (x) =>
    B.locator("#csvfile").setInputFiles(path.join(folder, x));
  await upload("invalid.csv");
  let pending = noPromise(B);
  await click(B, "#import");
  const fail = await pending;
  await ready(B);
  assert.equal(fail.status(), 422);
  const mess = await fail.json();
  test(
    "U04",
    [
      mess.line,
      await B.locator("#csvfile").evaluate((e) => e.files[0].name),
      (await state())[studio ? "rooms" : "copies"].length,
    ],
    [4, "invalid.csv", 0],
    "Строка 4 отклонена, файл сохранён, база пуста",
  );
  await snap(B, "B4-invalid");
  await upload("input.csv");
  await click(B, "#import");
  await B.locator("#pick-yes").waitFor();
  await B.screenshot({ path: path.join(screens, "B4-preview.png") });
  const imp = await mutate(B, "#pick-yes");
  assert.equal(imp.added, 2);
  await upload("input.csv");
  const repeated = await mutate(B, "#import", 200, true);
  assert.equal(repeated.skipped, 2);
  const key = studio ? "X" : "B1";
  await reload(C);
  await nav(C, 4);
  const shot = async (key) => {
    await fill(C, "codeFilter", key);
    const answer = C.waitForResponse(
      (r) => r.url().includes("/summary?") && r.request().method() === "GET",
    );
    await click(C, "#lookup");
    await answer;
    return await mutate(C, "#saveReport");
  };
  async function download(id) {
    await reload(B);
    await select(B, "snapshotId", id);
    await click(B, "#loadReport");
    await has(B, "Версия данных:");
    const waiting = B.waitForEvent("download");
    await click(B, "#export");
    const file = await waiting;
    assert.equal(file.suggestedFilename(), "report.csv");
    return fs.readFileSync(await file.path(), "utf8").replace(/^\uFEFF/, "");
  }
  if (studio) {
    await nav(B, 1);
    await click(B, "#create");
    await mutate(B, "#book", 200, true);
    await reload(C);
    await fill(C, "asof", "2027-04-05");
  }
  const first = await shot(key);
  assert.equal(first.rows.length, 1);
  await click(C, "#summaryResults summary");
  await snap(C, "C4-snapshot");
  if (studio) {
    await mutate(B, "#cancel", 200, true);
  } else {
    await nav(B, 1);
    await click(B, "#create");
    await mutate(B, "#issue", 200, true);
  }
  await reload(C);
  const second = await shot(key);
  const empty = await shot("NONE");
  assert.equal(empty.rows.length, 0);
  await nav(B, 4);
  let r1 = await download(first.id);
  await snap(B, "B4-snapshot");
  const r2 = await download(second.id),
    r3 = await download(empty.id);
  assert.equal(r3.trim().split(/\r?\n/).length, 1);
  assert.notEqual(r1, r2);
  assert.equal(await download(first.id), r1);
  for (const [csv, m] of [
    [r1, first],
    [r2, second],
  ]) {
    const row = csv.trim().split(/\r?\n/)[1].split(";");
    assert.deepEqual(row.slice(0, -3), m.rows[0].map(String));
    assert.equal(row.at(-2), String(m.serial));
  }
  save("report.csv", r1);
  save("report-new.csv", r2);
  save("report-empty.csv", r3);
  extras.snapshots = [first, second, empty];
  test(
    "E03",
    [first.rows[0], second.rows[0], r3.trim().split("\n").length],
    studio
      ? [["X", 1, 60, 0], ["X", 0, 0, 1], 1]
      : [["B1", 0, 0, 0, 2, 0], ["B1", 1, 0, 0, 1, 0], 1],
    "П-12: старый снимок, новый расчёт и пустой CSV",
  );
}
async function offline() {
  await nav(A, 2);
  if (phase === "save") {
    await click(A, "#saveDraft");
    if (studio) await fill(A, "start", "14:00");
    else await select(A, "book", "B2");
    await click(A, "#deliver");
    await has(A, "Ответ не получен");
    assert.equal(await A.locator("#draftBox article").count(), 2);
    await snap(A, "A2-offline");
    return;
  }
  const ids = await A.evaluate(() => drafts().map((d) => d.id));
  assert.equal(new Set(ids).size, 2);
  for (let i = 0; i < 2; i++) {
    if (i) await nav(A, 2);
    const r = await mutate(A, "[data-action=deliverDraft]");
    assert.equal(r.commandId, ids[i]);
  }
  await reload(B);
  await nav(B, 2);
  const s = await state();
  test(
    "E02",
    [s.cases.length, s.events.length, await A.evaluate(() => drafts().length)],
    [2, 2, 0],
    "П-08: два черновика после перезапуска, подтверждение каждого",
  );
  await snap(B, "B2-restored");
}
async function clash() {
  await nav(A, 2);
  await mutate(A, "#deliver");
  await reload(B);
  const other = await open(2);
  for (const p of [B, other]) {
    await nav(p, 2);
    await click(p, "[data-action=open]");
  }
  await fill(other, "note", "Оставьте исходный запрос");
  await fill(B, "note", "Уточните дату");
  await mutate(B, "#revise");
  const e = await mutate(other, "#reject", 409);
  assert.equal(e.current.state, "revise");
  await snap(other, "B2-conflict");
  await reload(other);
  test(
    "R02",
    [
      await value(other, "note"),
      (await state()).cases[0].state,
      e.current.version,
    ],
    ["Оставьте исходный запрос", "revise", 2],
    "П-10: одновременно открытые формы, версия и сохранение ввода",
  );
  await other.close();
}
async function migrate() {
  for (const p of [A, B, C]) {
    const c = await p.evaluate(() => data.cases.find((x) => x.id === 1));
    assert.equal(c.rule, 1);
    assert.equal(c.state, studio ? "ready" : "closed");
  }
  await nav(A, 3);
  await nav(B, 4);
  await snap(B, "B4-old");
  test(
    "R03",
    await B.evaluate(() => [data.schema, data.cases[0].version]),
    [2, studio ? 6 : 7],
    "Запись V1 доступна во всех клиентах V2",
  );
}
async function subject() {
  if (studio) {
    const book = async (room, owner) =>
      await api("B", "book", {
        owner,
        room,
        items: [{ day: "2027-04-05", start: "10:00", end: "11:00" }],
        needs: ["K1"],
      });
    await book("X", "M7");
    await book("Y", "M8");
    await profile(A, "M8");
    await reload(C);
    await click(C, '[data-action=open][data-key="1"]');
    await mutate(C, "#pack");
    await mutate(C, "[data-action=check]");
    await mutate(C, "#ready");
    await reload(B);
    await click(B, '[data-action=open][data-key="1"]');
    await mutate(B, "#publish");
    await reload(C);
    await nav(C, 1);
    await click(C, "[data-action=clash]");
    await C.locator("#pick-yes").waitFor();
    await C.screenshot({ path: path.join(screens, "overlap.png") });
    await click(C, "#pick-yes");
    await mutate(C, "#pack", 409);
    await snap(C, "double");
    await nav(C, 4);
    await fill(C, "day", "2027-04-06");
    await fill(C, "note", "K1 занят в X. Предлагаю вторник.");
    await mutate(C, "#propose");
    await reload(B);
    await click(B, '[data-action=open][data-key="2"]');
    await click(B, "#process");
    await mutate(B, "[data-action=offer]");
    await reload(A);
    await nav(A, 4);
    await snap(A, "offer");
    await mutate(A, "[data-action=agree]");
    await reload(C);
    await nav(C, 2);
    await mutate(C, "#pack");
    await mutate(C, "[data-action=check]");
    await mutate(C, "#ready");
    await reload(B);
    await nav(B, 2);
    await mutate(B, "#publish");
    await reload(A);
    await snap(A, "moved");
    await profile(A, "M7");
    await nav(A, 4);
    await has(A, "05.04.2027");
    await snap(A, "original");
    const s = await state();
    test(
      "R05",
      s.sessions.map((x) => [x.day, x.state]),
      [
        ["2027-04-05", "ready"],
        ["2027-04-06", "ready"],
      ],
      "Один прибор, отказ, согласованный перенос, два подтверждения",
    );
  } else {
    await nav(B, 3);
    await select(B, "copy", "K10");
    await mutate(B, "#issue", 200, true);
    for (const [reader, k] of [
      ["U2", "2"],
      ["U3", "3"],
    ]) {
      if (reader !== "U2") await profile(A, reader);
      await nav(A, 2);
      await select(A, "book", "B2");
      await mutate(A, "#deliver");
      await reload(B);
      await nav(B, 2);
      await click(B, `[data-action=open][data-key="${k}"]`);
      await click(B, "#process");
      await mutate(B, "#approve", 200, true);
      await reload(A);
      await has(A, "Ваше место в очереди:");
      await snap(A, "queue-" + reader);
    }
    await nav(B, 2);
    await click(B, '[data-action=open][data-key="1"]');
    await click(B, "#process");
    await B.check("#damage");
    await mutate(B, "#return", 200, true);
    await reload(C);
    await mutate(C, "#accept");
    for (const [s, t] of [
      ["Надрыв обложки", 45],
      ["Выпадает лист", 20],
    ]) {
      await fill(C, "description", s);
      await fill(C, "duration", t);
      await mutate(C, "#defect");
    }
    await click(C, '[data-action=inspect][data-key="1"]');
    await select(C, "urgency", 3);
    await mutate(C, "#priority");
    await fill(C, "note", "Требует проклейки");
    await mutate(C, "#again");
    await fill(C, "note", "Укреплено");
    await mutate(C, "#pass");
    await nav(C, 4);
    await mutate(C, "#finish", 409);
    await snap(C, "one-open");
    await profile(A, "U2");
    await nav(A, 3);
    await mutate(A, "#withdraw", 200, true);
    await click(C, '[data-action=inspect][data-key="2"]');
    await fill(C, "note", "Лист закреплён");
    await mutate(C, "#pass");
    await nav(C, 4);
    await mutate(C, "#finish");
    await reload(B);
    await nav(B, 2);
    await mutate(B, "#publish");
    await reload(A);
    await nav(A, 4);
    await has(A, "Активных резервов нет");
    await profile(A, "U3");
    await nav(A, 4);
    await has(A, "K10");
    await snap(A, "reserved");
    const s = await state();
    test(
      "R05",
      [s.holds[0].owner, s.holds[0].copy, s.loans.length, s.checks.length],
      ["U3", "K10", 1, 3],
      "Отказ U2 во время ремонта, уведомление получает U3",
    );
  }
}
async function bulk() {
  const snapshots = [],
    times = {};
  const model = await state();
  assert(model.events.length >= 100);
  for (const [p, label] of [
    [B, "B"],
    [C, "C"],
  ]) {
    await click(p, "#journal summary");
    const vals = [];
    for (let i = 0; i < 5; i++) {
      const ms = await p.evaluate(async () => {
        const t = performance.now();
        await refresh(true);
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        return Math.round((performance.now() - t) * 10) / 10;
      });
      vals.push(ms);
    }
    times[label] = vals;
    const ids = async () =>
      await p
        .locator("#events tbody tr td:first-child")
        .evaluateAll((tds) => tds.map((v) => Number(v.innerText)));
    const one = await ids();
    assert.equal(one.length, 20);
    await click(p, "#eventsnext");
    const two = await ids();
    assert.equal(two.length, 20);
    assert.equal(new Set([...one, ...two]).size, 40);
    assert.deepEqual(
      [...one, ...two],
      model.events.slice(0, 40).map((x) => x.id),
    );
    await select(p, "eventss", 1);
    await fill(p, "eventsq", "send");
    const search = await ids();
    assert.equal(search.length, 20);
    snapshots.push({ one, two, search });
    await click(p, "#eventsreset");
    await click(p, "#eventsnext");
    await p.locator("#events").scrollIntoViewIfNeeded();
    await p.screenshot({
      path: path.join(screens, "events-" + label + ".png"),
    });
    await click(p, "#eventsreset");
    await click(p, "#events [data-action=jump]");
    await click(p, "#pick-no");
  }
  assert.deepEqual(snapshots[0], snapshots[1]);
  extras.paging = snapshots;
  extras.timings = times;
  if (studio) {
    await api("S", "cancel", { session: 60, caseId: 60, version: 2 });
  } else {
    await api("S", "issue", { owner: "U1", copy: "K10", days: 7 });
  }
  await reload(B);
  await reload(C);
  const top = await Promise.all(
    [B, C].map((p) =>
      p.locator("#events tbody tr td:first-child").first().innerText(),
    ),
  );
  test(
    "R04",
    [
      top[0] === top[1],
      +top[0] === model.events.length + (studio ? 1 : 2),
      snapshots[0].one[0],
    ],
    [true, true, studio ? 120 : 180],
    "Две страницы по 20 строк, одинаковое время, изменение и повторное чтение",
  );
  console.log("TIMING", times);
}
async function edges() {
  await nav(A, 2);
  const testField = studio ? "duration" : "point";
  const val = studio ? "88" : "Книжный дом";
  await fill(A, testField, val);
  await A.locator('nav [data-page="1"]').focus();
  await A.keyboard.press("Enter");
  await A.locator("#pick-save").waitFor();
  await A.keyboard.press("Escape");
  await A.locator("#modal").waitFor({ state: "hidden" });
  test(
    "R06",
    [
      await A.evaluate(() => document.activeElement.dataset.page),
      await value(A, testField),
    ],
    ["1", val],
    "Escape сохраняет форму и возвращает фокус",
  );
  await click(A, 'nav [data-page="1"]');
  await click(A, "#pick-save");
  await nav(A, 2);
  assert.equal(await value(A, testField), val);
  await click(A, "#clear");
  await click(A, "#pick-discard");
  await ready(A);
  await A.locator("#deliver").focus();
  await A.keyboard.press("Enter");
  await has(A, "Дело № 1");
  await ready(A);
  await reload(B);
  await nav(B, 2);
  await click(B, "[data-action=open]");
  await click(B, "#process");
  await click(B, "#approve");
  await B.locator("#pick-yes").waitFor();
  await B.keyboard.press("Escape");
  await ready(B);
  assert.equal((await state()).cases[0].state, "sent");
  await nav(B, 2);
  await fill(B, "note", "Операция отменена по просьбе клиента");
  await mutate(B, "#reject");
  await reload(A);
  await has(A, "Операция отменена");
  await profile(B, "B");
  await nav(B, 4);
  await has(B, "нужен старший профиль");
  assert.equal(await B.locator("#import").count(), 0);
  await profile(B, "S");
  await nav(B, 2);
  await fill(B, "requestsq", "QQQQQQQ");
  await has(B, "Ничего не найдено");
  await click(B, "#requestsreset");
  await select(B, "requestss", 1);
  await click(B, "[data-action=open]");
  await click(B, "#previous");
  assert.equal(await value(B, "requestss"), "1");
  test(
    "R07",
    await B.locator("#requests tbody tr").count(),
    1,
    "Роль B, отказ, отрицательный поиск, возврат к списку",
  );
  const fresh = await open(1);
  await nav(fresh, 2);
  if (!studio) await select(fresh, "book", "B3");
  let saved = false;
  await fresh.route("**/command", async (route) => {
    if (!saved) {
      saved = true;
      const res = await route.fetch();
      assert.equal(res.status(), 200);
      return route.abort("failed");
    }
    return route.continue();
  });
  await click(fresh, "#deliver");
  await has(fresh, "Ответ не получен");
  const pending = await fresh.evaluate(() => drafts()[0]);
  await snap(fresh, "lost-response");
  const count = (await state()).events.length;
  await reload(fresh);
  const response = await mutate(fresh, "[data-action=deliverDraft]");
  const other = await fetch(port(0) + "/command", {
    method: "POST",
    headers: {
      "X-User": pending.body.owner,
      "X-Profile": "A",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...pending.body,
      commandId: pending.id,
      action: "send",
      extra: "другие данные",
    }),
  });
  test(
    "R08",
    [
      response.commandId === pending.id,
      (await state()).events.length === count,
      other.status,
    ],
    [true, true, 409],
    "П-09: сервер сохранил запись, клиент не получил ответ и повторил её",
  );
  await fresh.close();
  const twin = await open(1);
  await nav(twin, 2);
  if (!studio) await select(twin, "book", "B1");
  const prior = await state();
  const reply = twin.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/command"),
  );
  await twin.locator("#deliver").dblclick({ delay: 3 });
  log.push(`${base + 1}/ #deliver (два нажатия)`);
  assert.equal((await reply).status(), 200);
  await ready(twin);
  await reload(B);
  const after = await state();
  const head = after.cases[0];
  test(
    "R23",
    [
      after.cases.length - prior.cases.length,
      after.events.length - prior.events.length,
      head.version,
      await B.evaluate(
        (id) => data.cases.filter((c) => c.id === id).length,
        head.id,
      ),
    ],
    [1, 1, 1, 1],
    "Двойное нажатие в A: одна заявка, одна редакция и одно событие в B",
  );
  await twin.close();
}
async function extra() {
  if (studio) {
    await nav(B, 3);
    await click(B, 'summary:has-text("Добавить прибор")');
    await fill(B, "gearId", "K2");
    await fill(B, "gearTitle", "Студийный");
    await mutate(B, "#device");
    for (const [room, start, end] of [
      ["X", "10:00", "11:00"],
      ["X", "13:00", "14:00"],
      ["Y", "13:05", "13:20"],
    ]) {
      if (await B.locator("#add").count()) await click(B, "#add");
      await select(B, "room", room);
      await fill(B, "start", start);
      await fill(
        B,
        "duration",
        Number(end.slice(0, 2)) * 60 +
          Number(end.slice(-2)) -
          Number(start.slice(0, 2)) * 60 -
          Number(start.slice(-2)),
      );
      await mutate(B, "#book", 200, true);
    }
    await B.uncheck("#sid3");
    await B.check("#sid1");
    await B.check("#sid2");
    await select(B, "toRoom", "Y");
    let p = noPromise(B);
    await click(B, "#move");
    assert.equal((await p).status(), 409);
    await ready(B);
    await snap(B, "transfer-clash");
    await mutate(B, "#cancel", 200, true);
    await B.check("#sid1");
    await B.check("#sid2");
    await select(B, "toRoom", "Y");
    const m = await mutate(B, "#move", 200, true);
    assert.equal(m.ids.length, 2);
    await nav(B, 1);
    await snap(B, "transfer-done");
    await click(B, "#create");
    await select(B, "room", "Z");
    await fill(B, "start", "09:45");
    await fill(B, "duration", 30);
    await mutate(B, "#book", 200, true);
    await select(B, "loc", "Z");
    await click(B, "#slots");
    await has(B, "10:30");
    const starts = await B.locator("#starts button").allInnerTexts();
    await snap(B, "slots");
    await click(B, "#starts button");
    await mutate(B, "#book", 200, true);
    await reload(C);
    await nav(C, 2);
    await mutate(C, "#pack");
    await select(C, "device", "K2");
    await mutate(C, "#swap");
    await snap(C, "swap");
    assert.equal((await state()).assignments[0].device, "K2");
    test(
      "R09",
      starts,
      ["09:00", "10:30"],
      "Перенос через B, поиск времени и замена в C",
    );
  } else {
    await nav(B, 3);
    await select(B, "copy", "K10");
    await mutate(B, "#issue", 200, true);
    await fill(B, "more", 3);
    await fill(B, "note", "Продлить на три дня");
    await mutate(B, "#extend", 200, true);
    await nav(A, 2);
    await select(A, "book", "B2");
    await mutate(A, "#deliver");
    await reload(B);
    await nav(B, 2);
    await click(B, '[data-action=open][data-key="2"]');
    await click(B, "#process");
    await mutate(B, "#approve", 200, true);
    await nav(B, 2);
    await click(B, '[data-action=open][data-key="1"]');
    await click(B, "#process");
    await fill(B, "note", "Акт утраты");
    await mutate(B, "#lose", 200, true);
    await fill(B, "copy", "K10");
    let p = noPromise(B);
    await click(B, "#replace");
    assert.equal((await p).status(), 409);
    await ready(B);
    await fill(B, "copy", "K20");
    await mutate(B, "#replace", 200, true);
    await nav(B, 4);
    await snap(B, "replacement");
    await reload(A);
    await nav(A, 4);
    await has(A, "K20");
    await snap(A, "replacement-hold");
    await nav(B, 2);
    await click(B, '[data-action=open][data-key="2"]');
    await click(B, "#process");
    await mutate(B, "#issue", 200, true);
    await B.check("#damage");
    await mutate(B, "#return", 200, true);
    await reload(C);
    await mutate(C, "#accept");
    await nav(C, 4);
    await fill(C, "note", "Блок страниц утрачен");
    await mutate(C, "#scrap", 200, true);
    await reload(B);
    await nav(B, 2);
    await mutate(B, "#publish");
    const x = await state();
    test(
      "R09",
      [
        x.renewals.length,
        x.replacements.length,
        x.copies.find((c) => c.code === "K20").state,
      ],
      [1, 1, "retired"],
      "Продление, замена K10, выдача и списание K20",
    );
  }
}
async function k4() {
  if (studio) {
    for (const [start, end] of [
      ["09:00", "09:59"],
      ["11:00", "12:00"],
      ["13:00", "14:01"],
    ])
      await api("B", "book", {
        owner: "M7",
        room: "X",
        items: [{ day: "2027-04-05", start, end }],
        needs: ["K1"],
      });
  } else {
    for (const [copy, days] of [
      ["K01", 1],
      ["K02", 2],
      ["K10", 5],
    ])
      await api("B", "issue", { owner: "U1", copy, start: "2026-04-01", days });
  }
  await reload(B);
  if (!studio) {
    await fill(B, "date", "2026-04-03");
    await B.locator("#date").blur();
  }
  const prefix = studio ? "#schedule" : "#loans",
    getKeys = async () =>
      await B.locator(prefix + " tbody tr td:first-child").evaluateAll((tds) =>
        tds
          .map((v) => Number(v.innerText.replace(/\D/g, "")))
          .sort((a, b) => a - b),
      );
  const before = await getKeys();
  assert.deepEqual(before, [1, 2, 3]);
  const enabled = await B.locator("#narrow").count();
  if (enabled) await B.check("#narrow");
  const after = await getKeys();
  const wanted = studio ? [2, 3] : [2];
  await snap(B, "K4-" + phase);
  if (phase === "before") {
    assert.notDeepEqual(after, wanted);
    extras.before = { expected: wanted, actual: after };
    console.log("К4: исходная версия не фильтрует", after);
    return;
  }
  test(
    "R10",
    after,
    wanted,
    studio
      ? "К4: длительность от 60 минут, включая границу"
      : "К4: срок строго в выбранный день",
  );
  await B.uncheck("#narrow");
  test(
    "R11",
    await getKeys(),
    before,
    "К4: снятие условия восстанавливает все три записи",
  );
}
async function inspect() {
  await nav(B, 3);
  await click(B, "#calculator summary");
  await click(B, "#calculate");
  await has(B, studio ? "Зазор: 10 мин." : "04.01.2027");
  await B.locator("#calculator").scrollIntoViewIfNeeded();
  await B.screenshot({ path: path.join(screens, "rules.png") });
  if (!studio) {
    const receipt = await B.pdf({ format: "A4", printBackground: true });
    save("receipt.pdf", receipt);
    await fill(B, "loanDays", 0);
  } else await fill(B, "fromB", "11:09");
  await click(B, "#calculate");
  await has(B, studio ? "Зазор: 9" : "срок меньше дня");
  test(
    "R21",
    (await state()).events.length,
    0,
    "Проверка расчёта без записи из формы B3",
  );
  if (studio) {
    await click(B, 'summary:has-text("Справочник залов")');
    await fill(B, "hall", "R4");
    await fill(B, "hallName", "Камерная");
    await mutate(B, "#roomAdd");
    await click(B, 'summary:has-text("Справочник залов")');
    await select(B, "archive", "R4");
    await mutate(B, "#retire", 200, true);
    await reload(A);
    await click(A, '[data-action=choose][data-key="X"]');
    await fill(A, "count", 2);
    await click(A, "#dates");
    await click(A, '[data-action=firstDay][data-key="2027-04-06"]');
    await click(A, "#saveDraft");
    await click(A, "[data-action=draftEdit]");
    assert.equal(await value(A, "day"), "2027-04-06");
    await mutate(A, "#deliver");
    await reload(B);
    await nav(B, 2);
    await click(B, "[data-action=open]");
    await click(B, "#process");
    await mutate(B, "#approve", 200, true);
    await fill(B, "day", "2027-04-07");
    await mutate(B, "#adjust", 200, true);
    await reload(A);
    await click(A, "[data-action=day]");
    await click(A, "#changes");
    await has(A, "07.04.2027");
    test(
      "R22",
      (await state()).rooms.find((x) => x.code === "R4").active,
      0,
      "Архив зала, недельная сетка и правка одной даты",
    );
  } else {
    await click(B, 'summary:has-text("Новое поступление")');
    await fill(B, "copyId", "K50");
    await fill(B, "bookId", "B5");
    await fill(B, "titleBook", "Море");
    await fill(B, "author", "Север");
    await mutate(B, "#catalog", 200, true);
    await reload(A);
    await fill(A, "search", "Север");
    assert.equal(await A.locator(".bookrow").count(), 2);
    await click(A, "#reset");
    await nav(B, 1);
    await click(B, 'summary:has-text("Найти свободный")');
    await select(B, "shelfBook", "B5");
    await click(B, "[data-action=issueNew]");
    assert.equal(await value(B, "copy"), "K50");
    await mutate(B, "#issue", 200, true);
    await select(B, "reader", "U1");
    await fill(B, "limit", 1);
    await mutate(B, "#set");
    await click(B, "#add");
    await select(B, "copy", "K02");
    let pending = noPromise(B);
    await click(B, "#issue");
    assert.equal((await pending).status(), 409);
    await ready(B);
    await has(B, "Лимит читателя");
    await snap(B, "limit");
    test(
      "R22",
      [(await state()).loans[0].copy, await value(B, "copy")],
      ["K50", "K02"],
      "Поиск по автору, карточка экземпляра, отказ по лимиту без потери ввода",
    );
  }
}

const flows = {
  v1,
  v1direct: primary,
  walk,
  files,
  offline,
  clash,
  migrate,
  subject,
  bulk,
  edges,
  extra,
  k4,
  inspect,
};
async function main() {
  context = await chromium.launchPersistentContext(path.join(dir, "browser"), {
    headless: process.env.SHOW_BROWSER !== "1",
    viewport: { width: 1366, height: 768 },
    locale: "ru-RU",
    timezoneId: "Asia/Barnaul",
  });
  try {
    extras.chromium = context.browser()?.version();
    A = await open(1);
    B = await open(2);
    C = await open(3);
    await flows[mode]();
    assert.deepEqual(issues, []);
    save(
      `ui-${mode}-${phase}.json`,
      JSON.stringify({ checks, log, issues, extras }, null, 2),
    );
  } catch (e) {
    console.error("Шаги", log.slice(-6));
    for (const p of [A, B, C].filter(Boolean)) {
      console.error(
        p.url(),
        (await p.locator("body").innerText()).slice(0, 370),
      );
      await p
        .screenshot({
          path: path.join(
            dir,
            "fail-" + p.url().split(":").pop().split("/")[0] + ".png",
          ),
        })
        .catch(() => {});
    }
    throw e;
  } finally {
    await context.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
