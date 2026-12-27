(function () {
  const STORAGE_KEY = "edu_grant_nav_live_v1";

  const DEFAULT_PROFILE = {
    instType: "ЗЗСО",
    projectType: "змішаний",
    duration: "6–12 міс",
    reach: 200,
    experience: 2,
    ngoPartner: "можемо залучити",
    otherPartners: ["громада"],
    infra: ["укриття", "техніка"],
    cofinancing: "частково",
    translation: "так"
  };

  let state = loadState();
  let feedGrants = [];
  let feedMeta = {
    updatedAt: null,
    sources: [],
    isFallback: false
  };
  let currentScreen = "catalog";

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          customGrants: Array.isArray(parsed.customGrants) ? parsed.customGrants : [],
          matrix: { ...DEFAULT_PROFILE, ...(parsed.matrix || {}) },
          selectedGrantId: parsed.selectedGrantId || null
        };
      }
    } catch (e) {
      console.warn("Не вдалося прочитати localStorage:", e);
    }
    return {
      customGrants: [],
      matrix: { ...DEFAULT_PROFILE },
      selectedGrantId: null
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Не вдалося зберегти localStorage:", e);
    }
  }

  function getAllGrants() {
    return [...state.customGrants, ...feedGrants];
  }

  function getGrantById(id) {
    const all = getAllGrants();
    return all.find((g) => g.id === id) || all[0] || null;
  }

  function formatDate(dateStr) {
    if (!dateStr) return "Див. джерело";
    const d = new Date(dateStr + (dateStr.length === 10 ? "T00:00:00" : ""));
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return "невідомо";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return d.toLocaleString("uk-UA", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function statusLabel(status) {
    const map = {
      open: "Активний",
      soon: "Скоро дедлайн",
      rolling: "Постійний прийом",
      closed: "Завершено"
    };
    return map[status] || status || "Активний";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // =========================================================
  // LOAD LIVE DATA (data/grants.json -> fallback data.js)
  // =========================================================
  async function loadGrantsFeed() {
    try {
      const res = await fetch("data/grants.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.grants)) throw new Error("Невалідна структура grants.json");
      feedGrants = json.grants;
      feedMeta = {
        updatedAt: json.updatedAt || null,
        sources: Array.isArray(json.sources) ? json.sources : [],
        isFallback: false
      };
    } catch (err) {
      console.warn("Використовується резервний список грантів:", err.message);
      feedGrants = Array.isArray(window.SEED_GRANTS) ? window.SEED_GRANTS : [];
      feedMeta = {
        updatedAt: null,
        sources: [],
        isFallback: true
      };
    }

    if (!state.selectedGrantId && getAllGrants().length > 0) {
      state.selectedGrantId = getAllGrants()[0].id;
    }

    document.getElementById("nav-detail-btn").disabled = !getGrantById(state.selectedGrantId);
    renderFeedMeta();
    renderCatalog();
  }

  function renderFeedMeta() {
    const el = document.getElementById("feed-meta");
    const activeCount = getAllGrants().filter((g) => !g.isHigherEdOrCommercial && g.status !== "closed").length;

    if (feedMeta.isFallback) {
      el.innerHTML = `Активних конкурсів: <strong>${activeCount}</strong> · Режим резервного списку (відкрито локально без сервера або <code>data/grants.json</code> недоступний).`;
    } else {
      const okSources = feedMeta.sources.filter((s) => s.ok).length;
      const totalSources = feedMeta.sources.length;
      const srcInfo = totalSources ? ` · Джерел онлайн: ${okSources}/${totalSources}` : "";
      el.innerHTML = `Оновлено: <strong>${formatDateTime(feedMeta.updatedAt)}</strong> · Активних конкурсів: <strong>${activeCount}</strong>${srcInfo}`;
    }
  }

  function renderProfileStrip() {
    const m = state.matrix;
    const strip = document.getElementById("catalog-profile-strip");
    strip.innerHTML = `
      <div class="profile-strip-info">
        <span class="profile-strip-label">Ваш профіль:</span>
        <span class="tag">${escapeHtml(m.instType)}</span>
        <span class="tag">Формат: ${escapeHtml(m.projectType)}</span>
        <span class="tag">ГО: ${escapeHtml(m.ngoPartner)}</span>
        <span class="tag">Внесок: ${escapeHtml(m.cofinancing)}</span>
        <span class="tag">Досвід: ${m.experience}/3</span>
      </div>
      <button class="btn-link" id="strip-edit-profile">Змінити профіль</button>
    `;
    document.getElementById("strip-edit-profile").addEventListener("click", () => switchScreen("matrix"));
  }

  // =========================================================
  // DETERMINISTIC COMPATIBILITY & GAP CHECKLIST
  // =========================================================
  function evaluateGrant(grant, matrix) {
    const ok = [];
    const warn = [];
    const risk = [];

    if (grant.isHigherEdOrCommercial) {
      risk.push({
        title: "Нерелевантна категорія",
        detail: grant.hideReason || "Університетські НДР або комерційна пропозиція.",
        tip: "Обирайте конкурси для ЗДО, ЗЗСО, ПТО або фахової передвищої освіти."
      });
    } else if (grant.institutions.includes(matrix.instType)) {
      ok.push({
        title: "Тип закладу підходить",
        detail: `${matrix.instType} входить до цільової групи конкурсу.`
      });
    } else {
      risk.push({
        title: "Невідповідність типу закладу",
        detail: `У профілі «${matrix.instType}», у конкурсі: ${grant.institutions.join(", ")}.`,
        tip: "Перевірте умови партнерства на сайті донора або оберіть інший конкурс."
      });
    }

    if (matrix.projectType === grant.format || matrix.projectType === "змішаний" || grant.format === "змішаний") {
      ok.push({
        title: "Формат проєкту сумісний",
        detail: `Ваш формат «${matrix.projectType}» відповідає конкурсу «${grant.format}».`
      });
    } else {
      warn.push({
        title: "Інший формат проєкту",
        detail: `У профілі «${matrix.projectType}», конкурс очікує «${grant.format}».`,
        tip: "Уточніть концепцію заявки або змініть формат у профілі."
      });
    }

    if (grant.ngoRequirement === "обов’язково") {
      if (matrix.ngoPartner === "є готовий партнер") {
        ok.push({ title: "Партнер ГО/НГО готовий", detail: "Обов’язкова вимога конкурсу виконана." });
      } else if (matrix.ngoPartner === "можемо залучити") {
        warn.push({
          title: "Закріпіть ГО/НГО партнера",
          detail: "Конкурс вимагає обов’язкову участь ГО.",
          tip: "Отримайте лист підтримки або меморандум до дедлайну."
        });
      } else {
        risk.push({
          title: "Стоп-фактор: немає ГО/НГО",
          detail: "Без громадської організації заявка не пройде технічний відбір.",
          tip: "Залучіть партнерську ГО або оберіть інший конкурс."
        });
      }
    } else if (grant.ngoRequirement === "бажано") {
      if (matrix.ngoPartner === "є готовий партнер") {
        ok.push({ title: "Перевага: є партнер ГО/НГО", detail: "Посилить заявку при оцінюванні." });
      } else {
        warn.push({
          title: "Бажане партнерство з ГО/НГО",
          detail: "Не обов’язково, але додає бали.",
          tip: "Розгляньте залучення профільної ГО."
        });
      }
    } else {
      ok.push({ title: "ГО/НГО не вимагається", detail: "Можна подаватися без обов’язкового залучення НГО." });
    }

    if (grant.cofinancing === "обов’язково") {
      if (matrix.cofinancing === "так") {
        ok.push({ title: "Співфінансування забезпечено", detail: "Фінансовий поріг підтверджено." });
      } else if (matrix.cofinancing === "частково") {
        warn.push({
          title: "Уточніть обсяг співфінансування",
          detail: "Конкурс вимагає обов’язковий внесок.",
          tip: "Підготуйте лист-гарантію від громади/засновника."
        });
      } else {
        risk.push({
          title: "Стоп-фактор: немає співфінансування",
          detail: "Заявка без власного внеску може бути відхилена.",
          tip: "Узгодьте співфінансування з ОМС або шукайте грант на 100%."
        });
      }
    } else if (grant.cofinancing === "бажано") {
      if (matrix.cofinancing === "так" || matrix.cofinancing === "частково") {
        ok.push({ title: "Власний внесок є перевагою", detail: `Стан «${matrix.cofinancing}».` });
      } else {
        warn.push({
          title: "Власний внесок бажаний",
          detail: "Підвищує шанси на підтримку.",
          tip: "Оцініть негрошовий внесок (приміщення, команда)."
        });
      }
    } else {
      ok.push({ title: "Співфінансування не потрібне", detail: "Вимога власного внеску не заявлена." });
    }

    const reqInfra = grant.requiresInfra || [];
    if (reqInfra.length > 0) {
      const missingInfra = reqInfra.filter((item) => !(matrix.infra || []).includes(item));
      if (missingInfra.length === 0) {
        ok.push({ title: "Інфраструктура готова", detail: "Покрито: " + reqInfra.join(", ") + "." });
      } else if (grant.format === "жорсткий" || grant.format === "змішаний") {
        const target = missingInfra.includes("документація") || missingInfra.includes("укриття") ? risk : warn;
        target.push({
          title: `Не вистачає: ${missingInfra.join(", ")}`,
          detail: `Критичний блок для формату «${grant.format}».`,
          tip: "Підготуйте підтвердження або план доведення до дедлайну."
        });
      } else {
        warn.push({
          title: `Уточнити: ${missingInfra.join(", ")}`,
          detail: "Не блокує м’який проєкт, але може запитуватися донором."
        });
      }
    }

    const exp = Number(matrix.experience || 0);
    if (exp >= (grant.minExperience || 0)) {
      ok.push({ title: "Рівень досвіду достатній", detail: `${exp}/3 (орієнтир конкурсу: ${grant.minExperience || 0}/3).` });
    } else {
      warn.push({
        title: "Потрібен партнер зі звітності",
        detail: `Рівень досвіду ${exp}/3, орієнтир від ${grant.minExperience}/3.`,
        tip: "Залучіть партнера для фінансової та наративної звітності."
      });
    }

    if (grant.minReach > 0) {
      const reach = Number(matrix.reach || 0);
      if (reach >= grant.minReach) {
        ok.push({ title: "Охоплення достатнє", detail: `${reach} учасників (від ${grant.minReach}).` });
      } else {
        warn.push({
          title: "Охоплення нижче порогу",
          detail: `Вказано ${reach}, орієнтир конкурсу — від ${grant.minReach}.`,
          tip: "Розширте цільову аудиторію або об’єднайтеся з іншим закладом."
        });
      }
    }

    if (grant.requiresEnglish) {
      if (matrix.translation === "так") {
        ok.push({ title: "Англомовна заявка: готово", detail: "Є канал перекладу та вичитки." });
      } else {
        risk.push({
          title: "Стоп-фактор: англійська мова заявки",
          detail: "У профілі не налаштовано канал перекладу.",
          tip: "Забезпечте переклад і вичитку перед стартом підготовки."
        });
      }
    }

    if (matrix.duration && matrix.duration !== "не визначено" && grant.durationHint) {
      if (matrix.duration === grant.durationHint) {
        ok.push({ title: "Термін узгоджується", detail: `${matrix.duration} відповідає циклу конкурсу.` });
      } else {
        warn.push({
          title: "Звірте термін реалізації",
          detail: `Профіль: «${matrix.duration}», конкурс: «${grant.durationHint}».`,
          tip: "Адаптуйте календарний план під вимоги донора."
        });
      }
    }

    if (matrix.duration === "12–24 міс" && exp <= 1) {
      warn.push({
        title: "Тривалий цикл (12–24 міс) при невеликому досвіді",
        detail: `Поточний досвід: ${exp}/3.`,
        tip: "Залучіть партнера з досвідом фінансової та наративної звітності."
      });
    }

    const total = ok.length + warn.length + risk.length;
    const score = total > 0 ? Math.round(((ok.length * 1 + warn.length * 0.45) / total) * 100) : 0;

    let badgeClass = "compat-ok";
    let badgeText = "Сумісно";
    if (risk.length > 0 || score < 55) {
      badgeClass = "compat-risk";
      badgeText = "Стоп-фактори";
    } else if (warn.length >= 2 || score < 80) {
      badgeClass = "compat-warn";
      badgeText = "Треба підтягнути";
    }

    return { ok, warn, risk, score, badgeClass, badgeText };
  }

  // =========================================================
  // NAVIGATION
  // =========================================================
  function switchScreen(screenName) {
    currentScreen = screenName;
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    document.getElementById(`screen-${screenName}`).classList.add("active");

    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.screen === screenName);
    });

    if (screenName === "catalog") renderCatalog();
    if (screenName === "detail") renderDetail();
    if (screenName === "gap") renderGapAnalysis();

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // =========================================================
  // RENDER CATALOG
  // =========================================================
  function getFilteredGrants() {
    const search = document.getElementById("filter-search").value.trim().toLowerCase();
    const ngo = document.getElementById("filter-ngo").value;
    const cofin = document.getElementById("filter-cofin").value;
    const sortBy = document.getElementById("filter-sort").value;
    const hideHigher = document.getElementById("toggle-hide-higher-ed").checked;
    const instChecked = Array.from(document.querySelectorAll('input[name="filter-inst"]:checked')).map((i) => i.value);
    const fmtChecked = Array.from(document.querySelectorAll('input[name="filter-format"]:checked')).map((i) => i.value);

    const filtered = getAllGrants().filter((g) => {
      if (hideHigher && g.isHigherEdOrCommercial) return false;
      if (ngo !== "all" && g.ngoRequirement !== ngo) return false;
      if (cofin !== "all" && g.cofinancing !== cofin) return false;
      if (instChecked.length > 0 && !instChecked.some((inst) => g.institutions.includes(inst))) return false;
      if (fmtChecked.length > 0 && !fmtChecked.includes(g.format)) return false;
      if (search) {
        const hay = `${g.title} ${g.donor} ${g.summary} ${g.sourceType}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return filtered
      .map((g) => ({ grant: g, evalRes: evaluateGrant(g, state.matrix) }))
      .sort((a, b) => {
        if (sortBy === "compat") return b.evalRes.score - a.evalRes.score;
        if (sortBy === "deadline") {
          const da = a.grant.deadline || "9999-12-31";
          const db = b.grant.deadline || "9999-12-31";
          return da.localeCompare(db);
        }
        return a.grant.title.localeCompare(b.grant.title, "uk");
      });
  }

  function renderCatalog() {
    renderProfileStrip();
    const list = getFilteredGrants();
    const grid = document.getElementById("catalog-grid");
    document.getElementById("nav-count-badge").textContent = list.length;
    document.getElementById("catalog-summary").textContent = `Знайдено: ${list.length}`;

    if (list.length === 0) {
      grid.innerHTML = `<div class="empty-state">За обраними фільтрами конкурсів не знайдено. Змініть умови пошуку або додайте конкурс вручну.</div>`;
      return;
    }

    grid.innerHTML = list
      .map(({ grant: g, evalRes }) => {
        const higherTag = g.isHigherEdOrCommercial
          ? `<span class="tag tag-higher">${escapeHtml(g.hideReason || "Вища школа / комерція")}</span>`
          : "";
        return `
          <article class="grant-card ${g.isHigherEdOrCommercial ? "is-hidden-type" : ""}">
            <div class="grant-top">
              <span class="grant-donor">${escapeHtml(g.donor)}</span>
              <span class="compat-pill ${evalRes.badgeClass}">${evalRes.score}% · ${evalRes.badgeText}</span>
            </div>
            <h3 class="grant-title">${escapeHtml(g.title)}</h3>
            <p class="grant-summary">${escapeHtml(g.summary)}</p>
            <div class="tag-list">
              ${g.institutions.map((i) => `<span class="tag">${escapeHtml(i)}</span>`).join("")}
              <span class="tag">Формат: ${escapeHtml(g.format)}</span>
              ${g.requiresEnglish ? `<span class="tag">EN</span>` : ""}
              ${higherTag}
            </div>
            <div class="grant-meta">
              <span>Дедлайн: <strong>${formatDate(g.deadline)}</strong></span>
              <span>${statusLabel(g.status)}</span>
            </div>
            <div class="grant-disclaimer">
              Першоджерело: <a href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(g.sourceType || "перейти на сайт")} ↗</a>
            </div>
            <div class="grant-actions">
              <button class="btn btn-secondary btn-sm" data-open-detail="${escapeHtml(g.id)}">Деталі</button>
              <button class="btn btn-primary btn-sm" data-open-gap="${escapeHtml(g.id)}">Що підтягнути</button>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-open-detail]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedGrantId = btn.dataset.openDetail;
        document.getElementById("nav-detail-btn").disabled = false;
        saveState();
        switchScreen("detail");
      });
    });

    grid.querySelectorAll("[data-open-gap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedGrantId = btn.dataset.openGap;
        document.getElementById("nav-detail-btn").disabled = false;
        saveState();
        switchScreen("gap");
      });
    });
  }

  // =========================================================
  // RENDER DETAIL
  // =========================================================
  function renderDetail() {
    const g = getGrantById(state.selectedGrantId);
    const container = document.getElementById("grant-detail-container");
    if (!g) {
      container.innerHTML = `<p class="muted">Оберіть конкурс у стрічці.</p>`;
      return;
    }
    const evalRes = evaluateGrant(g, state.matrix);

    container.innerHTML = `
      <div class="grant-top">
        <span class="grant-donor">${escapeHtml(g.donor)} · ${escapeHtml(g.sourceType || "Джерело")}</span>
        <span class="compat-pill ${evalRes.badgeClass}">${evalRes.score}% · ${evalRes.badgeText}</span>
      </div>
      <h2 id="detail-title" style="margin:8px 0 10px;">${escapeHtml(g.title)}</h2>
      <p style="margin:0 0 12px;font-size:1rem;">${escapeHtml(g.summary)}</p>

      <div class="detail-grid">
        <div class="info-box">
          <div class="info-box-label">Цільові заклади</div>
          <div class="info-box-val">${escapeHtml(g.institutions.join(", "))}</div>
        </div>
        <div class="info-box">
          <div class="info-box-label">Формат проєкту</div>
          <div class="info-box-val">${escapeHtml(g.format)}</div>
        </div>
        <div class="info-box">
          <div class="info-box-label">Дедлайн</div>
          <div class="info-box-val">${formatDate(g.deadline)} (${statusLabel(g.status)})</div>
        </div>
        <div class="info-box">
          <div class="info-box-label">Партнерство з ГО / НГО</div>
          <div class="info-box-val">${escapeHtml(g.ngoRequirement)}</div>
        </div>
        <div class="info-box">
          <div class="info-box-label">Співфінансування</div>
          <div class="info-box-val">${escapeHtml(g.cofinancing)}</div>
        </div>
        <div class="info-box">
          <div class="info-box-label">Мова заявки</div>
          <div class="info-box-val">${g.requiresEnglish ? "Англійська" : "Українська"}</div>
        </div>
      </div>

      <div class="disclaimer-box">
        <strong>Першоджерело:</strong> фінальні умови, форми та дедлайни обов’язково звіряйте на сайті донора:
        <a href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(g.url)} ↗</strong></a>
      </div>

      <div class="head-actions">
        <a class="btn btn-secondary" href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer">Відкрити оригінал ↗</a>
        <button class="btn btn-primary" id="detail-to-gap">Перейти до «Що підтягнути» →</button>
      </div>
    `;

    document.getElementById("detail-to-gap").addEventListener("click", () => switchScreen("gap"));
  }

  // =========================================================
  // PROFILE FORM SYNC
  // =========================================================
  function populateMatrixForm() {
    const m = state.matrix;
    document.getElementById("m-inst-type").value = m.instType || "ЗЗСО";
    document.getElementById("m-project-type").value = m.projectType || "змішаний";
    document.getElementById("m-duration").value = m.duration || "6–12 міс";
    document.getElementById("m-reach").value = m.reach ?? "";
    document.getElementById("m-experience").value = String(m.experience ?? 2);
    document.getElementById("m-ngo").value = m.ngoPartner || "можемо залучити";
    document.getElementById("m-cofin").value = m.cofinancing || "частково";
    document.getElementById("m-translation").value = m.translation || "так";

    document.querySelectorAll('input[name="otherPartners"]').forEach((cb) => {
      cb.checked = (m.otherPartners || []).includes(cb.value);
    });
    document.querySelectorAll('input[name="infra"]').forEach((cb) => {
      cb.checked = (m.infra || []).includes(cb.value);
    });
  }

  function readMatrixFromForm() {
    state.matrix = {
      instType: document.getElementById("m-inst-type").value,
      projectType: document.getElementById("m-project-type").value,
      duration: document.getElementById("m-duration").value,
      reach: Number(document.getElementById("m-reach").value || 0),
      experience: Number(document.getElementById("m-experience").value || 0),
      ngoPartner: document.getElementById("m-ngo").value,
      otherPartners: Array.from(document.querySelectorAll('input[name="otherPartners"]:checked')).map((c) => c.value),
      infra: Array.from(document.querySelectorAll('input[name="infra"]:checked')).map((c) => c.value),
      cofinancing: document.getElementById("m-cofin").value,
      translation: document.getElementById("m-translation").value
    };
    saveState();
    renderProfileStrip();
  }

  // =========================================================
  // GAP ANALYSIS SCREEN
  // =========================================================
  function renderGapAnalysis() {
    const select = document.getElementById("gap-grant-select");
    const all = getAllGrants();
    if (!all.length) {
      document.getElementById("gap-results-container").innerHTML = `<div class="empty-state">Немає доступних конкурсів.</div>`;
      return;
    }

    select.innerHTML = all
      .map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === state.selectedGrantId ? "selected" : ""}>${escapeHtml(g.title)} (${escapeHtml(g.donor)})</option>`)
      .join("");

    const grant = getGrantById(state.selectedGrantId);
    const res = evaluateGrant(grant, state.matrix);

    const renderList = (items, emptyText) => {
      if (!items.length) return `<p class="muted">${emptyText}</p>`;
      return items
        .map(
          (i) => `
          <div class="gap-item">
            <strong>${escapeHtml(i.title)}</strong>
            <div>${escapeHtml(i.detail)}</div>
            ${i.tip ? `<div class="gap-item-tip">→ ${escapeHtml(i.tip)}</div>` : ""}
          </div>`
        )
        .join("");
    };

    document.getElementById("gap-results-container").innerHTML = `
      <div class="gap-summary-card">
        <div>
          <div class="muted">Чекліст відповідності</div>
          <h3 style="margin:2px 0 4px;">${escapeHtml(grant.title)}</h3>
          <div class="muted">Заклад: <strong>${escapeHtml(state.matrix.instType)}</strong> · Формат: <strong>${escapeHtml(state.matrix.projectType)}</strong> · Дедлайн: <strong>${formatDate(grant.deadline)}</strong></div>
        </div>
        <div style="text-align:right;">
          <div class="gap-score-num">${res.score}%</div>
          <span class="compat-pill ${res.badgeClass}">${res.badgeText}</span>
        </div>
      </div>

      <div class="gap-columns">
        <div class="gap-col ok">
          <div class="gap-col-head"><span>Готово</span><span>${res.ok.length}</span></div>
          ${renderList(res.ok, "Поки немає підтверджених пунктів.")}
        </div>
        <div class="gap-col warn">
          <div class="gap-col-head"><span>Треба підтягнути</span><span>${res.warn.length}</span></div>
          ${renderList(res.warn, "Критичних доробок не виявлено.")}
        </div>
        <div class="gap-col risk">
          <div class="gap-col-head"><span>Ризики / стоп-фактори</span><span>${res.risk.length}</span></div>
          ${renderList(res.risk, "Стоп-факторів не знайдено.")}
        </div>
      </div>
    `;
  }

  // =========================================================
  // EXPORT / IMPORT HELPERS
  // =========================================================
  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportGapJson() {
    const grant = getGrantById(state.selectedGrantId);
    if (!grant) return;
    const report = evaluateGrant(grant, state.matrix);
    const payload = {
      generatedAt: new Date().toISOString(),
      grant: { id: grant.id, title: grant.title, donor: grant.donor, deadline: grant.deadline, url: grant.url },
      profile: state.matrix,
      gapAnalysis: report
    };
    downloadFile(JSON.stringify(payload, null, 2), `gap-analysis-${grant.id}.json`, "application/json");
  }

  function exportGapCsv() {
    const grant = getGrantById(state.selectedGrantId);
    if (!grant) return;
    const report = evaluateGrant(grant, state.matrix);
    const rows = [["Категорія", "Пункт", "Деталі", "Рекомендація"]];
    const pushRows = (cat, items) => items.forEach((i) => rows.push([cat, i.title, i.detail, i.tip || ""]));
    pushRows("Готово", report.ok);
    pushRows("Треба підтягнути", report.warn);
    pushRows("Ризик / стоп-фактор", report.risk);

    const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    downloadFile(csv, `gap-analysis-${grant.id}.csv`, "text/csv;charset=utf-8");
  }

  // =========================================================
  // MANUAL IMPORT PARSER (RULES)
  // =========================================================
  function parseRawGrantText() {
    const text = document.getElementById("imp-raw-text").value.trim();
    const status = document.getElementById("parse-status");
    if (!text) {
      status.textContent = "Спочатку вставте текст оголошення.";
      return;
    }

    const lower = text.toLowerCase();
    const urlMatch = text.match(/https?:\/\/[^\s)]+/i);
    if (urlMatch) document.getElementById("imp-url").value = urlMatch[0];

    const firstLine = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 5);
    if (firstLine && !document.getElementById("imp-title").value) {
      document.getElementById("imp-title").value = firstLine.slice(0, 110);
    }

    const isoDate = text.match(/\b(202\d-\d{2}-\d{2})\b/);
    const uaDate = text.match(/\b(\d{2})\.(\d{2})\.(202\d)\b/);
    if (isoDate) document.getElementById("imp-deadline").value = isoDate[1];
    else if (uaDate) document.getElementById("imp-deadline").value = `${uaDate[3]}-${uaDate[2]}-${uaDate[1]}`;

    document.querySelectorAll('input[name="imp-inst"]').forEach((cb) => {
      const val = cb.value.toLowerCase();
      cb.checked =
        (val === "здо" && /здо|дошкіл|садоч/.test(lower)) ||
        (val === "ззсо" && /ззсо|школ|гімназ|ліце/.test(lower)) ||
        (val === "пто" && /пто|профтех|професійн/.test(lower)) ||
        (val === "фахова передвища" && /фахов|коледж/.test(lower));
    });
    if (!document.querySelector('input[name="imp-inst"]:checked')) {
      document.querySelector('input[name="imp-inst"][value="ЗЗСО"]').checked = true;
    }

    if (/обладнан|ремонт|укритт|будівниц|інфраструктур/.test(lower) && /навча|тренінг|програм/.test(lower)) {
      document.getElementById("imp-format").value = "змішаний";
    } else if (/обладнан|ремонт|укритт|будівниц|інфраструктур/.test(lower)) {
      document.getElementById("imp-format").value = "жорсткий";
    } else {
      document.getElementById("imp-format").value = "м’який";
    }

    if (/го |нго|громадськ.*організац/.test(lower)) {
      document.getElementById("imp-ngo").value = /обов['’]язков/.test(lower) ? "обов’язково" : "бажано";
    }
    if (/співфінансув|власн.*внесок/.test(lower)) {
      document.getElementById("imp-cofin").value = /обов['’]язков/.test(lower) ? "обов’язково" : "бажано";
    }
    document.getElementById("imp-lang-en").checked = /english|англійськ/.test(lower);
    document.getElementById("imp-summary").value = text.slice(0, 260) + (text.length > 260 ? "…" : "");
    status.textContent = "Поля заповнено за правилами. Перевірте перед збереженням.";
  }

  // =========================================================
  // EVENTS
  // =========================================================
  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchScreen(btn.dataset.screen));
    });

    document.getElementById("btn-back-catalog").addEventListener("click", () => switchScreen("catalog"));
    document.getElementById("btn-go-catalog").addEventListener("click", () => switchScreen("catalog"));
    document.getElementById("btn-edit-matrix").addEventListener("click", () => switchScreen("matrix"));

    ["filter-search", "filter-ngo", "filter-cofin", "filter-sort", "toggle-hide-higher-ed"].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener(id === "filter-search" ? "input" : "change", renderCatalog);
    });
    document.querySelectorAll('input[name="filter-inst"], input[name="filter-format"]').forEach((el) => {
      el.addEventListener("change", renderCatalog);
    });

    document.getElementById("btn-reset-filters").addEventListener("click", () => {
      document.getElementById("filter-search").value = "";
      document.getElementById("filter-ngo").value = "all";
      document.getElementById("filter-cofin").value = "all";
      document.getElementById("filter-sort").value = "compat";
      document.getElementById("toggle-hide-higher-ed").checked = true;
      document.querySelectorAll('input[name="filter-inst"], input[name="filter-format"]').forEach((el) => {
        el.checked = false;
      });
      renderCatalog();
    });

    document.getElementById("matrix-form").addEventListener("input", readMatrixFromForm);
    document.getElementById("matrix-form").addEventListener("change", readMatrixFromForm);

    document.getElementById("btn-clear-matrix").addEventListener("click", () => {
      state.matrix = { ...DEFAULT_PROFILE };
      saveState();
      populateMatrixForm();
      renderProfileStrip();
    });

    document.getElementById("gap-grant-select").addEventListener("change", (e) => {
      state.selectedGrantId = e.target.value;
      saveState();
      renderGapAnalysis();
    });

    document.getElementById("btn-export-json").addEventListener("click", exportGapJson);
    document.getElementById("btn-export-csv").addEventListener("click", exportGapCsv);
    document.getElementById("btn-print-gap").addEventListener("click", () => window.print());

    document.getElementById("btn-export-profile").addEventListener("click", () => {
      downloadFile(JSON.stringify(state, null, 2), "edu-grant-nav-backup.json", "application/json");
    });

    document.getElementById("input-import-profile").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          state = {
            customGrants: Array.isArray(parsed.customGrants) ? parsed.customGrants : [],
            matrix: { ...DEFAULT_PROFILE, ...(parsed.matrix || {}) },
            selectedGrantId: parsed.selectedGrantId || state.selectedGrantId
          };
          saveState();
          populateMatrixForm();
          renderFeedMeta();
          renderCatalog();
          if (currentScreen === "detail") renderDetail();
          if (currentScreen === "gap") renderGapAnalysis();
          alert("Резервну копію успішно імпортовано.");
        } catch {
          alert("Помилка читання JSON-файлу.");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    const modal = document.getElementById("import-modal");
    const openModal = () => {
      modal.hidden = false;
      document.getElementById("parse-status").textContent = "";
    };
    const closeModal = () => { modal.hidden = true; };

    document.getElementById("btn-open-import").addEventListener("click", openModal);
    document.getElementById("btn-close-import").addEventListener("click", closeModal);
    document.getElementById("btn-cancel-import").addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });

    document.getElementById("btn-parse-text").addEventListener("click", parseRawGrantText);

    document.getElementById("import-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const insts = Array.from(document.querySelectorAll('input[name="imp-inst"]:checked')).map((c) => c.value);
      const isHigher = document.getElementById("imp-hide-higher").checked;
      const newGrant = {
        id: "custom-" + Date.now(),
        title: document.getElementById("imp-title").value.trim(),
        donor: document.getElementById("imp-donor").value.trim() || "Ручний імпорт",
        sourceType: "Ручний імпорт",
        url: document.getElementById("imp-url").value.trim(),
        deadline: document.getElementById("imp-deadline").value || "",
        status: "open",
        isHigherEdOrCommercial: isHigher,
        hideReason: isHigher ? "Позначено вручну (вища школа / НДР / комерція)" : "",
        institutions: insts.length ? insts : ["ЗЗСО"],
        format: document.getElementById("imp-format").value,
        ngoRequirement: document.getElementById("imp-ngo").value,
        cofinancing: document.getElementById("imp-cofin").value,
        minReach: 0,
        minExperience: 0,
        requiresInfra: [],
        recommendedPartners: [],
        requiresEnglish: document.getElementById("imp-lang-en").checked,
        durationHint: document.getElementById("imp-duration").value || "",
        summary: document.getElementById("imp-summary").value.trim() || "Додано вручну."
      };

      state.customGrants.unshift(newGrant);
      state.selectedGrantId = newGrant.id;
      document.getElementById("nav-detail-btn").disabled = false;
      saveState();

      document.getElementById("import-form").reset();
      document.getElementById("imp-raw-text").value = "";
      closeModal();
      renderFeedMeta();
      renderCatalog();
    });
  }

  populateMatrixForm();
  bindEvents();
  loadGrantsFeed();
})();
