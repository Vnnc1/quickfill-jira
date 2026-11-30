import test from "node:test";
import assert from "node:assert/strict";

let sequence = 0;
const json = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
const tick = () => new Promise((resolve) => setTimeout(resolve, 2));

/** Executa o roteador real do service worker; nenhuma chamada sai para a rede. */
async function worker(t, fetchHandler) {
  const config = { baseUrl: "https://test.atlassian.net", email: "test@example.com", apiToken: "fake" };
  let listener;
  const calls = [];
  const local = {};
  const previousChrome = globalThis.chrome, previousFetch = globalThis.fetch;
  globalThis.chrome = {
    storage: { sync: { get: async (defaults) => ({ ...structuredClone(defaults), ...config }) },
      local: { get: async (defaults) => ({ ...structuredClone(defaults), ...local }), set: async (values) => Object.assign(local, values) } },
    runtime: {
      getManifest: () => ({ version: "0.0.0" }),
      onMessage: { addListener: (fn) => { listener = fn; } },
      sendMessage: async () => {},
    },
    commands: { onCommand: { addListener() {} } },
  };
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: new URL(url), method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    return fetchHandler(call, config);
  };
  t.after(() => { globalThis.chrome = previousChrome; globalThis.fetch = previousFetch; });
  await import(`../src/background.js?test=${sequence++}`);
  return { config, calls, send: (type, payload = {}) => new Promise((resolve) => {
    listener({ type, payload }, { id: "test-extension" }, resolve);
  }) };
}

const me = (accountId = "me") => ({ accountId, displayName: accountId });
const truncatedIssue = { key: "TEST-1", fields: { summary: "Teste", worklog: { total: 2, worklogs: [] } } };
const progressParams = { from: "2026-10-22", to: "2026-10-22" };

test("aviso de atualização entrega o histórico do perfil e preserva os dados no cache", async (t) => {
  const changelog = [{ version: "5.0.0", date: "2026-10-22", changes: ["Ajudante opcional"] },
    { version: "4.9.0", date: "2026-10-21", changes: ["Correção intermediária"] }];
  const env = await worker(t, ({ url }) => {
    assert.equal(url.pathname, "/update.json");
    return json({ version: "9.0.0", notes: "Nota de outro perfil", packages: {
      qa: { version: "5.0.0", notes: "Nota do QA", changelog }, dev: { version: "9.0.0", notes: "Nota do DEV" },
    } });
  });
  env.config.updateUrl = "https://updates.example.com/update.json";
  const first = await env.send("CHECK_UPDATE");
  assert.equal(first.ok, true, first.error);
  assert.equal(first.data.latest, "5.0.0");
  assert.equal(first.data.notes, "Nota do QA");
  assert.equal(first.data.newer, true);
  assert.deepEqual(first.data.changelog, changelog);
  assert.deepEqual((await env.send("CHECK_UPDATE")).data.changelog, changelog);
  assert.equal(env.calls.length, 1);
  await env.send("CHECK_UPDATE", { force: true });
  assert.equal(env.calls.length, 2);
});

test("editor da linha do tempo busca demandas da conta com filtro e paginação", async (t) => {
  const env = await worker(t, ({ body }) => {
    assert.match(body.jql, /^assignee = currentUser\(\)/);
    return json({ issues: [{ key: "DEV-1", fields: { summary: "Ajuste" } }], nextPageToken: "outra" });
  });
  const first = await env.send("TIMELINE_ISSUES", { query: "Ajuste" });
  assert.equal(first.data.issues[0].summary, "Ajuste");
  assert.match(env.calls[0].body.jql, /summary ~ "Ajuste\*"/);
  await env.send("TIMELINE_ISSUES", { query: "dev-1", token: first.data.token });
  assert.equal(env.calls[1].body.nextPageToken, "outra");
  assert.match(env.calls[1].body.jql, /key = "DEV-1"/);
});

test("editor confirma horários exatos, preserva as pausas e retoma após resposta perdida sem duplicar", async (t) => {
  const logs = new Map(), date = "2026-11-30";
  let loseResponse = true;
  const env = await worker(t, ({ url, method, body }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) {
      if (body.jql.includes("worklogDate")) return json({ issues: [] }); // índice atrasado
      return json({ issues: ["DEV-1", "DEV-2"].map(key => ({ key, fields: { summary: "Demanda" } })) });
    }
    const key = url.pathname.match(/issue\/(DEV-\d+)\/worklog$/)?.[1];
    assert.ok(key);
    const worklogs = logs.get(key) || [];
    if (method === "GET") return json({ worklogs, total: worklogs.length });
    assert.equal(method, "POST");
    worklogs.push({ ...body, author: me(), id: String(worklogs.length + 1) });
    logs.set(key, worklogs);
    if (loseResponse && key === "DEV-2") { loseResponse = false; throw Error("Conexão interrompida"); }
    return json(worklogs.at(-1), 201);
  });
  const a = { key: "DEV-1", start: 665, end: 683 }, b = { key: "DEV-2", start: 710, end: 735 },
    c = { key: "DEV-1", start: 735, end: 740 };
  const submit = ranges => env.send("TIMELINE_SAVE", { date, ranges });
  const invalid = await submit([a, { ...b, start: 680 }]);
  assert.equal(invalid.ok, false);
  assert.equal(env.calls.length, 0);
  const wrongDay = await env.send("TIMELINE_SAVE", { date: "2026-02-31", ranges: [a] });
  assert.equal(wrongDay.ok, false);
  const first = await submit([a, b, c]);
  assert.deepEqual(first.data.saved, [a]);
  assert.match(first.data.error, /Conexão/);
  const second = await submit([b, c]);
  assert.deepEqual(second.data.saved, [b, c]);
  assert.equal(second.data.error, "");
  const conflict = await submit([{ ...c, start: 716, end: 719 }]); // outra demanda ainda fora do índice
  assert.match(conflict.data.error, /DEV-2/);
  const [retryA, retryB] = await Promise.all([submit([a]), submit([a])]);
  assert.deepEqual(retryA.data.saved, [a]); assert.deepEqual(retryB.data.saved, [a]);
  const posts = env.calls.filter(c => c.method === "POST" && c.url.pathname.endsWith("/worklog"));
  assert.equal(posts.length, 3);
  assert.deepEqual(posts.map(c => [c.body.started.slice(0, 16), c.body.timeSpentSeconds]), [
    [date + "T11:05", 18 * 60], [date + "T11:50", 25 * 60], [date + "T12:15", 5 * 60],
  ]);
});

test("editor bloqueia gravação em demanda reatribuída ou em horário ocupado em outra demanda", async (t) => {
  let assigned = false;
  const env = await worker(t, ({ url, body }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql") && body.jql.includes("worklogDate"))
      return json({ issues: [{ key: "DEV-3", fields: { worklog: { total: 1, worklogs: [
        { started: new Date(2026, 10, 30, 12).toISOString(), timeSpentSeconds: 30 * 60, author: me() },
      ] } } }] });
    if (url.pathname.endsWith("/search/jql")) return json({ issues: assigned ? [{ key: "DEV-1", fields: {} }] : [] });
    return json({ worklogs: [], total: 0 });
  });
  const payload = { date: "2026-11-30", ranges: [{ key: "DEV-1", start: 700, end: 701 }, { key: "DEV-1", start: 723, end: 740 }] };
  assert.equal((await env.send("TIMELINE_SAVE", payload)).ok, false);
  assigned = true;
  const conflict = await env.send("TIMELINE_SAVE", payload);
  assert.match(conflict.data.error, /DEV-3/);
  assert.equal(conflict.data.saved.length, 0);
  assert.equal(env.calls.some(c => c.method === "POST" && c.url.pathname.endsWith("/worklog")), false);
});

test("exclusão da linha do tempo confere autor e horário e remove só o ID confirmado", async (t) => {
  const date = "2026-11-30", started = new Date(2026, 10, 30, 11, 15).toISOString();
  const payload = { key: "DEV-1", id: "27", date, start: 675, end: 705 };
  const log = { id: "27", author: me("outro"), started, timeSpentSeconds: 1800 };
  const identical = { ...log, id: "28", author: me() };
  let deletes = 0, permitted = false;
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [{ key: "DEV-1",
      fields: { worklog: { total: 2, worklogs: [log, identical] } } }] }); // índice atrasado após o DELETE
    assert.ok(url.pathname.endsWith("/DEV-1/worklog/27"));
    if (method === "GET") return json(log);
    assert.equal(method, "DELETE");
    assert.equal(url.searchParams.get("adjustEstimate"), "auto");
    deletes++;
    return permitted ? json(null, 204) : json({ errorMessages: ["Sem permissão"] }, 403);
  });
  assert.equal((await env.send("TIMELINE_DELETE", { ...payload, id: "inválido" })).ok, false);
  assert.equal(env.calls.length, 0);
  assert.match((await env.send("TIMELINE_DELETE", payload)).error, /próprios/);
  log.author = me();
  assert.match((await env.send("TIMELINE_DELETE", { ...payload, end: 706 })).error, /mudou/);
  assert.equal(deletes, 0);
  const report = async () => (await env.send("DAY_REPORT", { date, days: 1 })).data;
  assert.deepEqual((await report()).entries.map(e => e.id), ["27", "28"]);
  assert.match((await env.send("TIMELINE_DELETE", payload)).error, /403/);
  assert.equal((await report()).total, 60);
  permitted = true;
  assert.deepEqual((await env.send("TIMELINE_DELETE", payload)).data, { key: "DEV-1", id: "27" });
  const after = await report();
  assert.deepEqual(after.entries.map(e => e.id), ["28"]);
  assert.equal(after.total, 30);
});

test("histórico ajusta o worklog próprio pelo ID na data selecionada, mesmo após reatribuição", async (t) => {
  const date = "2026-11-25";
  let owner = "me", start = 620, duration = 30;
  const comment = { type: "doc", version: 1, content: [] }, visibility = { type: "group", identifier: "equipe" };
  const range = { key: "DEV-4", id: "414", start: 628, end: 666, original: { start: 620, end: 650 } };
  const env = await worker(t, ({ url, method, body }) => {
    const log = { id: "414", comment, visibility, author: me(owner), started: new Date(2026, 10, 25, 0, start).toISOString(), timeSpentSeconds: duration * 60 };
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: body.jql.includes("worklogDate")
      ? [{ key: range.key, fields: { summary: "Histórica", worklog: { total: 1, worklogs: [log] } } }] : [] });
    if (method === "GET" && url.pathname.endsWith("/DEV-4/worklog")) return json({ worklogs: [log], total: 1 });
    assert.equal(url.pathname, "/rest/api/3/issue/DEV-4/worklog/414");
    assert.equal(method, "PUT");
    assert.equal(body.started.slice(0, 16), date + "T10:28");
    assert.deepEqual(body.comment, comment);
    assert.deepEqual(body.visibility, visibility);
    assert.equal(body.timeSpentSeconds, 38 * 60);
    start = 628; duration = 38;
    return json({ ...log, started: body.started, timeSpentSeconds: body.timeSpentSeconds });
  });
  const submit = (r, day = date) => env.send("TIMELINE_SAVE", { date: day, ranges: [r] });
  owner = "colega";
  assert.deepEqual((await submit(range)).data.saved, []);
  owner = "me";
  assert.deepEqual((await submit(range, "2026-11-26")).data.saved, []);
  assert.match((await submit({ ...range, original: { start: 610, end: 650 } })).data.error, /mudou/);
  assert.match((await submit({ ...range, id: "99" })).data.error, /não está/);
  const ok = await submit(range);
  assert.deepEqual(ok.data.saved, [range]);
  assert.deepEqual(ok.data.entries.map(e => [e.id, e.start, e.end]), [["414", 628, 666]]);
  assert.deepEqual((await submit(range)).data.saved, [range]);
  assert.equal(env.calls.filter(c => c.method === "PUT").length, 1);
  assert.equal(env.calls.some(c => c.method === "POST" && c.url.pathname.endsWith("/worklog")), false);
});

test("histórico libera o horário reduzido antes de criar o próximo intervalo", async (t) => {
  const date = "2026-11-25";
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [{ key: "DEV-1", fields: { summary: "Teste", worklog: { total: 0, worklogs: [] } } }] });
    if (method === "GET") return json({ total: 1, worklogs: [{ id: "17", author: me(),
      started: new Date(2026, 10, 25, 12).toISOString(), timeSpentSeconds: 3600 }] });
    return json({ id: method === "PUT" ? "17" : "18" });
  });
  const result = await env.send("TIMELINE_SAVE", { date, ranges: [
    { key: "DEV-1", start: 750, end: 780 },
    { key: "DEV-1", id: "17", original: { start: 720, end: 780 }, start: 720, end: 750 },
  ] });
  assert.equal(result.data.error, "");
  assert.deepEqual(env.calls.filter(c => c.url.pathname.includes("/worklog") && c.method !== "GET").map(c => c.method), ["PUT", "POST"]);
  assert.deepEqual(result.data.entries.map(e => [e.id, e.start, e.end]), [["17", 720, 750], ["18", 750, 780]]);
});

const adfContentText = (node) => typeof node === "string" ? node
  : [node?.text || "", ...(node?.content || []).map(adfContentText)].filter(Boolean).join("\n");

test("clonagem DESIGN mantém a referência à HU sem assinatura, inclusive no fallback de prioridade", async (t) => {
  let rejectPriority = true;
  const env = await worker(t, ({ url, method, body }) => {
    if (url.pathname.endsWith("/issuetypes")) return json({ issueTypes: [{ id: "1", name: "HU" }] });
    if (url.pathname.endsWith("/TEST-1") && method === "GET") return json({ fields: { summary: "Refinamento do QuickFill", priority: { id: "3" } } });
    if (url.pathname === "/rest/api/3/issue" && method === "POST") {
      if (rejectPriority) { rejectPriority = false; return json({ errorMessages: ["priority inválida"] }, 400); }
      return json({ key: "UX-1" }, 201);
    }
    if (url.pathname.endsWith("/issueLinkType")) return json({ issueLinkTypes: [{ name: "Cloners" }] });
    if (url.pathname.endsWith("/issueLink")) return json(null, 204);
    assert.fail(`requisição inesperada: ${method} ${url}`);
  });
  const res = await env.send("UX_ACTION", { op: "clone", hu: "TEST-1" });
  assert.equal(res.ok, true, res.error);
  const creates = env.calls.filter((c) => c.url.pathname === "/rest/api/3/issue");
  assert.equal(creates.length, 2);
  for (const c of creates) {
    assert.equal(c.body.fields.summary, "HU: Refinamento do QuickFill");
    assert.equal(c.body.fields.description.content.length, 1);
    assert.equal(adfContentText(c.body.fields.description), "Protótipo da HU \nTEST-1\n.");
    assert.equal(c.body.fields.description.content[0].content[1].marks[0].attrs.href, "https://test.atlassian.net/browse/TEST-1");
  }
  assert.ok(env.calls.some((c) => c.url.pathname.endsWith("/issueLink")));
});

test("Execuções DESIGN publica descrição, horas e resumo sem assinaturas e preserva o conteúdo", async (t) => {
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (method === "PUT") return json(null, 204);
    if (method === "POST" && /\/(worklog|comment)$/.test(url.pathname)) return json({ id: "1" }, 201);
    assert.fail(`requisição inesperada: ${method} ${url}`);
  });
  const title = "Refinamento do QuickFill";
  const res = await env.send("EXEC_SAVE", { key: "TEST-1", descChanged: true, desc: "Projeto QuickFill\nRevisar os quatro perfis",
    items: [{ id: "1", t: "horas", title, tier: "feito", field: "30m" },
      { id: "2", t: "nota", title: "Validação", tier: "agora", detail: "Ajuste do QuickFill concluído" }] });
  assert.equal(res.ok, true, res.error);
  const description = env.calls.find((c) => c.body?.fields?.description).body.fields.description;
  assert.equal(adfContentText(description), "Projeto QuickFill\nRevisar os quatro perfis");
  const log = env.calls.find((c) => c.url.pathname.endsWith("/worklog"));
  assert.equal(adfContentText(log.body.comment), title);
  assert.equal(log.body.timeSpent, "30m");
  const summary = env.calls.find((c) => c.url.pathname.endsWith("/comment")).body.body;
  const text = adfContentText(summary);
  assert.match(text, /Execuções da demanda/);
  assert.ok(text.includes(title));
  assert.match(text, /Ajuste do QuickFill concluído/);
  assert.doesNotMatch(text, /Atualizado por|pelo QuickFill|\(QuickFill DESIGN\)/);
  const prop = env.calls.find((c) => c.url.pathname.includes("/properties/"));
  assert.equal(prop.body.by, "me");
  assert.equal(prop.body.items[0].logged, true);
});

test("deploy SCRUM preserva descrição, cards e vínculos sem assinatura ou ADF vazio", async (t) => {
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/issuetypes")) return json({ issueTypes: [{ id: "1", name: "Tarefa" }] });
    if (url.pathname === "/rest/api/3/issue") return json({ key: "TEST-10" }, 201);
    if (url.pathname.endsWith("/issueLinkType")) return json({ issueLinkTypes: [{ name: "Relates" }] });
    if (method === "POST") return json(null, 204);
    assert.fail(`requisição inesperada: ${method} ${url}`);
  });
  for (const filled of [true, false]) {
    const res = await env.send("CREATE_DEPLOY_CARD", { project: "TEST", summary: "Deploy do QuickFill", assigneeId: "dev",
      description: filled ? "Publicar melhorias do QuickFill" : "", keys: filled ? ["TEST-2"] : [],
      items: [{ key: "TEST-2", summary: "Ajustes do QuickFill" }], link: true, sprintId: 17 });
    assert.equal(res.ok, true, res.error);
    const fields = env.calls.filter((c) => c.url.pathname === "/rest/api/3/issue").at(-1).body.fields;
    assert.equal(fields.summary, "Deploy do QuickFill");
    assert.equal(fields.assignee.accountId, "dev");
    if (filled) {
      assert.equal(fields.description.content.length, 3);
      const text = adfContentText(fields.description);
      assert.match(text, /Publicar melhorias do QuickFill/);
      assert.match(text, /TEST-2/);
      assert.doesNotMatch(text, /Criado pelo QuickFill/);
    } else assert.equal(fields.description, undefined);
  }
  assert.ok(env.calls.some((c) => c.url.pathname.endsWith("/issueLink")));
  assert.ok(env.calls.some((c) => c.url.pathname === "/rest/agile/1.0/sprint/17/issue"));
});

test("handoff DESIGN publica checklist, notas e link sem assinatura", async (t) => {
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (method === "PUT") return json(null, 204);
    if (url.pathname.endsWith("/comment")) return json({ id: "1" }, 201);
    assert.fail(`requisição inesperada: ${method} ${url}`);
  });
  const res = await env.send("HANDOFF_SAVE", { key: "TEST-1", publish: true, items: { layout: true },
    labels: { layout: "Layout validado" }, notes: "Revisão do QuickFill concluída", figma: "https://figma.com/design/test" });
  assert.equal(res.ok, true, res.error);
  const text = adfContentText(env.calls.find((c) => c.url.pathname.endsWith("/comment")).body.body);
  assert.match(text, /Handoff de design concluído/);
  assert.match(text, /Layout validado/);
  assert.match(text, /Revisão do QuickFill concluída/);
  assert.match(text, /https:\/\/figma.com\/design\/test/);
  assert.doesNotMatch(text, /Registrado por|pelo QuickFill DESIGN/);
  assert.equal(res.data.by, "me");
});

test("ação de evidência retirada não aceita publicação nem faz chamadas ao Jira", async (t) => {
  const env = await worker(t, ({ url }) => assert.fail(`requisição inesperada: ${url}`));
  const res = await env.send("POST_EVIDENCE", { key: "TEST-1", result: "rejected", category: "Layout", steps: "Teste antigo" });
  assert.equal(res.ok, false);
  assert.match(res.error, /desconhecida/);
  assert.equal(env.calls.length, 0);
});

test("atividade da linha do tempo cria descrição sem assinatura e preserva texto do usuário", async (t) => {
  let created = 0;
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/issuetypes")) return json({ issueTypes: [{ id: "1", name: "Tarefa", subtask: false }] });
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname === "/rest/api/3/issue" && method === "POST") return json({ key: `TEST-${++created}` }, 201);
    if (url.pathname.endsWith("/editmeta")) return json({ fields: {} });
    if (url.pathname.endsWith("/transitions")) return json({ transitions: [] });
    if (/\/issue\/TEST-\d+$/.test(url.pathname) && method === "GET") return json({ key: `TEST-${created}`, fields: { summary: "Refinamento do QuickFill" } });
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [] });
    if (url.pathname.endsWith("/worklog") && method === "POST") return json({ id: "1" }, 201);
    if (method === "PUT") return json(null, 204);
    assert.fail(`requisição inesperada: ${method} ${url}`);
  });
  const desc = "Avançando no projeto do QuickFill\nAjustes para quatro perfis";
  for (const text of [desc, ""]) {
    const res = await env.send("CREATE_MEETING_ISSUE", { project: "TEST", title: "Refinamento do QuickFill",
      desc: text, date: "2026-10-22", start: 660, end: 690 });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.data.ok, true, JSON.stringify(res.data.steps));
    const fields = env.calls.filter((c) => c.url.pathname === "/rest/api/3/issue" && c.method === "POST").at(-1).body.fields;
    if (text) assert.deepEqual(fields.description, { type: "doc", version: 1,
      content: text.split("\n").map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })) });
    else assert.equal(fields.description, undefined);
    assert.equal(fields.assignee.accountId, "me");
    const log = env.calls.filter((c) => c.url.pathname.endsWith("/worklog") && c.method === "POST").at(-1);
    assert.equal(log.body.timeSpent, "30m");
    assert.equal(log.body.comment.content[0].content[0].text, "Refinamento do QuickFill");
  }
});

test("estimativa automática preserva a existente no envio individual e em lote", async (t) => {
  const env = await worker(t, ({ url, method }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [] });
    if (url.pathname.endsWith("/worklog") && method === "POST") return json({ id: "1" }, 201);
    if (method === "PUT") return json(null, 204);
    assert.fail(`requisição inesperada: ${url}`);
  });
  for (const type of ["APPLY", "APPLY_BATCH"]) {
    const before = env.calls.length;
    const res = await env.send(type, { key: "TEST-1", timeSpent: "30m", startDate: "2026-10-22",
      originalEstimate: "30m", currentEstimate: "1h 4m", preserveExistingEstimate: true,
      targets: [{ key: "TEST-1", currentEstimate: "1h 4m" }, { key: "TEST-2", currentEstimate: null }] });
    assert.equal(res.ok, true, res.error);
    const writes = env.calls.slice(before).filter((c) => c.method === "PUT" && c.body?.fields?.timetracking);
    if (type === "APPLY") assert.equal(writes.length, 0);
    else {
      assert.equal(writes.length, 1);
      assert.ok(writes[0].url.pathname.endsWith("/TEST-2"));
      assert.equal(writes[0].body.fields.timetracking.originalEstimate, "30m");
    }
    assert.ok(env.calls.slice(before).some((c) => c.method === "POST" && c.url.pathname.endsWith("/worklog")));
  }
});

test("roteador bloqueia aplicação individual e em lote quando há apontamentos ilegíveis", async (t) => {
  const env = await worker(t, async ({ url }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [truncatedIssue] });
    if (url.pathname.endsWith("/worklog")) return json({ errorMessages: ["sem permissão"] }, 403);
    assert.fail(`requisição inesperada: ${url}`);
  });
  const payload = { key: "TEST-1", timeSpent: "1h", startDate: "2026-10-22" };
  for (const type of ["APPLY", "APPLY_BATCH"]) {
    const result = await env.send(type, { ...payload, targets: [{ key: "TEST-1" }] });
    assert.equal(result.ok, false);
    assert.match(result.error, /conferir os horários ocupados/);
  }
  assert.equal(env.calls.filter((c) => c.method !== "GET" && !c.url.pathname.endsWith("/search/jql")).length, 0);
});

test("prévia expõe falha e próxima leitura busca novamente em vez de usar totais parciais", async (t) => {
  let failing = true;
  const env = await worker(t, async ({ url }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [truncatedIssue] });
    if (url.pathname.endsWith("/worklog")) return failing
      ? json({ errorMessages: ["sem permissão"] }, 403)
      : json({ total: 1, worklogs: [{ id: "1", author: me(), started: "2026-10-22T11:00:00", timeSpentSeconds: 3600 }] });
    assert.fail(`requisição inesperada: ${url}`);
  });
  const preview = await env.send("PLAN_PREVIEW", { startDate: "2026-10-22", timeSpent: "30m" });
  assert.equal(preview.ok, true);
  assert.match(preview.data.busyError, /conferir os apontamentos/);
  const failed = await env.send("MY_PROGRESS", progressParams);
  assert.equal(failed.ok, false);
  failing = false;
  const recovered = await env.send("MY_PROGRESS", progressParams);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.data.days["2026-10-22"][0].minutes, 60);
});

test("service worker compartilha consultas simultâneas de progresso e identidade", async (t) => {
  const env = await worker(t, async ({ url }) => {
    await tick();
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [] });
    assert.fail(`requisição inesperada: ${url}`);
  });
  const results = await Promise.all(Array.from({ length: 20 }, () => env.send("MY_PROGRESS", progressParams)));
  assert.ok(results.every((r) => r.ok));
  assert.equal(env.calls.filter((c) => c.url.pathname.endsWith("/myself")).length, 1);
  assert.equal(env.calls.filter((c) => c.url.pathname.endsWith("/search/jql")).length, 1);
});

test("troca de conexão não reutiliza identidade nem progresso da conta anterior", async (t) => {
  const env = await worker(t, async ({ url }, config) => {
    if (url.pathname.endsWith("/myself")) return json(me(config.email));
    if (url.pathname.endsWith("/search/jql")) return json({ issues: [] });
    assert.fail(`requisição inesperada: ${url}`);
  });
  const first = await env.send("MY_PROGRESS", progressParams);
  env.config.email = "other@example.com";
  const second = await env.send("MY_PROGRESS", progressParams);
  assert.notEqual(first.data.me.accountId, second.data.me.accountId);
  assert.equal(env.calls.filter((c) => c.url.pathname.endsWith("/myself")).length, 2);
  assert.equal(env.calls.filter((c) => c.url.pathname.endsWith("/search/jql")).length, 2);
});

test("períodos simultâneos de Demandas e mudança de projeto mantêm o escopo correto", async (t) => {
  let searchCount = 0;
  const env = await worker(t, async ({ url, body }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/status") || url.pathname.endsWith("/priority")) return json([]);
    if (url.pathname.endsWith("/board")) return json({ values: [] });
    if (url.pathname.endsWith("/search/jql")) {
      searchCount++;
      // A busca com período menor termina depois da maior.
      if (searchCount === 1) await new Promise((resolve) => setTimeout(resolve, 15));
      return json({ issues: [{ key: "TEST-1", fields: { summary: body.jql, worklog: { total: 0, worklogs: [] } } }] });
    }
    assert.fail(`requisição inesperada: ${url}`);
  });
  const [short, long] = await Promise.all([env.send("MY_DEMANDS", { days: 15 }), env.send("MY_DEMANDS", { days: 45 })]);
  assert.equal(short.data.days, 15);
  assert.equal(long.data.days, 45);
  const again = await env.send("MY_DEMANDS", { days: 45 });
  assert.equal(again.data.days, 45);
  assert.equal(searchCount, 2);
  env.config.defaultProject = "OTHER";
  const changed = await env.send("MY_DEMANDS", { days: 45 });
  assert.equal(changed.data.spaces[0].project, "OTHER");
  assert.match(changed.data.issues[0].summary, /"OTHER"/);
});

test("horas de Execuções invalidam o progresso em cache", async (t) => {
  let searches = 0;
  const env = await worker(t, async ({ url }) => {
    if (url.pathname.endsWith("/myself")) return json(me());
    if (url.pathname.endsWith("/search/jql")) { searches++; return json({ issues: [] }); }
    if (url.pathname.endsWith("/worklog")) return json({ id: "123" }, 201);
    if (url.pathname.includes("/properties/")) return json(null, 204);
    assert.fail(`requisição inesperada: ${url}`);
  });
  assert.equal((await env.send("MY_PROGRESS", progressParams)).ok, true);
  const saved = await env.send("EXEC_SAVE", { key: "TEST-1", comment: false,
    items: [{ id: 1, t: "horas", title: "Protótipo", tier: "feito", field: "30m" }] });
  assert.equal(saved.ok, true);
  assert.equal(saved.data.value.items[0].logged, true);
  assert.equal((await env.send("MY_PROGRESS", progressParams)).ok, true);
  assert.equal(searches, 2);
});
