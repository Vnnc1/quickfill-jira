import { formatMinutes, normalize, parseHM } from "./board-rules.js";
import { addDays, fmtHM as formatHM } from "./schedule.js";
import { timelineRangeError } from "./timeline-ranges.js";

export function createTimelineEditor({ root, send, esc, onReport, onReturn }) {
  const dialog = document.createElement("dialog");
  dialog.className = "time-editor";
  dialog.setAttribute("aria-labelledby", "df-time-title");
  dialog.innerHTML = `
    <header class="te-head">
      <div><small class="te-date"></small><h2 id="df-time-title">Apontar na linha do tempo</h2></div>
      <button class="ic" data-close aria-label="Fechar editor de apontamentos" title="Fechar">×</button>
    </header>
    <nav class="te-days" aria-label="Data dos apontamentos">
      <button class="ic" data-prev aria-label="Dia anterior">‹</button>
      <input class="inp" type="date" aria-label="Dia dos apontamentos">
      <button class="ic" data-next aria-label="Dia seguinte">›</button>
      <button class="btn sm" data-today>Hoje</button>
    </nav>
    <div class="te-body">
      <section aria-label="Jornada">
        <div class="te-caption"><b>Jornada</b><span class="te-legend"><i></i>Apontado <i></i>A confirmar</span></div>
        <div class="te-scale">
          <div class="te-plot">
            <div class="te-track" role="slider" tabindex="0" aria-label="Horário na linha do tempo" aria-describedby="df-time-hint">
              <div class="te-segments te-draft-segments"></div><i class="te-preview" hidden></i><i class="te-anchor" hidden></i>
            </div>
            <div class="te-booked" role="group" aria-label="Apontamentos na linha do tempo"></div>
            <div class="te-pins" role="group" aria-label="Ajustar pinos dos intervalos"></div><i class="te-cursor" hidden><b></b></i>
          </div>
          <div class="te-axis" aria-hidden="true"></div>
        </div>
        <div class="te-guidance"><span id="df-time-hint" role="status"></span><button class="lnk" data-reset hidden>Cancelar início</button></div>
        <details class="te-saved" open><summary></summary><ul></ul></details>
      </section>
      <section aria-labelledby="df-time-issues">
        <div class="te-caption"><h3 id="df-time-issues">Minhas demandas</h3><a class="te-jira" target="_blank" rel="noopener noreferrer" hidden>Abrir no Jira ↗</a></div>
        <form class="te-times" hidden>
          <div class="te-caption"><b class="te-form-label"></b><button type="button" class="lnk" data-new hidden>Novo intervalo</button></div>
          <div class="te-time-fields"><label>Início<input class="inp" type="time" required name="start"></label>
          <label>Fim<input class="inp" type="time" required name="end"></label>
          <button type="submit" class="btn sm" data-stage>Adicionar intervalo</button></div>
        </form>
        <input class="inp te-search" type="search" placeholder="Buscar por chave ou título" aria-label="Buscar minhas demandas" maxlength="120">
        <div class="te-issues" role="group" aria-label="Escolher demanda"></div>
        <button class="lnk" data-more hidden>Carregar mais demandas</button>
      </section>
    </div>
    <p class="te-message" role="status" hidden></p>
    <section class="te-review" hidden><h3>Intervalos a confirmar</h3><ul></ul></section>
    <footer class="te-footer"><div><small>Total a apontar</small><strong>0m</strong><small class="te-projected" hidden></small></div>
      <button class="btn pri" data-save disabled>Confirmar apontamento</button></footer>`;
  root.append(dialog);
  const $ = s => dialog.querySelector(s);
  const track = $(".te-track"), cursor = $(".te-cursor"), anchor = $(".te-anchor"), band = $(".te-preview");
  const issues = $(".te-issues"), search = $(".te-search"), more = $("[data-more]");
  const pins = $(".te-pins");
  const dateInput = $('.te-days input'), form = $(".te-times");
  const from = form.elements.namedItem("start"), to = form.elements.namedItem("end");
  const sessions = new Map(), catalog = new Map();
  const wholeDay = { start: 0, end: 1440 };
  let today, bounds, loadingDay = false, listed = [], issueError = "";
  let formEntry = null, formDraft = null;
  let report, selected, drafts = [], start = null, minute = 0, showCursor = false, saving = false;
  let drag = null, deleteTarget = null, deleting = false;
  let generation = 0, searchSeq = 0, searchTimer, token, loadingIssues = false;
  const rangeText = r => `${formatHM(r.start)}–${r.end > 1440 ? formatHM(r.end % 1440) + " (+" + Math.floor(r.end / 1440) + "d)" : formatHM(r.end)}`;
  const equal = (a, b) => a.key === b.key && a.id === b.id && a.start === b.start && a.end === b.end;
  const sameLog = (a, b) => a?.id != null && a.id === b?.id && a.key === b.key;
  function formChanged() {
    const target = formDraft || formEntry;
    return target ? from.value !== formatHM(target.start) || to.value !== (target.end > 1440 ? "" : formatHM(target.end % 1440))
      : !!(from.value || to.value);
  }
  function updateConfirm() {
    $("[data-save]").disabled = saving || loadingDay || !!deleteTarget || !drafts.length || start !== null || formChanged();
    $("[data-new]").hidden = !formEntry && !formDraft && !formChanged();
    $("[data-new]").textContent = formChanged() ? "Cancelar edição" : "Novo intervalo";
  }
  form.addEventListener("input", updateConfirm);
  const percent = n => Math.max(0, Math.min(100, 100 * (n - bounds.start) / (bounds.end - bounds.start)));
  function message(value = "", error = false) {
    const el = $(".te-message");
    el.hidden = !value;
    el.textContent = value;
    el.classList.toggle("err-t", error);
  }
  function preview() {
    cursor.hidden = !selected || !showCursor || saving;
    cursor.style.left = percent(minute) + "%";
    cursor.classList.toggle("at-start", percent(minute) < 12);
    cursor.classList.toggle("at-end", percent(minute) > 88);
    cursor.firstElementChild.textContent = formatHM(minute);
    band.hidden = cursor.hidden || drag !== null || start === null || minute <= start;
    if (!band.hidden) {
      band.style.left = percent(start) + "%";
      band.style.width = (percent(minute) - percent(start)) + "%";
    }
    track.setAttribute("aria-valuenow", minute);
    track.setAttribute("aria-valuetext", formatHM(minute));
  }
  const segment = (r, index, lane = null) => {
    const left = percent(r.start), width = percent(r.end) - left;
    if (width <= 0) return "";
    const style = `left:${left}%;width:${width}%`, label = `${esc(r.key)} · ${rangeText(r)}`;
    return lane !== null ? `<button type="button" data-slot="${index}" style="${style};--lane:${lane}" title="${label}" aria-label="Selecionar apontamento de ${label}" aria-pressed="${sameLog(formEntry, r)}"></button>`
      : `<i class="draft" style="${style}" title="${label}"></i>`;
  };
  const row = (r, action = "", selector = "") => `<li>${selector ? `<button class="lnk k" ${selector} title="Selecionar ${esc(r.key)}">${esc(r.key)}</button>` : `<span class="k">${esc(r.key)}</span>`}<span>${rangeText(r)}${r.original ? `<small class="te-original">Anterior · ${rangeText(r.original)}</small>` : ""}</span><b>${formatMinutes(r.end - r.start)}</b>${action}</li>`;
  function extraPins() {
    if (start !== null) return { key: selected.key, start };
    return !formDraft && formEntry?.end <= 1440 ? formEntry : null;
  }
  function renderDrafts() {
    $(".te-draft-segments").innerHTML = drafts.map((r, i) => segment(r, i)).join("");
    $(".te-review").hidden = !drafts.length;
    $(".te-review ul").innerHTML = drafts.map((r, i) => row(r,
      `<button class="lnk" data-draft="${i}">Editar</button><button class="ic sm" data-remove="${i}" title="Remover intervalo" aria-label="Remover ${esc(r.key)} das ${rangeText(r)}">×</button>`)).join("");
    const staged = drafts.reduce((total, r) => total + r.end - r.start, 0);
    $(".te-footer strong").textContent = formatMinutes(staged);
    const projected = $(".te-projected");
    projected.hidden = !drafts.length;
    const replaced = report.entries.filter(e => drafts.some(d => sameLog(d, e))).reduce((n, e) => n + e.end - e.start, 0);
    projected.textContent = `Dia após confirmar · ${formatMinutes(report.total - replaced + staged)}`;
    anchor.hidden = start === null;
    if (start !== null) anchor.style.left = percent(start) + "%";
    const extra = extraPins();
    const ranges = extra ? [...drafts, extra] : drafts;
    let count = 0;
    ranges.forEach((r, i) => {
      for (const edge of r.end === undefined ? ["start"] : ["start", "end"]) {
        let pin = pins.children[count++];
        if (!pin) {
          pin = document.createElement("button");
          pin.type = "button";
          pin.setAttribute("role", "slider");
          pins.append(pin);
        }
        pin.dataset.index = i;
        pin.dataset.edge = edge;
        pin.disabled = saving;
        pin.style.left = percent(r[edge]) + "%";
        const label = (edge === "start" ? "Início" : "Fim") + " de " + r.key;
        pin.title = `${label} às ${formatHM(r[edge])} · Arraste para ajustar`;
        pin.setAttribute("aria-label", label);
        const [lo, hi] = pinBounds(i, edge);
        pin.setAttribute("aria-valuemin", lo);
        pin.setAttribute("aria-valuemax", hi);
        pin.setAttribute("aria-valuenow", r[edge]);
        pin.setAttribute("aria-valuetext", formatHM(r[edge]));
      }
    });
    while (pins.children.length > count) pins.lastElementChild.remove();
  }
  function render() {
    const { workday, entries } = report;
    const ranges = [...entries, ...drafts];
    bounds = { start: Math.min(workday.start, ...ranges.map(r => Math.floor(r.start / 60) * 60)),
      end: Math.min(1440, Math.max(workday.end, ...ranges.map(r => Math.ceil(r.end / 60) * 60))) };
    dateInput.value = report.date;
    $(".te-date").textContent = new Date(report.date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    if (deleteTarget && !entries.some(r => r.key === deleteTarget.key && r.id === deleteTarget.id)) deleteTarget = null;
    const laneEnds = [];
    $(".te-booked").innerHTML = entries.map((r, i) => ({ r, i })).sort((a, b) => a.r.start - b.r.start).map(({ r, i }) => {
      let lane = laneEnds.findIndex(end => end <= r.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = r.end;
      return segment(r, i, lane);
    }).join("");
    $(".te-plot").style.setProperty("--extra-lanes", Math.max(0, laneEnds.length - 1));
    renderDrafts();
    track.setAttribute("aria-disabled", String(!selected || saving));
    track.tabIndex = selected && !saving ? 0 : -1;
    track.setAttribute("aria-valuemin", bounds.start);
    track.setAttribute("aria-valuemax", bounds.end);
    preview();
    $(".te-axis").innerHTML = [bounds.start, Math.round((bounds.start + bounds.end) / 2), bounds.end]
      .map(n => `<span>${formatHM(n)}</span>`).join("");
    $("#df-time-hint").textContent = !selected ? "Escolha uma demanda ou clique em um trecho já apontado."
      : formEntry ? `${selected.key} · Ajuste os horários abaixo ou arraste um pino.`
      : start === null ? `${selected.key} · ${drafts.length ? "Arraste os pinos para ajustar ou marque outro início." : "Marque o início na linha do tempo."}`
      : `${selected.key} · Início às ${formatHM(start)}. Marque o fim.`;
    $("[data-reset]").hidden = start === null;
    const savedList = $(".te-saved");
    savedList.querySelector("summary").textContent = `Apontamentos do dia · ${formatMinutes(report.total)} em ${entries.length} ${entries.length === 1 ? "intervalo" : "intervalos"}`;
    savedList.querySelector("ul").innerHTML = [...entries].sort((a, b) => a.start - b.start).map(r => {
      const selector = `data-slot="${entries.indexOf(r)}"`;
      if (!/^\d+$/.test(r.id)) return row(r, "", selector);
      const label = `${esc(r.key)} das ${rangeText(r)}`;
      if (r.id === deleteTarget?.id && r.key === deleteTarget.key) return row(r) +
        `<li class="te-delete-confirm"><span>Excluir este apontamento do Jira?</span><button class="btn sm" data-keep>Cancelar</button><button class="btn sm" data-delete>${deleting ? "Excluindo…" : "Excluir do Jira"}</button></li>`;
      return row(r, `<button class="lnk" ${selector}>Ajustar</button><button class="lnk te-delete" data-worklog="${esc(r.id)}" data-issue-key="${esc(r.key)}" aria-label="Excluir apontamento de ${label}">Excluir</button>`, selector);
    }).join("");
    updateConfirm();
    $("[data-save]").textContent = saving && !deleting ? "Apontando…" : "Confirmar apontamento";
    renderIssues();
    form.hidden = !selected;
    $(".te-jira").hidden = !selected;
    if (selected) {
      $(".te-jira").href = new URL("/browse/" + encodeURIComponent(selected.key), location.origin).href;
      $(".te-jira").setAttribute("aria-label", `Abrir ${selected.key} no Jira`);
      $(".te-form-label").textContent = `${formEntry ? "Ajustar apontamento" : formDraft ? "Editar intervalo" : "Novo intervalo"} · ${selected.key}`;
      $("[data-stage]").textContent = formEntry || formDraft ? "Aplicar ao rascunho" : "Adicionar intervalo";
    }
    $(".te-footer small").textContent = drafts.some(r => r.id) ? "Duração dos intervalos em revisão" : "Total a apontar";
    for (const el of dialog.querySelectorAll("button:not([data-save]),input")) el.disabled = saving;
    $("[data-next]").disabled = saving || report.date >= today;
    $("[data-today]").disabled = saving || report.date === today;
    more.disabled = saving || loadingIssues;
  }
  function renderIssues() {
    const matches = new Map(), q = normalize(search.value);
    for (const item of [...report.entries, ...(selected ? [selected] : [])]) {
      const known = catalog.get(item.key) || item;
      if (!q || normalize(known.key + " " + (known.summary || "")).includes(q))
        matches.set(item.key, known);
    }
    for (const item of listed) matches.set(item.key, item);
    issues.innerHTML = [...matches.values()].map(item => `<button type="button" data-issue="${esc(item.key)}" aria-pressed="${item.key === selected?.key}" ${saving ? "disabled" : ""}>
      <span class="k">${esc(item.key)}</span><span class="te-summary">${esc(item.summary || "")}</span><small>${esc(item.status || "")}</small></button>`).join("");
    if (!matches.size) issues.textContent = loadingIssues ? "Buscando demandas…" : issueError || "Nenhuma demanda encontrada.";
  }
  async function loadIssues(append = false) {
    const seq = ++searchSeq;
    loadingIssues = true;
    more.hidden = true;
    if (!append) {
      listed = []; issueError = ""; renderIssues();
      token = null;
    }
    try {
      const page = await send("TIMELINE_ISSUES", { query: search.value, token: append ? token : null });
      if (seq !== searchSeq || !dialog.open) return;
      for (const item of page.issues) catalog.set(item.key, item);
      listed.push(...page.issues);
      token = page.token;
      more.hidden = !token;
      more.textContent = "Carregar mais demandas";
    } catch (e) {
      if (seq !== searchSeq || !dialog.open) return;
      issueError = "Não foi possível carregar as demandas.";
      message(e.message, true);
      more.textContent = "Tentar novamente";
      more.hidden = false;
    } finally {
      if (seq === searchSeq) { loadingIssues = false; more.disabled = saving; renderIssues(); }
    }
  }
  function clearForm() {
    formDraft = formEntry = null; form.reset();
  }
  function choose(key, entry = null, draft = null) {
    start = null; deleteTarget = null; clearForm(); message();
    selected = catalog.get(key) || report.entries.find(r => r.key === key) || { key };
    formDraft = draft || drafts.find(r => sameLog(r, entry)) || null;
    formEntry = entry?.id ? entry : (formDraft?.id ? report.entries.find(r => sameLog(r, formDraft)) : null);
    const values = formDraft || formEntry;
    if (values) { from.value = formatHM(values.start); to.value = values.end > 1440 ? "" : formatHM(values.end % 1440); }
    if (search.value && (entry || draft)) { clearTimeout(searchTimer); search.value = ""; loadIssues(); }
    render();
    issues.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    if (values) from.focus({ preventScroll: true });
    else track.focus({ preventScroll: true });
  }
  function occupied(range) {
    return [...report.entries.filter(e => !sameLog(e, range) && !drafts.some(d => sameLog(d, e))), ...drafts.filter(d => d !== range)];
  }
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (!selected || saving || loadingDay) return;
    const a = parseHM(from.value), b = parseHM(to.value);
    if (a === null || b === null) { message("Informe o início e o fim.", true); return; }
    const r = { key: selected.key, start: a, end: b === 0 && a > 0 ? 1440 : b };
    if (formDraft?.id || formEntry?.id) {
      r.id = formDraft?.id || formEntry.id;
      r.original = formDraft?.original || { start: formEntry.start, end: formEntry.end };
    }
    const error = timelineRangeError(r, wholeDay, occupied(formDraft || r));
    if (error) { message(error, true); return; }
    drafts = drafts.filter(d => d !== formDraft);
    if (!r.original || r.start !== r.original.start || r.end !== r.original.end) drafts.push(r);
    drafts.sort((a, b) => a.start - b.start);
    start = null; clearForm(); message(); render();
  });
  function mark() {
    if (!selected || saving) return;
    const range = { key: selected.key, start: start ?? minute, end: start === null ? minute + 1 : minute };
    const error = timelineRangeError(range, bounds, occupied(null));
    if (error) { message(error, true); return; }
    message();
    clearForm();
    if (start === null) { start = minute; from.value = formatHM(start); }
    else { drafts.push(range); drafts.sort((a, b) => a.start - b.start); start = null; }
    render();
  }
  function timeAt(x) {
    const box = track.getBoundingClientRect(), { start, end } = bounds;
    return Math.round(start + (end - start) * Math.max(0, Math.min(1, (x - box.left) / box.width)));
  }
  function pointerMinute(e) {
    minute = timeAt(e.clientX);
    showCursor = true;
    preview();
  }
  function pinBounds(index, edge) {
    const r = drafts[index] || extraPins();
    const first = edge === "start", pending = r.end === undefined;
    let lo = first ? bounds.start : r.start + 1;
    let hi = pending ? bounds.end - 1 : first ? r.end - 1 : bounds.end;
    for (const other of occupied(r)) {
      if (first && other.end <= r[edge]) lo = Math.max(lo, other.end);
      if ((!first || pending) && other.start >= r[edge]) hi = Math.min(hi, other.start - (pending ? 1 : 0));
    }
    // Um início avulso também reserva esse minuto enquanto outro intervalo é ajustado.
    if (!pending && start !== null) {
      if (first && start < r.start) lo = Math.max(lo, start + 1);
      if (!first && start >= r.end) hi = Math.min(hi, start);
    }
    return [lo, hi];
  }
  function movePin(pin, value) {
    const index = Number(pin.dataset.index), edge = pin.dataset.edge;
    const [lo, hi] = pinBounds(index, edge);
    minute = Math.max(lo, Math.min(hi, value));
    const r = drafts[index] || extraPins(), previous = r[edge];
    if (r.end === undefined) { start = minute; from.value = formatHM(minute); }
    else if (minute !== previous) {
      if (r === formEntry) {
        formDraft = { key: r.key, id: r.id, start: r.start, end: r.end, original: { start: r.start, end: r.end } };
        drafts.push(formDraft);
      }
      const draft = drafts[index];
      draft[edge] = minute;
      if (formDraft === draft) {
        from.value = formatHM(draft.start); to.value = formatHM(draft.end % 1440);
      }
    }
    showCursor = true;
    if (minute !== previous) { renderDrafts(); updateConfirm(); }
    preview();
    $("#df-time-hint").textContent = `${pin.getAttribute("aria-label")} · ${formatHM(minute)}`;
  }
  function finishPinEdit() {
    if (formDraft?.original && formDraft.start === formDraft.original.start && formDraft.end === formDraft.original.end) {
      drafts = drafts.filter(d => d !== formDraft);
      formDraft = null;
    }
    render();
  }
  pins.addEventListener("pointerdown", e => {
    const pin = e.target.closest("button");
    if (!pin || saving || drag || !e.isPrimary || e.button !== 0) return;
    e.preventDefault(); pin.focus({ preventScroll: true }); message();
    const original = Number(pin.getAttribute("aria-valuenow"));
    drag = { pin, id: e.pointerId, original, offset: original - timeAt(e.clientX) };
    pin.setPointerCapture(e.pointerId);
    movePin(pin, original);
  });
  pins.addEventListener("pointermove", e => {
    if (drag?.id === e.pointerId) movePin(drag.pin, timeAt(e.clientX) + drag.offset);
  });
  function endDrag(cancel) {
    if (!drag) return;
    const { pin, original, id } = drag;
    if (cancel) movePin(pin, original);
    drag = null;
    if (pin.hasPointerCapture(id)) pin.releasePointerCapture(id);
    finishPinEdit();
  }
  pins.addEventListener("pointerup", e => {
    if (drag?.id !== e.pointerId) return;
    movePin(drag.pin, timeAt(e.clientX) + drag.offset); endDrag(false);
  });
  pins.addEventListener("lostpointercapture", e => { if (drag?.id === e.pointerId) endDrag(true); });
  pins.addEventListener("pointercancel", () => endDrag(true));
  pins.addEventListener("keydown", e => {
    const pin = e.target.closest("button");
    if (!pin || saving) return;
    if (drag && e.key === "Escape") { e.preventDefault(); endDrag(true); return; }
    const step = e.shiftKey ? 10 : 1, value = Number(pin.getAttribute("aria-valuenow"));
    const next = { ArrowRight: value + step, ArrowUp: value + step, ArrowLeft: value - step,
      ArrowDown: value - step, Home: bounds.start, End: bounds.end }[e.key];
    if (next !== undefined) { e.preventDefault(); movePin(pin, next); finishPinEdit(); }
  });
  pins.addEventListener("focusout", () => { if (!drag) { showCursor = false; preview(); } });
  track.addEventListener("pointermove", e => { if (selected && !saving) pointerMinute(e); });
  track.addEventListener("pointerleave", () => { showCursor = false; preview(); });
  // pointerup mantém a coordenada fracionária usada na prévia; click arredonda o pixel.
  let pointer = null;
  track.addEventListener("pointerdown", e => {
    if (!selected || saving || !e.isPrimary || e.button !== 0) return;
    pointer = e.pointerId;
    track.setPointerCapture(pointer);
  });
  track.addEventListener("pointercancel", () => { pointer = null; });
  track.addEventListener("pointerup", e => {
    const box = track.getBoundingClientRect();
    if (selected && !saving && e.pointerId === pointer && e.button === 0 &&
        e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) {
      pointerMinute(e); mark();
    }
    pointer = null;
  });
  track.addEventListener("focus", () => { showCursor = true; preview(); });
  track.addEventListener("blur", () => { showCursor = false; preview(); });
  track.addEventListener("keydown", e => {
    if (!selected || saving) return;
    const wd = bounds;
    if (["Enter", " "].includes(e.key)) { e.preventDefault(); if (!e.repeat) mark(); return; }
    const step = e.shiftKey ? 10 : 1;
    const next = { ArrowRight: minute + step, ArrowUp: minute + step, ArrowLeft: minute - step,
      ArrowDown: minute - step, Home: wd.start, End: wd.end }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    minute = Math.min(wd.end, Math.max(wd.start, next)); showCursor = true; preview();
  });
  track.title = "Clique para marcar. Use as setas para ajustar um minuto e Enter para marcar.";
  search.addEventListener("input", () => {
    clearTimeout(searchTimer); searchSeq++; token = null; more.hidden = true;
    listed = []; loadingIssues = true; renderIssues();
    searchTimer = setTimeout(() => loadIssues(), 200);
  });
  async function save() {
    if (saving || drag || start !== null || !drafts.length || formChanged()) return;
    deleteTarget = null;
    saving = true; generation++; message(); render();
    const date = report.date;
    try {
      const result = await send("TIMELINE_SAVE", { date, ranges: drafts.slice() });
      report = { ...report, entries: result.entries, total: result.entries.reduce((sum, r) => sum + r.end - r.start, 0) };
      drafts = drafts.filter(r => !result.saved.some(s => equal(s, r)));
      report = onReport(report, result.saved);
      if (formDraft && !drafts.includes(formDraft)) clearForm();
      const minutes = result.saved.reduce((n, r) => n + r.end - r.start, 0);
      const confirmed = minutes ? `Tempo confirmado no Jira (${formatMinutes(minutes)}).` : "";
      message([confirmed, result.error].filter(Boolean).join(" "), !!result.error);
      if (result.saved.length) $(".te-saved").open = true;
    } catch (e) { message(e.message, true); }
    finally { saving = false; render(); if (!dialog.open) rememberDay(); }
  }
  async function deleteSaved() {
    if (!deleteTarget || saving) return;
    const entry = deleteTarget;
    deleting = saving = true; generation++; message(); render();
    try {
      await send("TIMELINE_DELETE", { key: entry.key, id: entry.id, date: report.date, start: entry.start, end: entry.end });
      const entries = report.entries.filter(r => !(r.id === entry.id && r.key === entry.key));
      report = onReport({ ...report, entries, total: entries.reduce((n, r) => n + r.end - r.start, 0) }, [], entry);
      deleteTarget = null;
      drafts = drafts.filter(d => !sameLog(d, entry));
      if (sameLog(formEntry, entry) || sameLog(formDraft, entry)) clearForm();
      message(`Apontamento de ${entry.key} excluído (${rangeText(entry)}).`);
    } catch (e) { message(e.message, true); }
    finally { deleting = saving = false; render(); if (!dialog.open) rememberDay(); }
  }
  function rememberDay() {
    if (!report) return;
    if (drafts.length || selected || start !== null) sessions.set(report.date,
      { drafts, selected, start, formEntry, formDraft, from: from.value, to: to.value });
    else sessions.delete(report.date);
  }
  function displayDay(rep) {
    const state = sessions.get(rep.date);
    report = rep; selected = state?.selected || null; start = state?.start ?? null; drafts = state?.drafts || [];
    formEntry = state?.formEntry || null; formDraft = state?.formDraft || null;
    from.value = state?.from || ""; to.value = state?.to || "";
    deleteTarget = null; minute = start ?? rep.workday.start; showCursor = false;
    search.value = ""; clearTimeout(searchTimer); $(".te-saved").open = true;
    message(); render(); loadIssues();
  }
  function dayBusy(busy) {
    loadingDay = busy;
    $(".te-body").inert = busy;
    $(".te-review").inert = busy;
    $(".te-footer").inert = busy;
    dialog.setAttribute("aria-busy", String(busy));
  }
  async function changeDay(date) {
    if (saving || drag) return;
    if (!date || !dateInput.validity.valid || date > today) { dateInput.value = report.date; return; }
    const seq = ++generation;
    dateInput.value = date;
    $("[data-next]").disabled = $("[data-today]").disabled = date === today;
    dayBusy(true);
    message("Carregando os apontamentos…");
    try {
      const fresh = await send("DAY_REPORT", { date, days: 1, force: true });
      if (seq !== generation || !dialog.open) return;
      rememberDay(); dayBusy(false); displayDay(onReport(fresh, []));
    } catch (e) {
      if (seq !== generation || !dialog.open) return;
      dayBusy(false); render(); message(e.message, true);
    }
  }
  dateInput.addEventListener("change", () => changeDay(dateInput.value));
  dialog.addEventListener("click", e => {
    e.stopPropagation();
    const b = e.target.closest("button");
    if (!b || saving || drag) return;
    if (b.hasAttribute("data-close")) dialog.close("return");
    else if (b.hasAttribute("data-prev")) changeDay(addDays(dateInput.value || report.date, -1));
    else if (b.hasAttribute("data-next")) changeDay(addDays(dateInput.value || report.date, 1));
    else if (b.hasAttribute("data-today")) changeDay(today);
    else if (b.dataset.slot !== undefined) {
      const entry = report.entries[Number(b.dataset.slot)];
      choose(entry.key, entry);
    }
    else if (b.dataset.draft !== undefined) {
      const draft = drafts[Number(b.dataset.draft)];
      choose(draft.key, null, draft);
    }
    else if (b.hasAttribute("data-new")) choose(selected.key);
    else if (b.dataset.worklog) {
      deleteTarget = report.entries.find(r => r.id === b.dataset.worklog && r.key === b.dataset.issueKey);
      message(); render(); $("[data-keep]")?.focus();
    }
    else if (b.hasAttribute("data-keep")) { deleteTarget = null; render(); $(".te-saved summary").focus(); }
    else if (b.hasAttribute("data-delete")) deleteSaved();
    else if (b.hasAttribute("data-more")) loadIssues(!!token);
    else if (b.hasAttribute("data-save")) save();
    else if (b.hasAttribute("data-reset")) { start = null; clearForm(); message(); render(); track.focus(); }
    else if (b.hasAttribute("data-remove")) {
      const [removed] = drafts.splice(Number(b.dataset.remove), 1);
      if (removed === formDraft) clearForm();
      message(); render();
    }
    else if (b.dataset.issue) choose(b.dataset.issue);
  });
  dialog.addEventListener("keydown", e => e.stopPropagation());
  dialog.addEventListener("cancel", e => { e.preventDefault(); if (!saving) dialog.close("return"); });
  dialog.addEventListener("close", () => {
    endDrag(true);
    rememberDay(); dayBusy(false);
    searchSeq++; generation++; clearTimeout(searchTimer);
    if (dialog.returnValue === "return") onReturn();
  });
  return {
    open(currentReport) {
      if (dialog.open || saving) return;
      if (report?.url !== currentReport.url) { sessions.clear(); catalog.clear(); }
      today = dateInput.max = currentReport.date;
      dialog.showModal(); displayDay(currentReport);
      const seq = ++generation;
      send("DAY_REPORT", { date: report.date, days: 1, force: true }).then(fresh => {
        if (seq === generation && dialog.open && !saving) { report = onReport(fresh, []); render(); }
      }).catch(e => { if (seq === generation && dialog.open) message(e.message, true); });
    },
    close() { if (dialog.open) dialog.close("external"); },
  };
}
