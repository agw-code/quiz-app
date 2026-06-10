(() => {
  "use strict";

  const APP_STORAGE_KEY = "quiz_banks_v1";
  const LEGACY_STORAGE_KEY = "local_quiz_bank_v1";
  const DEFAULT_SETTINGS = {
    autoNextDelay: 0.3,
    soundEnabled: true,
    fontSize: "medium",
    shuffleOptions: false,
    soundVolume: "medium",
    soundStyle: "crisp",
    theme: "fresh"
  };

  const OPTION_KEYS = ["A", "B", "C", "D"];
  const MAIN_PAGES = new Set(["bankPage", "importPage", "settingsPage"]);
  const DEFAULT_FAVORITE_FOLDER_NAME = "默认收藏夹";

  let appState = createEmptyState();
  let bankView = "list";
  let detailBankId = "";
  let searchBankId = "";
  let examConfigBankId = "";
  let examReviewRecordId = "";
  let examReviewReturnPage = "result";
  let examReviewTab = "all";
  let favoriteFoldersBankId = "";
  let activeFavoriteQuestion = null;
  let bankSearchExpanded = false;
  let bankSearchKeyword = "";
  let settingsReturn = "";
  let questionFormContext = {bankId: "", questionId: ""};
  let practiceSession = null;
  let swipeStart = null;
  let practiceAnimating = false;
  let practiceEnterClass = "";
  let deferredInstallPrompt = null;
  let toastTimer = null;
  let autoNextTimer = null;
  let audioContext = null;

  const $ = (id) => document.getElementById(id);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function now() {
    return Date.now();
  }

  function createId(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function createEmptyState() {
    return {
      version: 2,
      banks: [],
      activeBankId: "",
      settings: {...DEFAULT_SETTINGS},
      examRecords: [],
      practiceSessions: {}
    };
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#039;"
    }[char]));
  }

  function escapeAttribute(value) {
    return escapeHtml(value).replace(/`/g, "&#096;");
  }

  function toBoolean(value) {
    if (typeof value === "string") {
      return value.toLowerCase() === "true";
    }
    return Boolean(value);
  }

  function toNonNegativeNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function normalizeAnswer(value) {
    const answer = Array.isArray(value)
      ? value.join("")
      : String(value ?? "").trim().toUpperCase();
    return /^[A-D]+$/.test(answer) ? answer : "";
  }

  function normalizeQuestion(raw) {
    const q = raw && typeof raw === "object" ? raw : {};
    const options = q.options && typeof q.options === "object" ? q.options : {};
    const createdAt = Number(q.createdAt) || now();
    const updatedAt = Number(q.updatedAt) || createdAt;

    return {
      ...q,
      id: String(q.id || createId("q")),
      type: String(q.type || "single").trim() || "single",
      question: String(q.question || q.title || "").trim(),
      options: {
        A: String(options.A ?? options.a ?? q.A ?? q.a ?? "").trim(),
        B: String(options.B ?? options.b ?? q.B ?? q.b ?? "").trim(),
        C: String(options.C ?? options.c ?? q.C ?? q.c ?? "").trim(),
        D: String(options.D ?? options.d ?? q.D ?? q.d ?? "").trim()
      },
      answer: normalizeAnswer(q.answer),
      explanation: String(q.explanation || q.analysis || q.parse || "").trim(),
      wrongCount: toNonNegativeNumber(q.wrongCount),
      correctCount: toNonNegativeNumber(q.correctCount),
      isWrong: toBoolean(q.isWrong),
      isFavorite: toBoolean(q.isFavorite ?? q.favorite),
      createdAt,
      updatedAt
    };
  }

  function normalizeFavoriteFolders(rawFolders, questions) {
    const questionIds = new Set(questions.map((question) => question.id));
    const folders = Array.isArray(rawFolders)
      ? rawFolders.map((folder) => ({
        id: String(folder?.id || createId("fav")),
        name: String(folder?.name || DEFAULT_FAVORITE_FOLDER_NAME).trim() || DEFAULT_FAVORITE_FOLDER_NAME,
        questionIds: Array.isArray(folder?.questionIds)
          ? [...new Set(folder.questionIds.map(String).filter((id) => questionIds.has(id)))]
          : []
      }))
      : [];

    let defaultFolder = folders.find((folder) => folder.name === DEFAULT_FAVORITE_FOLDER_NAME);
    if (!defaultFolder) {
      defaultFolder = {id: createId("fav"), name: DEFAULT_FAVORITE_FOLDER_NAME, questionIds: []};
      folders.unshift(defaultFolder);
    }

    questions.forEach((question) => {
      if (question.isFavorite && !defaultFolder.questionIds.includes(question.id)) {
        defaultFolder.questionIds.push(question.id);
      }
    });

    return folders;
  }

  function syncQuestionFavoriteFlags(bank) {
    const favoriteIds = new Set((bank.favoriteFolders || []).flatMap((folder) => folder.questionIds || []));
    bank.questions.forEach((question) => {
      question.isFavorite = favoriteIds.has(question.id);
    });
  }

  function normalizeBank(raw, fallbackName = "未命名题库") {
    const bank = raw && typeof raw === "object" ? raw : {};
    const questions = Array.isArray(bank.questions)
      ? bank.questions.map(normalizeQuestion).filter((question) => question.question)
      : [];
    const createdAt = Number(bank.createdAt) || now();
    const normalized = {
      id: String(bank.id || createId("bank")),
      name: String(bank.name || fallbackName).trim() || fallbackName,
      questions,
      favoriteFolders: normalizeFavoriteFolders(bank.favoriteFolders, questions),
      createdAt,
      updatedAt: Number(bank.updatedAt) || createdAt
    };
    syncQuestionFavoriteFlags(normalized);
    return normalized;
  }

  function normalizeSettings(settings) {
    const merged = {...DEFAULT_SETTINGS, ...(settings || {})};
    const allowedDelays = [0, 0.3, 0.5, 1, 2];
    const delay = Number(merged.autoNextDelay);
    merged.autoNextDelay = allowedDelays.includes(delay) ? delay : DEFAULT_SETTINGS.autoNextDelay;
    merged.soundEnabled = toBoolean(merged.soundEnabled);
    merged.fontSize = ["small", "medium", "large"].includes(merged.fontSize) ? merged.fontSize : "medium";
    merged.shuffleOptions = toBoolean(merged.shuffleOptions);
    merged.soundVolume = ["low", "medium", "high"].includes(merged.soundVolume) ? merged.soundVolume : "medium";
    merged.soundStyle = ["crisp", "soft", "electronic", "upbeat", "minimal"].includes(merged.soundStyle) ? merged.soundStyle : "crisp";
    merged.theme = ["fresh", "green", "glass", "paper", "dark"].includes(merged.theme) ? merged.theme : "fresh";
    return merged;
  }

  function normalizePracticeSessions(sessions) {
    if (!sessions || typeof sessions !== "object" || Array.isArray(sessions)) return {};
    return Object.fromEntries(
      Object.entries(sessions)
        .filter(([, session]) => session && typeof session === "object")
        .map(([key, session]) => [key, {
          bankId: String(session.bankId || ""),
          modeKey: String(session.modeKey || ""),
          title: String(session.title || "练习"),
          currentIndex: Math.max(0, Number(session.currentIndex) || 0),
          questionIds: Array.isArray(session.questionIds) ? session.questionIds.map(String) : [],
          answers: Array.isArray(session.answers) ? session.answers : [],
          optionOrders: Array.isArray(session.optionOrders) ? session.optionOrders : [],
          updatedAt: Number(session.updatedAt) || now()
        }])
    );
  }

  function normalizeExamRecord(raw) {
    const record = raw && typeof raw === "object" ? raw : {};
    const submittedAt = Number(record.submittedAt || record.examTime) || now();
    const questionSnapshots = Array.isArray(record.questionSnapshots)
      ? record.questionSnapshots.map((item, index) => ({
        questionNumber: Number(item.questionNumber) || index + 1,
        questionId: String(item.questionId || ""),
        type: String(item.type || "single"),
        question: String(item.question || ""),
        options: item.options && typeof item.options === "object" ? item.options : {},
        answer: normalizeAnswer(item.answer),
        userAnswer: String(item.userAnswer || item.choice || ""),
        isCorrect: toBoolean(item.isCorrect),
        isUnanswered: toBoolean(item.isUnanswered) || !String(item.userAnswer || item.choice || ""),
        score: Number(item.score) || 0,
        maxScore: Number(item.maxScore || item.fullScore) || 0,
        wasFavoritedInThisExam: toBoolean(item.wasFavoritedInThisExam),
        favoriteFolderIds: Array.isArray(item.favoriteFolderIds) ? item.favoriteFolderIds.map(String) : []
      }))
      : Array.isArray(record.details)
        ? record.details.map((item) => ({
          questionNumber: Number(item.questionNumber) || 0,
          questionId: String(item.questionId || ""),
          type: String(item.type || "single"),
          question: String(item.question || ""),
          options: item.options && typeof item.options === "object" ? item.options : {},
          answer: normalizeAnswer(item.answer),
          userAnswer: String(item.userAnswer || item.choice || ""),
          isCorrect: toBoolean(item.isCorrect),
          isUnanswered: !String(item.userAnswer || item.choice || ""),
          score: Number(item.score) || 0,
          maxScore: Number(item.maxScore || item.fullScore) || 0,
          wasFavoritedInThisExam: toBoolean(item.wasFavoritedInThisExam),
          favoriteFolderIds: Array.isArray(item.favoriteFolderIds) ? item.favoriteFolderIds.map(String) : []
        }))
        : [];

    return {
      ...record,
      id: String(record.id || createId("exam")),
      bankId: String(record.bankId || ""),
      bankName: String(record.bankName || ""),
      startedAt: Number(record.startedAt || record.examTime) || submittedAt,
      submittedAt,
      examTime: submittedAt,
      totalScore: Number(record.totalScore) || 0,
      score: Number(record.score) || 0,
      accuracy: Number(record.accuracy) || 0,
      correctCount: Number(record.correctCount) || 0,
      wrongCount: Number(record.wrongCount) || 0,
      unansweredCount: Number(record.unansweredCount) || 0,
      questionSnapshots
    };
  }

  function normalizeState(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const banks = Array.isArray(source.banks)
      ? source.banks.map((bank, index) => normalizeBank(bank, index === 0 ? "默认题库" : `题库 ${index + 1}`))
      : [];
    const activeBankId = banks.some((bank) => bank.id === source.activeBankId)
      ? source.activeBankId
      : (banks[0]?.id || "");

    return {
      version: 2,
      banks,
      activeBankId,
      settings: normalizeSettings(source.settings),
      examRecords: Array.isArray(source.examRecords) ? source.examRecords.map(normalizeExamRecord) : [],
      practiceSessions: normalizePracticeSessions(source.practiceSessions)
    };
  }

  function loadState() {
    const saved = localStorage.getItem(APP_STORAGE_KEY);
    if (saved) {
      try {
        appState = normalizeState(JSON.parse(saved));
        saveState();
        return;
      } catch (error) {
        appState = createEmptyState();
        showToast("读取多题库数据失败，已临时显示空题库。");
        return;
      }
    }

    appState = createEmptyState();
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      try {
        const parsed = JSON.parse(legacy);
        if (Array.isArray(parsed) && parsed.length) {
          const bank = normalizeBank({
            id: createId("bank"),
            name: "默认题库",
            questions: parsed,
            createdAt: now(),
            updatedAt: now()
          });
          appState.banks = [bank];
          appState.activeBankId = bank.id;
          showToast("已将旧版题库自动迁移为“默认题库”。");
        }
      } catch (error) {
        showToast("旧版题库读取失败，未执行迁移。");
      }
    }
    saveState();
  }

  function saveState() {
    localStorage.setItem(APP_STORAGE_KEY, JSON.stringify(appState));
  }

  function getActiveBank() {
    return appState.banks.find((bank) => bank.id === appState.activeBankId) || appState.banks[0] || null;
  }

  function getBank(bankId) {
    return appState.banks.find((bank) => bank.id === bankId) || null;
  }

  function setActiveBank(bankId) {
    if (getBank(bankId)) {
      appState.activeBankId = bankId;
      saveState();
    }
  }

  function getBankStats(bank) {
    const questions = bank?.questions || [];
    return {
      total: questions.length,
      wrong: questions.filter((question) => question.isWrong).length,
      favorite: getFavoriteQuestionIds(bank).size
    };
  }

  function getFavoriteQuestionIds(bank) {
    return new Set((bank?.favoriteFolders || []).flatMap((folder) => folder.questionIds || []));
  }

  function getDefaultFavoriteFolder(bank) {
    if (!bank.favoriteFolders) bank.favoriteFolders = [];
    let folder = bank.favoriteFolders.find((item) => item.name === DEFAULT_FAVORITE_FOLDER_NAME);
    if (!folder) {
      folder = {id: createId("fav"), name: DEFAULT_FAVORITE_FOLDER_NAME, questionIds: []};
      bank.favoriteFolders.unshift(folder);
    }
    return folder;
  }

  function getQuestionFavoriteFolderIds(bank, questionId) {
    return (bank?.favoriteFolders || [])
      .filter((folder) => (folder.questionIds || []).includes(questionId))
      .map((folder) => folder.id);
  }

  function addQuestionToFavoriteFolder(bank, questionId, folderId) {
    const folder = bank.favoriteFolders.find((item) => item.id === folderId) || getDefaultFavoriteFolder(bank);
    if (!folder.questionIds.includes(questionId)) folder.questionIds.push(questionId);
    const question = bank.questions.find((item) => item.id === questionId);
    if (question) question.isFavorite = true;
    bank.updatedAt = now();
  }

  function removeQuestionFromFavoriteFolders(bank, questionId) {
    (bank.favoriteFolders || []).forEach((folder) => {
      folder.questionIds = (folder.questionIds || []).filter((id) => id !== questionId);
    });
    const question = bank.questions.find((item) => item.id === questionId);
    if (question) question.isFavorite = false;
    bank.updatedAt = now();
  }

  function createFavoriteFolder(bank, name) {
    const folder = {
      id: createId("fav"),
      name: String(name || "").trim(),
      questionIds: []
    };
    if (!folder.name) return null;
    bank.favoriteFolders = bank.favoriteFolders || [];
    bank.favoriteFolders.push(folder);
    return folder;
  }

  function getAllStats() {
    return appState.banks.reduce((stats, bank) => {
      const bankStats = getBankStats(bank);
      stats.total += bankStats.total;
      stats.wrong += bankStats.wrong;
      stats.favorite += bankStats.favorite;
      return stats;
    }, {total: 0, wrong: 0, favorite: 0});
  }

  function renderHeaderStats() {
    const stats = getAllStats();
    $("bankCountText").textContent = String(appState.banks.length);
    $("totalQuestionText").textContent = String(stats.total);
    $("totalWrongText").textContent = String(stats.wrong);
    $("activeBankText").textContent = getActiveBank()?.name || "未选择";
  }

  function applySettingsToBody() {
    document.body.dataset.fontSize = appState.settings.fontSize;
    document.body.dataset.theme = appState.settings.theme;
  }

  function showPage(pageId) {
    if (pageId !== "practicePage") {
      clearAutoNextTimer();
    }
    $$(".page").forEach((page) => page.classList.toggle("active", page.id === pageId));
    document.body.classList.toggle("practice-mode", pageId === "practicePage");
    document.body.classList.toggle("settings-return", pageId === "settingsPage" && settingsReturn === "practice");

    $$("#bottomNav .tab").forEach((button) => {
      const isMainTarget = MAIN_PAGES.has(pageId) ? button.dataset.page === pageId : button.dataset.page === "bankPage";
      button.classList.toggle("active", isMainTarget);
    });

    if (pageId === "bankPage") renderBankPage();
    if (pageId === "importPage") renderImportPage();
    if (pageId === "settingsPage") renderSettingsPage();
    if (pageId === "practicePage") renderPracticePage();
    if (pageId === "examConfigPage") renderExamConfigPage();
    if (pageId === "examResultPage") renderExamResultPage();
    if (pageId === "examReviewPage") renderExamReviewPage();
    if (pageId === "examHistoryPage") renderExamHistoryPage();
    if (pageId === "favoriteFoldersPage") renderFavoriteFoldersPage();
    if (pageId === "searchPage") renderSearchPage();

    if (pageId !== "practicePage") {
      window.scrollTo({top: 0, behavior: "smooth"});
    }
  }

  function renderAll() {
    renderHeaderStats();
    renderBankPage();
    renderImportPage();
    applySettingsToBody();
  }

  function createBank(name, questions = []) {
    const timestamp = now();
    const bank = normalizeBank({
      id: createId("bank"),
      name,
      questions,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    appState.banks.push(bank);
    appState.activeBankId = bank.id;
    saveState();
    return bank;
  }

  function handleQuickCreateBank() {
    const input = $("quickBankName");
    const name = input.value.trim();
    if (!name) {
      showToast("请先输入题库名称。");
      input.focus();
      return;
    }
    const bank = createBank(name);
    input.value = "";
    openBankDetail(bank.id);
    showToast("题库已创建。");
  }

  function renderBankPage() {
    renderHeaderStats();
    $("bankListView").classList.toggle("hidden", bankView !== "list");
    $("bankDetailView").classList.toggle("hidden", bankView !== "detail");
    if (bankView === "detail") {
      renderBankDetail();
    } else {
      renderBankList();
    }
  }

  function renderBankList() {
    const container = $("bankList");
    renderBankSearchBar();
    const keyword = bankSearchKeyword.trim().toLowerCase();
    const list = keyword
      ? appState.banks.filter((bank) => bank.name.toLowerCase().includes(keyword))
      : appState.banks;
    $("bankListSummary").textContent = keyword
      ? `${list.length} / ${appState.banks.length} 个题库`
      : `${appState.banks.length} 个题库`;

    if (!appState.banks.length) {
      container.innerHTML = `
        <div class="empty-state">
          还没有题库。可以先创建空题库，或到“导入导出”里导入 JSON。
        </div>
      `;
      return;
    }

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">没有找到匹配的题库。</div>`;
      return;
    }

    container.innerHTML = list.map((bank) => {
      const stats = getBankStats(bank);
      const active = bank.id === appState.activeBankId ? `<span class="pill">当前</span>` : "";
      return `
        <article class="bank-card" data-bank-id="${escapeAttribute(bank.id)}">
          <div class="bank-card-head">
            <div>
              <h3 class="bank-name">${escapeHtml(bank.name)}</h3>
              <p class="muted">更新于 ${formatDateTime(bank.updatedAt)}</p>
            </div>
            ${active}
          </div>
          <div class="mini-stats">
            <span>总题数 ${stats.total}</span>
            <span>错题数 ${stats.wrong}</span>
            <span>收藏数 ${stats.favorite}</span>
          </div>
          <div class="bank-card-actions">
            <button type="button" data-bank-action="open" data-bank-id="${escapeAttribute(bank.id)}">进入题库</button>
            <button class="secondary" type="button" data-bank-action="rename" data-bank-id="${escapeAttribute(bank.id)}">重命名</button>
          </div>
        </article>
      `;
    }).join("");
  }

  function renderBankSearchBar() {
    const bar = $("bankSearchBar");
    if (!bar) return;
    if (!bankSearchExpanded) {
      bar.innerHTML = `
        <button class="bank-search-icon" type="button" data-bank-search-action="toggle" aria-label="搜索题库">⌕</button>
        ${bankSearchKeyword ? `<span class="pill">筛选：${escapeHtml(bankSearchKeyword)}</span>` : ""}
      `;
      return;
    }
    bar.innerHTML = `
      <div class="bank-search-expanded">
        <input id="bankSearchInput" type="search" value="${escapeAttribute(bankSearchKeyword)}" placeholder="搜索题库名称" autocomplete="off" />
        <button class="secondary" type="button" data-bank-search-action="clear">清除</button>
        <button class="ghost" type="button" data-bank-search-action="close">收起</button>
      </div>
    `;
    $("bankSearchInput")?.focus();
  }

  function openBankDetail(bankId) {
    const bank = getBank(bankId);
    if (!bank) return;
    setActiveBank(bankId);
    detailBankId = bankId;
    bankView = "detail";
    showPage("bankPage");
  }

  function renderBankDetail() {
    const bank = getBank(detailBankId) || getActiveBank();
    if (!bank) {
      bankView = "list";
      renderBankPage();
      return;
    }
    detailBankId = bank.id;
    const stats = getBankStats(bank);
    const typeGroups = groupQuestionsByType(bank.questions);
    const recentRecords = appState.examRecords
      .filter((record) => record.bankId === bank.id)
      .slice(0, 3);

    $("bankDetailContent").innerHTML = `
      <div class="section-heading">
        <div>
          <p class="section-kicker">题库详情</p>
          <h2>${escapeHtml(bank.name)}</h2>
          <p class="muted">总题数 ${stats.total} · 错题数 ${stats.wrong} · 收藏数 ${stats.favorite}</p>
        </div>
        <div class="detail-head-actions">
          <button class="secondary" type="button" data-detail-action="rename-bank">重命名</button>
          <button class="secondary" type="button" data-detail-action="add-question">添加题目</button>
        </div>
      </div>

      <div class="detail-module-grid">
        <button class="module-card primary" type="button" data-detail-action="practice-sequential">
          <strong>顺序练习</strong>
          <small>按题库原始顺序刷题</small>
        </button>
        <button class="module-card" type="button" data-detail-action="practice-random">
          <strong>随机练习</strong>
          <small>打乱题目顺序练习</small>
        </button>
        <button class="module-card" type="button" data-detail-action="exam-config">
          <strong>模拟考试</strong>
          <small>按题型配置数量和分值</small>
        </button>
        <button class="module-card" type="button" data-detail-action="exam-history">
          <strong>历史考试情况</strong>
          <small>查看最近考试趋势和每次答题快照</small>
        </button>
        <button class="module-card" type="button" data-detail-action="search">
          <strong>搜索试题</strong>
          <small>按题干和选项关键词查找</small>
        </button>
        <button class="module-card" type="button" data-detail-action="wrong-book">
          <strong>错题本</strong>
          <small>当前题库中的错题，共 ${stats.wrong} 道</small>
        </button>
        <button class="module-card" type="button" data-detail-action="favorites">
          <strong>收藏夹</strong>
          <small>查看收藏夹列表，共 ${stats.favorite} 道收藏题</small>
        </button>
      </div>

      <div class="panel">
        <div class="section-heading compact">
          <div>
            <p class="section-kicker">分题型练习</p>
            <h2>按题型进入</h2>
          </div>
        </div>
        ${renderTypeChips(typeGroups)}
      </div>

      <div class="panel">
        <div class="section-heading compact">
          <div>
            <p class="section-kicker">最近考试</p>
            <h2>本题库考试记录</h2>
          </div>
        </div>
        ${recentRecords.length ? `
          <div class="record-list">
            ${recentRecords.map(renderRecordCard).join("")}
          </div>
        ` : `<div class="empty-state">还没有模拟考试记录。</div>`}
      </div>
    `;
  }

  function renderTypeChips(typeGroups) {
    const types = Object.keys(typeGroups);
    if (!types.length) return `<div class="empty-state">题库中还没有题目。</div>`;
    return `
      <div class="type-chip-row">
        ${types.map((type) => `
          <button class="type-chip" type="button" data-detail-action="type-practice" data-type="${escapeAttribute(type)}">
            ${escapeHtml(type)} · ${typeGroups[type].length} 题
          </button>
        `).join("")}
      </div>
    `;
  }

  function renderRecordCard(record) {
    return `
      <article class="record-card">
        <strong>${escapeHtml(record.bankName || "未知题库")}</strong>
        <p class="muted">${formatDateTime(record.submittedAt || record.examTime)} · 得分 ${formatScore(record.score)} / ${formatScore(record.totalScore)} · 正确率 ${record.accuracy}%</p>
      </article>
    `;
  }

  function groupQuestionsByType(questions) {
    return questions.reduce((groups, question) => {
      const type = question.type || "single";
      if (!groups[type]) groups[type] = [];
      groups[type].push(question);
      return groups;
    }, {});
  }

  function handleBankListClick(event) {
    const actionButton = event.target.closest("[data-bank-action]");
    if (actionButton?.dataset.bankAction === "rename") {
      renameBank(actionButton.dataset.bankId);
      return;
    }
    const button = actionButton?.dataset.bankAction === "open" ? actionButton : null;
    const card = event.target.closest(".bank-card");
    const bankId = button?.dataset.bankId || card?.dataset.bankId;
    if (bankId) openBankDetail(bankId);
  }

  function renameBank(bankId) {
    const bank = getBank(bankId);
    if (!bank) return;
    const nextName = prompt("请输入新的题库名称：", bank.name);
    if (nextName === null) return;
    const name = nextName.trim();
    if (!name) {
      showToast("题库名称不能为空。");
      return;
    }
    bank.name = name;
    bank.updatedAt = now();
    appState.examRecords.forEach((record) => {
      if (record.bankId === bank.id) record.bankName = name;
    });
    saveState();
    renderHeaderStats();
    renderBankPage();
    showToast("题库已重命名。");
  }

  function handleBankSearchClick(event) {
    const button = event.target.closest("[data-bank-search-action]");
    if (!button) return;
    const action = button.dataset.bankSearchAction;
    if (action === "toggle") {
      bankSearchExpanded = true;
      renderBankPage();
    }
    if (action === "clear") {
      bankSearchKeyword = "";
      bankSearchExpanded = true;
      renderBankPage();
    }
    if (action === "close") {
      bankSearchExpanded = false;
      renderBankPage();
    }
  }

  function handleBankSearchInput(event) {
    if (event.target.id !== "bankSearchInput") return;
    bankSearchKeyword = event.target.value;
    renderBankList();
  }

  function handleBankDetailClick(event) {
    const button = event.target.closest("[data-detail-action]");
    if (!button) return;
    const bank = getBank(detailBankId);
    if (!bank) return;
    const action = button.dataset.detailAction;

    if (action === "rename-bank") renameBank(bank.id);
    if (action === "add-question") openQuestionForm(bank.id, "");
    if (action === "practice-sequential") startPracticeSession(bank.id, "顺序练习", [...bank.questions], {modeKey: "sequential"});
    if (action === "practice-random") startPracticeSession(bank.id, "随机练习", shuffle([...bank.questions]), {modeKey: "random"});
    if (action === "wrong-book") startPracticeSession(bank.id, "错题本", bank.questions.filter((question) => question.isWrong), {modeKey: "wrong"});
    if (action === "favorites") {
      favoriteFoldersBankId = bank.id;
      showPage("favoriteFoldersPage");
    }
    if (action === "type-practice") {
      const type = button.dataset.type;
      startPracticeSession(bank.id, `${type} 练习`, bank.questions.filter((question) => question.type === type), {modeKey: `type:${type}`});
    }
    if (action === "exam-config") {
      examConfigBankId = bank.id;
      showPage("examConfigPage");
    }
    if (action === "exam-history") {
      examConfigBankId = bank.id;
      showPage("examHistoryPage");
    }
    if (action === "search") {
      searchBankId = bank.id;
      showPage("searchPage");
    }
  }

  function renderFavoriteFoldersPage() {
    const bank = getBank(favoriteFoldersBankId);
    const container = $("favoriteFoldersContent");
    if (!bank) {
      container.innerHTML = `<div class="empty-state">未找到题库。</div>`;
      return;
    }
    getDefaultFavoriteFolder(bank);
    syncQuestionFavoriteFlags(bank);
    const folders = bank.favoriteFolders || [];
    container.innerHTML = `
      <div class="section-heading">
        <div>
          <p class="section-kicker">收藏夹</p>
          <h2>${escapeHtml(bank.name)}</h2>
          <p class="muted">每个题库都有独立收藏夹，不会串到其他题库。</p>
        </div>
      </div>
      <div class="quick-create">
        <input id="favoriteFolderNameInput" type="text" placeholder="新收藏夹名称" />
        <button type="button" data-favorite-folder-action="create">新建收藏夹</button>
      </div>
      <div class="bank-card-list">
        ${folders.map((folder) => `
          <article class="bank-card" data-folder-id="${escapeAttribute(folder.id)}">
            <div class="bank-card-head">
              <div>
                <h3 class="bank-name">${escapeHtml(folder.name)}</h3>
                <p class="muted">收藏题数 ${folder.questionIds.length}</p>
              </div>
            </div>
            <button type="button" data-favorite-folder-action="practice" data-folder-id="${escapeAttribute(folder.id)}">进入收藏夹练习</button>
          </article>
        `).join("")}
      </div>
    `;
  }

  function handleFavoriteFoldersClick(event) {
    const button = event.target.closest("[data-favorite-folder-action]");
    if (!button) return;
    const bank = getBank(favoriteFoldersBankId);
    if (!bank) return;
    const action = button.dataset.favoriteFolderAction;
    if (action === "create") {
      const input = $("favoriteFolderNameInput");
      const folder = createFavoriteFolder(bank, input.value);
      if (!folder) {
        showToast("请输入收藏夹名称。");
        input.focus();
        return;
      }
      saveState();
      renderFavoriteFoldersPage();
      showToast("收藏夹已创建。");
    }
    if (action === "practice") {
      const folder = bank.favoriteFolders.find((item) => item.id === button.dataset.folderId);
      if (!folder) return;
      const questions = folder.questionIds
        .map((id) => bank.questions.find((question) => question.id === id))
        .filter(Boolean);
      startPracticeSession(bank.id, `收藏夹：${folder.name}`, questions, {modeKey: `favoriteFolder:${folder.id}`});
    }
  }

  function renderImportPage() {
    const target = $("importTargetBank");
    const appendRadio = $("importModeAppend");
    const currentMode = getImportMode();
    target.innerHTML = appState.banks.map((bank) => `
      <option value="${escapeAttribute(bank.id)}" ${bank.id === appState.activeBankId ? "selected" : ""}>${escapeHtml(bank.name)}</option>
    `).join("");
    appendRadio.disabled = appState.banks.length === 0;
    if (!appState.banks.length && currentMode === "append") {
      $("importModeNew").checked = true;
    }
  }

  function getImportMode() {
    return $("importModeAppend")?.checked ? "append" : "new";
  }

  function getImportTargetInfo() {
    const mode = getImportMode();
    const duplicateMode = $("duplicateMode").value;
    if (mode === "append") {
      const bankId = $("importTargetBank").value;
      const bank = getBank(bankId);
      if (!bank) throw new Error("请选择要追加导入的已有题库。");
      return {mode, duplicateMode, bank};
    }

    const name = $("importNewBankName").value.trim();
    if (!name) throw new Error("请输入新题库名称。");
    return {mode, duplicateMode, bank: null, name};
  }

  async function importJsonFile() {
    const file = $("jsonFileInput").files[0];
    if (!file) {
      showImportLog("请先选择 JSON 文件。", "error");
      return;
    }
    try {
      const text = await file.text();
      importQuestionText(text);
    } catch (error) {
      showImportLog(`读取文件失败：${error.message}`, "error");
    }
  }

  function importPaste() {
    const text = $("jsonPasteArea").value.trim();
    if (!text) {
      showImportLog("请先粘贴 JSON 内容。", "error");
      return;
    }
    importQuestionText(text);
  }

  function importQuestionText(text) {
    try {
      const targetInfo = getImportTargetInfo();
      const parsed = JSON.parse(text);
      if (parsed?.banks && Array.isArray(parsed.banks)) {
        showImportLog("检测到这是“全部题库备份”格式，请使用“恢复全部备份”入口。", "error");
        return;
      }
      const questions = extractQuestionsFromJson(parsed).map(normalizeQuestion).filter((question) => question.question);
      if (!questions.length) {
        showImportLog("没有找到可导入的题目。", "error");
        return;
      }
      const result = importQuestions(questions, targetInfo);
      showImportLog(
        `导入完成：新增 ${result.added} 题，跳过重复 ${result.skipped} 题，更新 ${result.updated} 题。目标题库：${result.bank.name}。`,
        "success"
      );
      renderAll();
    } catch (error) {
      showImportLog(`导入失败：${error.message}`, "error");
    }
  }

  function extractQuestionsFromJson(parsed) {
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.questions)) return parsed.questions;
    if (parsed?.question && parsed?.options) return [parsed];
    throw new Error("JSON 格式不正确，需要是题目数组、单题对象，或包含 questions 数组的对象。");
  }

  function importQuestions(questions, targetInfo) {
    const bank = targetInfo.mode === "new"
      ? createBank(targetInfo.name, [])
      : targetInfo.bank;
    const existingById = new Map(bank.questions.map((question, index) => [question.id, index]));
    const result = {added: 0, skipped: 0, updated: 0, bank};

    questions.forEach((question) => {
      const existingIndex = existingById.get(question.id);
      if (existingIndex !== undefined) {
        if (targetInfo.duplicateMode === "update") {
          const existing = bank.questions[existingIndex];
          bank.questions[existingIndex] = normalizeQuestion({
            ...existing,
            ...question,
            correctCount: question.correctCount || existing.correctCount,
            wrongCount: question.wrongCount || existing.wrongCount,
            isWrong: question.isWrong || existing.isWrong,
            isFavorite: question.isFavorite || existing.isFavorite,
            updatedAt: now()
          });
          result.updated += 1;
        } else {
          result.skipped += 1;
        }
      } else {
        const normalized = normalizeQuestion(question);
        bank.questions.push(normalized);
        existingById.set(normalized.id, bank.questions.length - 1);
        result.added += 1;
      }
    });

    bank.updatedAt = now();
    bank.favoriteFolders = normalizeFavoriteFolders(bank.favoriteFolders, bank.questions);
    syncQuestionFavoriteFlags(bank);
    appState.activeBankId = bank.id;
    saveState();
    return result;
  }

  function showImportLog(message, type = "info") {
    const log = $("importLog");
    log.textContent = message;
    log.className = `notice ${type}`;
    showToast(message);
  }

  function getCurrentBankForExport() {
    const bank = getActiveBank();
    if (!bank) {
      showToast("当前没有可导出的题库。");
      return null;
    }
    return bank;
  }

  function exportCurrentBank() {
    const bank = getCurrentBankForExport();
    if (!bank) return;
    downloadJson(bank.questions, `${safeFileName(bank.name)}.json`);
  }

  async function copyCurrentBank() {
    const bank = getCurrentBankForExport();
    if (!bank) return;
    const text = JSON.stringify(bank.questions, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      showToast("当前题库 JSON 已复制。");
    } catch (error) {
      $("jsonPasteArea").value = text;
      showToast("复制失败，已放到粘贴框中。");
      showPage("importPage");
    }
  }

  function exportFullBackup() {
    downloadJson(appState, `local-quiz-backup-${formatDateForFile(now())}.json`);
  }

  async function restoreFullBackup(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;

    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed?.banks || !Array.isArray(parsed.banks)) {
        showToast("备份文件格式不正确。");
        return;
      }
      const firstConfirm = confirm("恢复全部备份会覆盖当前所有题库、设置和考试记录。请确认你已经导出过当前备份。是否继续？");
      if (!firstConfirm) return;
      const secondConfirm = confirm("再次确认：此操作会覆盖当前本地数据，且无法撤销。现在恢复吗？");
      if (!secondConfirm) return;
      appState = normalizeState(parsed);
      saveState();
      bankView = "list";
      detailBankId = "";
      showPage("bankPage");
      showToast("全部备份已恢复。");
    } catch (error) {
      showToast(`恢复失败：${error.message}`);
    }
  }

  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: "application/json;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function safeFileName(name) {
    return String(name || "quiz-bank").replace(/[\\/:*?"<>|]/g, "_").slice(0, 80) || "quiz-bank";
  }

  function getPracticeSessionKey(bankId, modeKey) {
    return `${bankId}::${modeKey}`;
  }

  function isSavedPracticeComplete(saved) {
    return Boolean(saved?.questionIds?.length && saved.answers?.filter(Boolean).length >= saved.questionIds.length);
  }

  function restorePracticeSession(saved, bank, options = {}) {
    const pairs = saved.questionIds
      .map((id, index) => ({
        question: bank.questions.find((item) => item.id === id),
        answer: saved.answers?.[index] || null,
        optionOrder: saved.optionOrders?.[index] || null
      }))
      .filter((item) => item.question);
    const questions = pairs.map((item) => item.question);
    if (!questions.length) return false;
    practiceSession = {
      id: createId("session"),
      bankId: bank.id,
      title: saved.title || options.title || "练习",
      modeKey: saved.modeKey || options.modeKey,
      persistKey: getPracticeSessionKey(bank.id, saved.modeKey || options.modeKey),
      questions,
      index: Math.min(Math.max(0, Number(saved.currentIndex) || 0), questions.length - 1),
      answers: pairs.map((item) => item.answer),
      optionOrders: pairs.map((item) => {
        const order = item.optionOrder;
        return Array.isArray(order) && order.length ? order : [...OPTION_KEYS];
      }),
      isExam: false,
      scoreByType: {},
      startedAt: Number(saved.startedAt) || now(),
      resultRecord: null,
      examFavoriteQuestionIds: new Set()
    };
    savePracticeProgress();
    showPage("practicePage");
    return true;
  }

  function savePracticeProgress() {
    if (!practiceSession || practiceSession.isExam || !practiceSession.persistKey) return;
    appState.practiceSessions = appState.practiceSessions || {};
    appState.practiceSessions[practiceSession.persistKey] = {
      bankId: practiceSession.bankId,
      modeKey: practiceSession.modeKey,
      title: practiceSession.title,
      currentIndex: practiceSession.index,
      questionIds: practiceSession.questions.map((question) => question.id),
      answers: practiceSession.answers,
      optionOrders: practiceSession.optionOrders,
      startedAt: practiceSession.startedAt,
      updatedAt: now()
    };
    saveState();
  }

  function clearPracticeProgressByKey(key) {
    if (!appState.practiceSessions) appState.practiceSessions = {};
    delete appState.practiceSessions[key];
    saveState();
  }

  function startPracticeSession(bankId, title, questions, options = {}) {
    const bank = getBank(bankId);
    if (!bank) return;
    const list = (questions || []).filter(Boolean);
    if (!list.length) {
      showToast("当前入口下没有可练习的题目。");
      return;
    }

    const modeKey = options.modeKey || `custom:${title}`;
    const shouldPersist = !options.isExam && options.persist !== false;
    const persistKey = shouldPersist ? getPracticeSessionKey(bankId, modeKey) : "";
    const saved = persistKey ? appState.practiceSessions?.[persistKey] : null;
    if (saved && !isSavedPracticeComplete(saved)) {
      const continueLast = confirm("检测到这个入口有未完成的练习进度。\n\n确定：继续上次练习\n取消：重新开始");
      if (continueLast && restorePracticeSession(saved, bank, {modeKey, title})) return;
      clearPracticeProgressByKey(persistKey);
    }

    practiceSession = {
      id: createId("session"),
      bankId,
      title,
      modeKey,
      persistKey,
      questions: list,
      index: options.startIndex || 0,
      answers: Array(list.length).fill(null),
      optionOrders: list.map(() => appState.settings.shuffleOptions ? shuffle([...OPTION_KEYS]) : [...OPTION_KEYS]),
      isExam: Boolean(options.isExam),
      scoreByType: options.scoreByType || {},
      startedAt: now(),
      resultRecord: null,
      examFavoriteQuestionIds: new Set()
    };
    savePracticeProgress();
    showPage("practicePage");
  }

  function renderPracticePage() {
    const container = $("practiceContent");
    if (!practiceSession) {
      container.innerHTML = `
        <div class="practice-shell">
          <div class="practice-top">
            <button class="secondary" type="button" data-practice-action="back">返回</button>
            <div class="practice-title"><strong>暂无练习</strong><small>请先选择题库入口</small></div>
            <button class="secondary" type="button" data-practice-action="settings">设置</button>
          </div>
          <div class="practice-body"><div class="empty-state">暂无练习会话。</div></div>
        </div>
      `;
      return;
    }

    const question = getCurrentPracticeQuestion();
    const bank = getBank(practiceSession.bankId);
    const answered = practiceSession.answers[practiceSession.index];
    const answerVisible = Boolean(answered);
    const progress = ((practiceSession.index + 1) / practiceSession.questions.length) * 100;
    const order = practiceSession.optionOrders[practiceSession.index] || OPTION_KEYS;
    const correctText = formatAnswer(question);
    const answeredCount = practiceSession.answers.filter(Boolean).length;

    container.innerHTML = `
      <div class="practice-shell">
        <div class="practice-top">
          <button class="secondary" type="button" data-practice-action="back">返回上一级</button>
          <div class="practice-title">
            <strong>${escapeHtml(practiceSession.title)}</strong>
            <small>${escapeHtml(bank?.name || "未知题库")}</small>
          </div>
          <button class="secondary" type="button" data-practice-action="settings">设置</button>
        </div>

        <div class="practice-body">
          <article class="practice-card ${practiceEnterClass}">
            <div class="practice-meta">
              <span class="pill">题型：${escapeHtml(question.type || "single")}</span>
              <span class="pill">第 ${practiceSession.index + 1} / ${practiceSession.questions.length} 题</span>
              <span class="pill">已答 ${answeredCount} / ${practiceSession.questions.length}</span>
              ${practiceSession.isExam ? `<span class="pill">模拟考试</span>` : ""}
            </div>
            <div class="progress-track" aria-hidden="true"><span style="width:${progress}%"></span></div>
            <div class="question-text">${escapeHtml(question.question || "未填写题干")}</div>
            <div class="option-list">
              ${order.map((letter) => renderPracticeOption(question, letter, answered)).join("")}
            </div>
            ${answerVisible ? renderAnswerPanel(question, answered, correctText) : ""}
          </article>
        </div>

        <div class="practice-actions">
          <div class="practice-actions-inner ${practiceSession.isExam ? "has-submit" : ""}">
            <button class="ghost nav-hot-button nav-prev" type="button" data-practice-action="prev">← 上一题</button>
            <div class="practice-secondary-actions">
              <button class="secondary" type="button" data-practice-action="favorite">${question.isFavorite ? "已收藏" : "收藏"}</button>
              <button class="secondary" type="button" data-practice-action="card">答题卡</button>
              ${practiceSession.isExam ? `<button class="danger" type="button" data-practice-action="submit-exam">交卷</button>` : ""}
            </div>
            <button class="nav-hot-button nav-next" type="button" data-practice-action="next">下一题 →</button>
          </div>
        </div>
      </div>
    `;
    if (practiceEnterClass) {
      const card = container.querySelector(".practice-card");
      card?.addEventListener("animationend", () => {
        card.classList.remove(practiceEnterClass);
        practiceEnterClass = "";
      }, {once: true});
    }
  }

  function renderPracticeOption(question, letter, answered) {
    const selected = answered?.choice === letter;
    const isCorrectAnswer = answered && question.answer === letter;
    const isWrongChoice = answered && selected && question.answer && question.answer !== letter;
    const classes = [
      "option-btn",
      isCorrectAnswer ? "correct" : "",
      isWrongChoice ? "wrong" : ""
    ].filter(Boolean).join(" ");
    return `
      <button class="${classes}" type="button" data-choice="${letter}" ${answered ? "disabled" : ""}>
        <span class="option-letter">${letter}</span>
        <span>${escapeHtml(question.options?.[letter] || "未填写该选项")}</span>
      </button>
    `;
  }

  function renderAnswerPanel(question, answered, correctText) {
    if (!question.answer) {
      return `
        <div class="answer-panel warn">
          这道题还没有设置正确答案。可在题库中编辑补充。
        </div>
      `;
    }
    const resultClass = answered.isCorrect ? "good" : "bad";
    return `
      <div class="answer-panel ${resultClass}">
        <strong>${answered.isCorrect ? "回答正确" : "回答错误"}</strong><br />
        正确答案：${escapeHtml(correctText)}
        ${question.explanation ? `<div class="muted">解析：${escapeHtml(question.explanation)}</div>` : ""}
      </div>
    `;
  }

  function getCurrentPracticeQuestion() {
    return practiceSession.questions[practiceSession.index];
  }

  function handlePracticeClick(event) {
    const choiceButton = event.target.closest("[data-choice]");
    if (choiceButton) {
      answerCurrentQuestion(choiceButton.dataset.choice);
      return;
    }

    const button = event.target.closest("[data-practice-action]");
    if (!button) return;
    const action = button.dataset.practiceAction;
    if (action === "back") backFromPractice();
    if (action === "settings") openSettingsFromPractice();
    if (action === "prev") movePractice(-1);
    if (action === "next") movePractice(1);
    if (action === "favorite") toggleCurrentFavorite();
    if (action === "card") openAnswerCard();
    if (action === "submit-exam") submitExam();
  }

  function shouldIgnoreSwipeTarget(target) {
    return Boolean(target.closest("button, input, select, textarea, label, .option-btn, .modal-card"));
  }

  function handleSwipeStart(event) {
    if (!practiceSession || event.touches.length !== 1 || shouldIgnoreSwipeTarget(event.target)) {
      swipeStart = null;
      return;
    }
    const touch = event.touches[0];
    swipeStart = {
      x: touch.clientX,
      y: touch.clientY,
      time: now()
    };
  }

  function handleSwipeEnd(event) {
    if (!practiceSession || !swipeStart || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipeStart.x;
    const dy = touch.clientY - swipeStart.y;
    const elapsed = now() - swipeStart.time;
    swipeStart = null;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (elapsed > 700 || absX < 72 || absX < absY * 1.45) return;
    movePractice(dx < 0 ? 1 : -1);
  }

  function answerCurrentQuestion(choice) {
    if (!practiceSession) return;
    const question = getCurrentPracticeQuestion();
    if (practiceSession.answers[practiceSession.index]) return;
    const isCorrect = Boolean(question.answer && question.answer === choice);
    practiceSession.answers[practiceSession.index] = {choice, isCorrect, answeredAt: now()};

    if (question.answer) {
      if (isCorrect) {
        question.correctCount = toNonNegativeNumber(question.correctCount) + 1;
      } else {
        question.wrongCount = toNonNegativeNumber(question.wrongCount) + 1;
        question.isWrong = true;
      }
      question.updatedAt = now();
      const bank = getBank(practiceSession.bankId);
      if (bank) bank.updatedAt = now();
      saveState();
    }

    savePracticeProgress();
    renderHeaderStats();
    renderPracticePage();
    playAnswerSound(isCorrect);

    if (!question.answer) return;
    if (isCorrect) {
      if (practiceSession.index >= practiceSession.questions.length - 1) {
        showToast("当前是最后一题。");
        return;
      }
      const delayMs = Math.max(50, Number(appState.settings.autoNextDelay) * 1000);
      autoNextTimer = setTimeout(() => movePractice(1, {fromAuto: true}), delayMs);
    }
  }

  function movePractice(delta, options = {}) {
    if (!practiceSession) return;
    clearAutoNextTimer();
    if (practiceAnimating) return;
    const nextIndex = practiceSession.index + delta;
    if (nextIndex < 0) {
      showToast("当前是第一题。");
      return;
    }
    if (nextIndex >= practiceSession.questions.length) {
      showToast(options.fromAuto ? "当前是最后一题。" : "当前是最后一题，不能继续下一题。");
      return;
    }
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const shouldAnimate = !reducedMotion && options.animate !== false;
    const direction = delta > 0 ? "next" : "prev";

    if (!shouldAnimate) {
      practiceSession.index = nextIndex;
      savePracticeProgress();
      renderPracticePage();
      return;
    }

    const currentCard = $("practiceContent")?.querySelector(".practice-card");
    practiceAnimating = true;
    currentCard?.classList.add(direction === "next" ? "slide-out-left" : "slide-out-right");
    window.setTimeout(() => {
      practiceSession.index = nextIndex;
      savePracticeProgress();
      practiceEnterClass = direction === "next" ? "slide-in-right" : "slide-in-left";
      renderPracticePage();
      window.setTimeout(() => {
        practiceAnimating = false;
      }, 230);
    }, 110);
  }

  function backFromPractice() {
    clearAutoNextTimer();
    const bank = getBank(practiceSession?.bankId);
    if (bank) {
      detailBankId = bank.id;
      bankView = "detail";
      showPage("bankPage");
    } else {
      bankView = "list";
      showPage("bankPage");
    }
  }

  function openSettingsFromPractice() {
    clearAutoNextTimer();
    settingsReturn = "practice";
    showPage("settingsPage");
  }

  function toggleCurrentFavorite() {
    if (!practiceSession) return;
    const question = getCurrentPracticeQuestion();
    const bank = getBank(practiceSession.bankId);
    if (!bank) return;
    if (!question.isFavorite) {
      addQuestionToFavoriteFolder(bank, question.id, getDefaultFavoriteFolder(bank).id);
      question.updatedAt = now();
      if (practiceSession.isExam) practiceSession.examFavoriteQuestionIds.add(question.id);
      saveState();
      savePracticeProgress();
      showToast("已收藏到默认收藏夹。");
    }
    activeFavoriteQuestion = {bankId: bank.id, questionId: question.id};
    renderHeaderStats();
    renderPracticePage();
    openFavoriteFolderModal();
  }

  function openFavoriteFolderModal() {
    const bank = getBank(activeFavoriteQuestion?.bankId);
    const question = bank?.questions.find((item) => item.id === activeFavoriteQuestion?.questionId);
    if (!bank || !question) return;
    getDefaultFavoriteFolder(bank);
    const folderIds = getQuestionFavoriteFolderIds(bank, question.id);
    $("favoriteFolderHint").textContent = question.isFavorite
      ? "这道题已收藏。可以保存到其他收藏夹，或取消本题收藏。"
      : "选择收藏夹后保存。";
    $("favoriteFolderSelect").innerHTML = bank.favoriteFolders.map((folder) => `
      <option value="${escapeAttribute(folder.id)}" ${folderIds.includes(folder.id) ? "selected" : ""}>
        ${escapeHtml(folder.name)}（${folder.questionIds.length}）
      </option>
    `).join("");
    $("newFavoriteFolderName").value = "";
    $("favoriteFolderOverlay").classList.remove("hidden");
  }

  function closeFavoriteFolderModal() {
    $("favoriteFolderOverlay").classList.add("hidden");
  }

  function saveFavoriteFolderSelection() {
    const bank = getBank(activeFavoriteQuestion?.bankId);
    const question = bank?.questions.find((item) => item.id === activeFavoriteQuestion?.questionId);
    if (!bank || !question) return;
    const newName = $("newFavoriteFolderName").value.trim();
    const folder = newName ? createFavoriteFolder(bank, newName) : bank.favoriteFolders.find((item) => item.id === $("favoriteFolderSelect").value);
    if (!folder) return;
    addQuestionToFavoriteFolder(bank, question.id, folder.id);
    question.updatedAt = now();
    if (practiceSession?.isExam && practiceSession.bankId === bank.id) {
      practiceSession.examFavoriteQuestionIds.add(question.id);
    }
    saveState();
    savePracticeProgress();
    renderHeaderStats();
    renderPracticePage();
    closeFavoriteFolderModal();
    showToast(`已收藏到“${folder.name}”。`);
  }

  function removeCurrentFavorite() {
    const bank = getBank(activeFavoriteQuestion?.bankId);
    const question = bank?.questions.find((item) => item.id === activeFavoriteQuestion?.questionId);
    if (!bank || !question) return;
    removeQuestionFromFavoriteFolders(bank, question.id);
    question.updatedAt = now();
    saveState();
    savePracticeProgress();
    renderHeaderStats();
    renderPracticePage();
    closeFavoriteFolderModal();
    showToast("已取消本题收藏。");
  }

  function clearAutoNextTimer() {
    if (autoNextTimer) {
      clearTimeout(autoNextTimer);
      autoNextTimer = null;
    }
  }

  function openAnswerCard() {
    if (!practiceSession) return;
    renderAnswerCard();
    $("answerCardOverlay").classList.remove("hidden");
  }

  function renderAnswerCard() {
    const answeredCount = practiceSession.answers.filter(Boolean).length;
    $("answerCardTitle").textContent = practiceSession.title;
    $("answerCardSummary").textContent = `已答 ${answeredCount} / ${practiceSession.questions.length} 题`;
    $("answerCardGrid").innerHTML = practiceSession.questions.map((question, index) => {
      const answer = practiceSession.answers[index];
      const classes = [
        "answer-card-btn",
        index === practiceSession.index ? "current" : "",
        answer?.isCorrect ? "correct" : "",
        answer && !answer.isCorrect ? "wrong" : ""
      ].filter(Boolean).join(" ");
      return `<button class="${classes}" type="button" data-jump-index="${index}">${index + 1}</button>`;
    }).join("");
  }

  function closeAnswerCard() {
    $("answerCardOverlay").classList.add("hidden");
  }

  function handleAnswerCardClick(event) {
    const jump = event.target.closest("[data-jump-index]");
    if (jump && practiceSession) {
      practiceSession.index = Number(jump.dataset.jumpIndex);
      closeAnswerCard();
      renderPracticePage();
      return;
    }
    if (event.target.id === "answerCardOverlay") closeAnswerCard();
  }

  function renderSettingsPage() {
    $("autoNextDelay").value = String(appState.settings.autoNextDelay);
    $("soundEnabled").checked = appState.settings.soundEnabled;
    $("soundVolume").value = appState.settings.soundVolume;
    $("soundStyle").value = appState.settings.soundStyle;
    $("themeSelect").value = appState.settings.theme;
    $("fontSize").value = appState.settings.fontSize;
    $("shuffleOptions").checked = appState.settings.shuffleOptions;
    $("settingsReturnBtn").classList.toggle("hidden", settingsReturn !== "practice");
  }

  function saveSettingsFromForm() {
    appState.settings = normalizeSettings({
      autoNextDelay: Number($("autoNextDelay").value),
      soundEnabled: $("soundEnabled").checked,
      soundVolume: $("soundVolume").value,
      soundStyle: $("soundStyle").value,
      theme: $("themeSelect").value,
      fontSize: $("fontSize").value,
      shuffleOptions: $("shuffleOptions").checked
    });
    saveState();
    applySettingsToBody();
    showToast("设置已保存。");
  }

  function returnFromSettings() {
    saveSettingsFromForm();
    if (settingsReturn === "practice" && practiceSession) {
      settingsReturn = "";
      showPage("practicePage");
    } else {
      settingsReturn = "";
      showPage("bankPage");
    }
  }

  function clearAllPracticeProgress() {
    const firstConfirm = confirm("清空练习进度会删除所有题库的未完成练习会话、答题卡临时状态，并重置题目的 correctCount / wrongCount / isWrong。不会删除题库、收藏夹、收藏状态、考试记录和设置。是否继续？");
    if (!firstConfirm) return;
    const secondConfirm = confirm("再次确认：此操作不能撤销。确定清空练习进度吗？");
    if (!secondConfirm) return;

    appState.practiceSessions = {};
    appState.banks.forEach((bank) => {
      bank.questions.forEach((question) => {
        question.correctCount = 0;
        question.wrongCount = 0;
        question.isWrong = false;
        question.updatedAt = now();
      });
      syncQuestionFavoriteFlags(bank);
      bank.updatedAt = now();
    });
    practiceSession = null;
    saveState();
    renderHeaderStats();
    showToast("练习进度和练习统计已清空，题库、收藏夹、考试记录和设置未删除。");
  }

  function playAnswerSound(isCorrect) {
    if (!appState.settings.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      audioContext = audioContext || new AudioCtx();
      if (audioContext.state === "suspended") {
        audioContext.resume().catch(() => {});
      }
      const nowTime = audioContext.currentTime;
      const volume = {low: 0.1, medium: 0.18, high: 0.26}[appState.settings.soundVolume] || 0.18;
      const style = getSoundStylePattern(appState.settings.soundStyle, isCorrect);
      const gain = audioContext.createGain();
      const osc = audioContext.createOscillator();
      const secondOsc = audioContext.createOscillator();
      osc.type = style.type;
      secondOsc.type = style.secondType;
      osc.frequency.setValueAtTime(style.start, nowTime);
      secondOsc.frequency.setValueAtTime(style.secondStart, nowTime);
      osc.frequency.exponentialRampToValueAtTime(style.end, nowTime + style.duration * 0.58);
      secondOsc.frequency.exponentialRampToValueAtTime(style.secondEnd, nowTime + style.duration * 0.72);
      gain.gain.setValueAtTime(0.0001, nowTime);
      gain.gain.exponentialRampToValueAtTime(volume, nowTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, nowTime + style.duration);
      osc.connect(gain);
      secondOsc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start(nowTime);
      secondOsc.start(nowTime + style.offset);
      osc.stop(nowTime + style.duration + 0.02);
      secondOsc.stop(nowTime + style.duration + 0.03);
    } catch (error) {
      // Audio is optional; browser policies may block it.
    }
  }

  function getSoundStylePattern(style, isCorrect) {
    const patterns = {
      crisp: isCorrect
        ? {type: "sine", secondType: "triangle", start: 740, end: 988, secondStart: 988, secondEnd: 1318, duration: 0.24, offset: 0.045}
        : {type: "sine", secondType: "sine", start: 260, end: 180, secondStart: 196, secondEnd: 150, duration: 0.28, offset: 0.025},
      soft: isCorrect
        ? {type: "sine", secondType: "sine", start: 520, end: 700, secondStart: 660, secondEnd: 880, duration: 0.3, offset: 0.055}
        : {type: "sine", secondType: "sine", start: 230, end: 190, secondStart: 174, secondEnd: 146, duration: 0.32, offset: 0.035},
      electronic: isCorrect
        ? {type: "square", secondType: "triangle", start: 880, end: 1320, secondStart: 660, secondEnd: 990, duration: 0.18, offset: 0.035}
        : {type: "sawtooth", secondType: "square", start: 300, end: 210, secondStart: 240, secondEnd: 160, duration: 0.22, offset: 0.02},
      upbeat: isCorrect
        ? {type: "triangle", secondType: "triangle", start: 660, end: 1046, secondStart: 880, secondEnd: 1396, duration: 0.26, offset: 0.06}
        : {type: "triangle", secondType: "sine", start: 260, end: 220, secondStart: 196, secondEnd: 174, duration: 0.25, offset: 0.035},
      minimal: isCorrect
        ? {type: "sine", secondType: "sine", start: 720, end: 720, secondStart: 960, secondEnd: 960, duration: 0.16, offset: 0.04}
        : {type: "sine", secondType: "sine", start: 220, end: 220, secondStart: 180, secondEnd: 180, duration: 0.18, offset: 0.03}
    };
    return patterns[style] || patterns.crisp;
  }

  function renderExamConfigPage() {
    const bank = getBank(examConfigBankId);
    const container = $("examConfigContent");
    if (!bank) {
      container.innerHTML = `<div class="empty-state">未找到题库。</div>`;
      return;
    }
    const groups = groupQuestionsByType(bank.questions);
    const types = Object.keys(groups);
    container.innerHTML = `
      <div class="section-heading">
        <div>
          <p class="section-kicker">模拟考试</p>
          <h2>${escapeHtml(bank.name)}</h2>
          <p class="muted">选择每个题型抽取的题数，以及每道题分值。</p>
        </div>
      </div>
      ${types.length ? `
        <div class="exam-type-grid">
          ${types.map((type) => `
            <div class="exam-row" data-exam-type="${escapeAttribute(type)}">
              <div>
                <strong>${escapeHtml(type)}</strong>
                <p class="muted">可用 ${groups[type].length} 题</p>
              </div>
              <label>数量
                <input type="number" min="0" max="${groups[type].length}" value="${Math.min(10, groups[type].length)}" data-exam-count />
              </label>
              <label>每题分值
                <input type="number" min="0" step="0.5" value="1" data-exam-score />
              </label>
            </div>
          `).join("")}
        </div>
        <div class="button-row">
          <button id="startExamBtn" type="button">开始考试</button>
        </div>
      ` : `<div class="empty-state">当前题库还没有题目，无法开始考试。</div>`}
    `;
  }

  function startExamFromConfig() {
    const bank = getBank(examConfigBankId);
    if (!bank) return;
    const groups = groupQuestionsByType(bank.questions);
    const rows = $$("[data-exam-type]", $("examConfigContent"));
    const selected = [];
    const scoreByType = {};

    rows.forEach((row) => {
      const type = row.dataset.examType;
      const count = Math.max(0, Math.min(groups[type]?.length || 0, Number(row.querySelector("[data-exam-count]").value) || 0));
      const score = Math.max(0, Number(row.querySelector("[data-exam-score]").value) || 0);
      if (count > 0) {
        selected.push(...shuffle([...groups[type]]).slice(0, count));
        scoreByType[type] = score;
      }
    });

    if (!selected.length) {
      showToast("请至少选择 1 道题。");
      return;
    }
    startPracticeSession(bank.id, "模拟考试", shuffle(selected), {isExam: true, scoreByType});
  }

  function submitExam() {
    if (!practiceSession?.isExam) return;
    const unanswered = practiceSession.answers.filter((answer) => !answer).length;
    const confirmed = confirm(`交卷前请检查是否有遗漏。当前未答题数量：${unanswered}。确认交卷吗？`);
    if (!confirmed) return;

    const bank = getBank(practiceSession.bankId);
    const questionSnapshots = practiceSession.questions.map((question, index) => {
      const answer = practiceSession.answers[index];
      const score = Number(practiceSession.scoreByType[question.type] ?? 1);
      const favoriteFolderIds = bank ? getQuestionFavoriteFolderIds(bank, question.id) : [];
      return {
        questionNumber: index + 1,
        questionId: question.id,
        type: question.type,
        question: question.question,
        options: {...(question.options || {})},
        answer: question.answer,
        userAnswer: answer?.choice || "",
        isCorrect: Boolean(answer?.isCorrect),
        isUnanswered: !answer?.choice,
        score: answer?.isCorrect ? score : 0,
        maxScore: score,
        wasFavoritedInThisExam: practiceSession.examFavoriteQuestionIds?.has(question.id) || false,
        favoriteFolderIds
      };
    });
    const totalScore = questionSnapshots.reduce((sum, item) => sum + item.maxScore, 0);
    const score = questionSnapshots.reduce((sum, item) => sum + item.score, 0);
    const correctCount = questionSnapshots.filter((item) => item.isCorrect).length;
    const wrongCount = questionSnapshots.filter((item) => !item.isUnanswered && !item.isCorrect).length;
    const unansweredCount = questionSnapshots.filter((item) => item.isUnanswered).length;
    const accuracy = questionSnapshots.length ? Math.round((correctCount / questionSnapshots.length) * 1000) / 10 : 0;

    const record = {
      id: createId("exam"),
      startedAt: practiceSession.startedAt,
      submittedAt: now(),
      examTime: now(),
      bankId: bank?.id || "",
      bankName: bank?.name || "",
      totalScore,
      score,
      accuracy,
      correctCount,
      wrongCount,
      unansweredCount,
      questionSnapshots
    };
    appState.examRecords.unshift(record);
    saveState();
    practiceSession.resultRecord = record;
    showPage("examResultPage");
  }

  function renderExamResultPage() {
    const record = practiceSession?.resultRecord || appState.examRecords[0];
    const container = $("examResultContent");
    if (!record) {
      container.innerHTML = `<div class="empty-state">暂无考试结果。</div>`;
      return;
    }
    container.innerHTML = `
      <div class="section-heading">
        <div>
          <p class="section-kicker">考试结果</p>
          <h2>${escapeHtml(record.bankName || "模拟考试")}</h2>
          <p class="muted">${formatDateTime(record.examTime)}</p>
        </div>
      </div>
      <div class="result-stats">
        <div class="result-stat"><span>总分</span><strong>${formatScore(record.totalScore)}</strong></div>
        <div class="result-stat"><span>得分</span><strong>${formatScore(record.score)}</strong></div>
        <div class="result-stat"><span>正确率</span><strong>${record.accuracy}%</strong></div>
        <div class="result-stat"><span>答对</span><strong>${record.correctCount}</strong></div>
        <div class="result-stat"><span>答错</span><strong>${record.wrongCount}</strong></div>
        <div class="result-stat"><span>未答</span><strong>${record.unansweredCount}</strong></div>
      </div>
      ${renderExamResultChart(record)}
      <div class="button-row">
        <button id="backToDetailFromResultBtn" type="button">返回题库详情</button>
        <button id="reviewExamFromResultBtn" class="secondary" type="button">查看本次答题情况</button>
      </div>
    `;
  }

  function renderExamResultChart(record) {
    const total = Math.max(1, record.correctCount + record.wrongCount + record.unansweredCount);
    const correctDeg = (record.correctCount / total) * 360;
    const wrongDeg = (record.wrongCount / total) * 360;
    const gradient = `conic-gradient(var(--good) 0 ${correctDeg}deg, var(--bad) ${correctDeg}deg ${correctDeg + wrongDeg}deg, #cfd7e6 ${correctDeg + wrongDeg}deg 360deg)`;
    return `
      <div class="score-visual">
        <div class="score-donut" style="background:${gradient}">
          <span>${record.accuracy}%</span>
        </div>
        <div class="score-legend">
          <span><i class="legend-good"></i>正确 ${record.correctCount}</span>
          <span><i class="legend-bad"></i>错误 ${record.wrongCount}</span>
          <span><i class="legend-empty"></i>未答 ${record.unansweredCount}</span>
        </div>
      </div>
    `;
  }

  function getExamRecord(recordId) {
    return appState.examRecords.find((record) => record.id === recordId) || null;
  }

  function openExamReview(recordId, returnPage = "result") {
    const record = getExamRecord(recordId);
    if (!record) {
      showToast("未找到考试记录。");
      return;
    }
    examReviewRecordId = recordId;
    examReviewReturnPage = returnPage;
    examReviewTab = "all";
    showPage("examReviewPage");
  }

  function renderExamReviewPage() {
    const record = getExamRecord(examReviewRecordId);
    const container = $("examReviewContent");
    if (!record) {
      container.innerHTML = `<div class="empty-state">未找到考试记录。</div>`;
      return;
    }
    const snapshots = getFilteredExamSnapshots(record, examReviewTab);
    container.innerHTML = `
      <button class="text-back" type="button" data-review-action="back">← 返回</button>
      <div class="section-heading">
        <div>
          <p class="section-kicker">考试复盘</p>
          <h2>${escapeHtml(record.bankName || "模拟考试")}</h2>
          <p class="muted">${formatDateTime(record.submittedAt)} · 得分 ${formatScore(record.score)} / ${formatScore(record.totalScore)}</p>
        </div>
      </div>
      <div class="review-tabs">
        <button class="${examReviewTab === "all" ? "active" : ""}" type="button" data-review-tab="all">全部题</button>
        <button class="${examReviewTab === "wrong" ? "active" : ""}" type="button" data-review-tab="wrong">答错题</button>
        <button class="${examReviewTab === "favorite" ? "active" : ""}" type="button" data-review-tab="favorite">本次收藏</button>
      </div>
      <div class="review-list">
        ${snapshots.length ? snapshots.map((snapshot, index) => renderExamSnapshotCard(snapshot, index)).join("") : `<div class="empty-state">这个分类下没有题目。</div>`}
      </div>
    `;
  }

  function getFilteredExamSnapshots(record, tab) {
    const list = record.questionSnapshots || [];
    if (tab === "wrong") return list.filter((item) => item.isUnanswered || !item.isCorrect);
    if (tab === "favorite") return list.filter((item) => item.wasFavoritedInThisExam);
    return list;
  }

  function renderExamSnapshotCard(snapshot, index) {
    const status = snapshot.isUnanswered ? "未答" : snapshot.isCorrect ? "答对" : "答错";
    const statusClass = snapshot.isUnanswered ? "empty" : snapshot.isCorrect ? "good" : "bad";
    return `
      <article class="review-card">
        <div class="search-item-head">
          <span class="pill">第 ${snapshot.questionNumber || index + 1} 题 · ${escapeHtml(snapshot.type || "single")}</span>
          <span class="answer-state ${statusClass}">${status}</span>
        </div>
        <div class="search-question">${escapeHtml(snapshot.question || "未填写题干")}</div>
        <div class="review-options">
          ${OPTION_KEYS.map((letter) => `<div class="${snapshot.answer === letter ? "correct-option" : ""}">${letter}. ${escapeHtml(snapshot.options?.[letter] || "")}</div>`).join("")}
        </div>
        <div class="mini-stats">
          <span>用户答案：${escapeHtml(snapshot.userAnswer || "未答")}</span>
          <span>正确答案：${escapeHtml(snapshot.answer || "未设置")}</span>
          <span>${snapshot.wasFavoritedInThisExam ? "本次收藏" : snapshot.favoriteFolderIds?.length ? "已收藏" : "未收藏"}</span>
        </div>
      </article>
    `;
  }

  function renderExamHistoryPage() {
    const bank = getBank(examConfigBankId);
    const records = appState.examRecords.filter((record) => !bank || record.bankId === bank.id);
    const recent = records.slice(0, 10);
    $("examHistoryContent").innerHTML = `
      <div class="section-heading">
        <div>
          <p class="section-kicker">历史考试情况</p>
          <h2>${escapeHtml(bank?.name || "全部题库")}</h2>
          <p class="muted">最近十次展示得分比例，下方可进入每次考试复盘。</p>
        </div>
      </div>
      ${recent.length ? renderHistoryChart(recent) : `<div class="empty-state">还没有考试记录。</div>`}
      <div class="record-list history-record-list">
        ${records.map((record) => `
          <button class="record-card history-record" type="button" data-history-record-id="${escapeAttribute(record.id)}">
            <strong>${escapeHtml(record.bankName || "未知题库")}</strong>
            <p class="muted">${formatDateTime(record.submittedAt)} · 得分 ${formatScore(record.score)} / ${formatScore(record.totalScore)} · 正确率 ${record.accuracy}% · 答对 ${record.correctCount} / 答错 ${record.wrongCount} / 未答 ${record.unansweredCount}</p>
          </button>
        `).join("")}
      </div>
    `;
  }

  function renderHistoryChart(records) {
    return `
      <div class="history-chart">
        ${records.map((record) => {
          const percent = record.totalScore ? Math.max(4, Math.round((record.score / record.totalScore) * 100)) : 4;
          return `
            <div class="history-bar-wrap">
              <div class="history-bar" style="height:${percent}%"></div>
              <span>${formatScore(record.score)}</span>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function renderSearchPage() {
    const bank = getBank(searchBankId);
    const container = $("searchContent");
    if (!bank) {
      container.innerHTML = `<div class="empty-state">未找到题库。</div>`;
      return;
    }
    container.innerHTML = `
      <div class="section-heading">
        <div>
          <p class="section-kicker">搜索试题</p>
          <h2>${escapeHtml(bank.name)}</h2>
        </div>
      </div>
      <label for="searchKeyword">关键词</label>
      <input id="searchKeyword" type="search" placeholder="搜索题干或选项" autocomplete="off" />
      <div id="searchResultSummary" class="muted"></div>
      <div id="searchResults" class="search-results"></div>
    `;
    renderSearchResults();
  }

  function renderSearchResults() {
    const bank = getBank(searchBankId);
    if (!bank || !$("searchResults")) return;
    const keyword = ($("searchKeyword")?.value || "").trim().toLowerCase();
    const results = keyword
      ? bank.questions.filter((question) => searchableQuestionText(question).includes(keyword))
      : bank.questions.slice(0, 30);
    $("searchResultSummary").textContent = keyword
      ? `找到 ${results.length} 道匹配题目`
      : `默认显示前 ${results.length} 道题，输入关键词可精确搜索`;
    $("searchResults").innerHTML = results.length
      ? results.map((question) => renderSearchItem(bank, question, results)).join("")
      : `<div class="empty-state">没有找到匹配题目。</div>`;
  }

  function renderSearchItem(bank, question) {
    const index = bank.questions.findIndex((item) => item.id === question.id);
    return `
      <article class="search-item">
        <div class="search-item-head">
          <span class="pill">${escapeHtml(question.type || "single")}</span>
          <div class="mini-stats">
            <span>${question.isFavorite ? "已收藏" : "未收藏"}</span>
            <span>${question.isWrong ? "错题" : "非错题"}</span>
          </div>
        </div>
        <div class="search-question">${escapeHtml(question.question || "未填写题干")}</div>
        <div class="muted">答案：${escapeHtml(formatAnswer(question))}</div>
        <div class="button-row">
          <button type="button" data-search-action="practice" data-index="${index}">进入刷题/查看</button>
          <button class="secondary" type="button" data-search-action="edit" data-question-id="${escapeAttribute(question.id)}">编辑</button>
        </div>
      </article>
    `;
  }

  function searchableQuestionText(question) {
    return [
      question.question,
      question.answer,
      question.explanation,
      ...Object.values(question.options || {})
    ].join(" ").toLowerCase();
  }

  function handleSearchClick(event) {
    const button = event.target.closest("[data-search-action]");
    if (!button) return;
    const bank = getBank(searchBankId);
    if (!bank) return;
    if (button.dataset.searchAction === "practice") {
      const index = Number(button.dataset.index);
      startPracticeSession(bank.id, "搜索结果", bank.questions, {startIndex: Number.isFinite(index) ? index : 0, persist: false});
    }
    if (button.dataset.searchAction === "edit") {
      openQuestionForm(bank.id, button.dataset.questionId);
    }
  }

  function openQuestionForm(bankId, questionId) {
    const bank = getBank(bankId);
    if (!bank) return;
    const question = questionId ? bank.questions.find((item) => item.id === questionId) : null;
    questionFormContext = {bankId, questionId: question?.id || ""};
    $("questionFormTitle").textContent = question ? "编辑题目" : "添加题目";
    $("questionTypeInput").value = question?.type || "single";
    $("questionTextInput").value = question?.question || "";
    $("optionAInput").value = question?.options?.A || "";
    $("optionBInput").value = question?.options?.B || "";
    $("optionCInput").value = question?.options?.C || "";
    $("optionDInput").value = question?.options?.D || "";
    $("answerInput").value = question?.answer || "";
    $("explanationInput").value = question?.explanation || "";
    $("deleteQuestionBtn").classList.toggle("hidden", !question);
    showPage("questionFormPage");
  }

  function saveQuestionForm() {
    const bank = getBank(questionFormContext.bankId);
    if (!bank) return;
    const existing = questionFormContext.questionId
      ? bank.questions.find((item) => item.id === questionFormContext.questionId)
      : null;
    const question = normalizeQuestion({
      ...(existing || {}),
      id: existing?.id || createId("q"),
      type: $("questionTypeInput").value,
      question: $("questionTextInput").value,
      options: {
        A: $("optionAInput").value,
        B: $("optionBInput").value,
        C: $("optionCInput").value,
        D: $("optionDInput").value
      },
      answer: $("answerInput").value,
      explanation: $("explanationInput").value,
      createdAt: existing?.createdAt || now(),
      updatedAt: now()
    });

    if (!question.question) {
      showToast("请先填写题干。");
      $("questionTextInput").focus();
      return;
    }

    if (existing) {
      const index = bank.questions.findIndex((item) => item.id === existing.id);
      bank.questions[index] = question;
    } else {
      bank.questions.push(question);
    }
    bank.updatedAt = now();
    appState.activeBankId = bank.id;
    saveState();
    detailBankId = bank.id;
    bankView = "detail";
    showPage("bankPage");
    showToast(existing ? "题目已更新。" : "题目已添加。");
  }

  function deleteQuestionFromForm() {
    const bank = getBank(questionFormContext.bankId);
    if (!bank || !questionFormContext.questionId) return;
    const confirmed = confirm("确定删除这道题吗？此操作不能撤销。");
    if (!confirmed) return;
    bank.questions = bank.questions.filter((question) => question.id !== questionFormContext.questionId);
    removeQuestionFromFavoriteFolders(bank, questionFormContext.questionId);
    bank.updatedAt = now();
    saveState();
    detailBankId = bank.id;
    bankView = "detail";
    showPage("bankPage");
    showToast("题目已删除。");
  }

  function formatAnswer(question) {
    if (!question.answer) return "未设置";
    if (question.answer.length === 1) {
      const optionText = question.options?.[question.answer] || "";
      return optionText ? `${question.answer}. ${optionText}` : question.answer;
    }
    return question.answer;
  }

  function formatDateTime(value) {
    const date = new Date(Number(value) || now());
    return date.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatDateForFile(value) {
    const date = new Date(Number(value) || now());
    const pad = (number) => String(number).padStart(2, "0");
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  }

  function formatScore(value) {
    const number = Number(value) || 0;
    return Number.isInteger(number) ? String(number) : number.toFixed(1);
  }

  function shuffle(items) {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [items[index], items[randomIndex]] = [items[randomIndex], items[index]];
    }
    return items;
  }

  function showToast(message) {
    const toast = $("toast");
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.remove("hidden");
    toastTimer = setTimeout(() => toast.classList.add("hidden"), 2600);
  }

  function setupPwa() {
    if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./service-worker.js").catch(() => {
        console.warn("Service worker 注册失败，页面仍可正常使用。");
      });
    }

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      $("installAppBtn").classList.remove("hidden");
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      $("installAppBtn").classList.add("hidden");
      showToast("应用已安装。");
    });
  }

  async function installApp() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $("installAppBtn").classList.add("hidden");
  }

  function bindEvents() {
    $("quickCreateBankBtn").addEventListener("click", handleQuickCreateBank);
    $("bankList").addEventListener("click", handleBankListClick);
    $("bankSearchBar").addEventListener("click", handleBankSearchClick);
    $("bankSearchBar").addEventListener("input", handleBankSearchInput);
    $("bankDetailContent").addEventListener("click", handleBankDetailClick);
    $("backToBankListBtn").addEventListener("click", () => {
      bankView = "list";
      detailBankId = "";
      showPage("bankPage");
    });

    $("bottomNav").addEventListener("click", (event) => {
      const button = event.target.closest("[data-page]");
      if (!button) return;
      settingsReturn = "";
      if (button.dataset.page === "bankPage") {
        bankView = "list";
        detailBankId = "";
      }
      showPage(button.dataset.page);
    });

    $("jsonFileInput").addEventListener("change", (event) => {
      $("fileNameText").textContent = event.target.files[0]?.name || "尚未选择文件";
    });
    $("importJsonBtn").addEventListener("click", importJsonFile);
    $("importPasteBtn").addEventListener("click", importPaste);
    $("clearPasteBtn").addEventListener("click", () => {
      $("jsonPasteArea").value = "";
      $("jsonPasteArea").focus();
    });
    $("exportCurrentBankBtn").addEventListener("click", exportCurrentBank);
    $("copyCurrentBankBtn").addEventListener("click", copyCurrentBank);
    $("exportFullBackupBtn").addEventListener("click", exportFullBackup);
    $("restoreBackupInput").addEventListener("change", restoreFullBackup);
    $("importModeNew").addEventListener("change", renderImportPage);
    $("importModeAppend").addEventListener("change", renderImportPage);

    $("saveSettingsBtn").addEventListener("click", saveSettingsFromForm);
    $("settingsReturnBtn").addEventListener("click", returnFromSettings);
    $("clearPracticeProgressBtn").addEventListener("click", clearAllPracticeProgress);
    ["autoNextDelay", "soundEnabled", "soundVolume", "soundStyle", "themeSelect", "fontSize", "shuffleOptions"].forEach((id) => {
      $(id).addEventListener("change", saveSettingsFromForm);
    });

    $("practiceContent").addEventListener("click", handlePracticeClick);
    $("practiceContent").addEventListener("touchstart", handleSwipeStart, {passive: true});
    $("practiceContent").addEventListener("touchend", handleSwipeEnd, {passive: true});
    $("closeAnswerCardBtn").addEventListener("click", closeAnswerCard);
    $("answerCardOverlay").addEventListener("click", handleAnswerCardClick);

    $("backFromExamConfigBtn").addEventListener("click", () => {
      bankView = "detail";
      detailBankId = examConfigBankId;
      showPage("bankPage");
    });
    $("examConfigContent").addEventListener("click", (event) => {
      if (event.target.closest("#startExamBtn")) startExamFromConfig();
    });
    $("examResultContent").addEventListener("click", (event) => {
      if (event.target.closest("#backToDetailFromResultBtn")) {
        bankView = "detail";
        detailBankId = practiceSession?.bankId || detailBankId;
        showPage("bankPage");
      }
      if (event.target.closest("#reviewExamFromResultBtn")) {
        const record = practiceSession?.resultRecord || appState.examRecords[0];
        if (record) openExamReview(record.id, "result");
      }
    });
    $("examReviewContent").addEventListener("click", (event) => {
      const tab = event.target.closest("[data-review-tab]");
      if (tab) {
        examReviewTab = tab.dataset.reviewTab;
        renderExamReviewPage();
        return;
      }
      if (event.target.closest("[data-review-action='back']")) {
        if (examReviewReturnPage === "history") {
          showPage("examHistoryPage");
        } else {
          showPage("examResultPage");
        }
      }
    });
    $("backFromExamHistoryBtn").addEventListener("click", () => {
      bankView = "detail";
      detailBankId = examConfigBankId;
      showPage("bankPage");
    });
    $("examHistoryContent").addEventListener("click", (event) => {
      const recordButton = event.target.closest("[data-history-record-id]");
      if (recordButton) openExamReview(recordButton.dataset.historyRecordId, "history");
    });
    $("backFromFavoriteFoldersBtn").addEventListener("click", () => {
      bankView = "detail";
      detailBankId = favoriteFoldersBankId;
      showPage("bankPage");
    });
    $("favoriteFoldersContent").addEventListener("click", handleFavoriteFoldersClick);
    $("closeFavoriteFolderBtn").addEventListener("click", closeFavoriteFolderModal);
    $("favoriteFolderOverlay").addEventListener("click", (event) => {
      if (event.target.id === "favoriteFolderOverlay") closeFavoriteFolderModal();
    });
    $("saveFavoriteFolderBtn").addEventListener("click", saveFavoriteFolderSelection);
    $("removeFavoriteFolderBtn").addEventListener("click", removeCurrentFavorite);

    $("backFromSearchBtn").addEventListener("click", () => {
      bankView = "detail";
      detailBankId = searchBankId;
      showPage("bankPage");
    });
    $("searchContent").addEventListener("input", (event) => {
      if (event.target.id === "searchKeyword") renderSearchResults();
    });
    $("searchContent").addEventListener("click", handleSearchClick);

    $("backFromQuestionFormBtn").addEventListener("click", () => {
      bankView = "detail";
      detailBankId = questionFormContext.bankId || detailBankId;
      showPage("bankPage");
    });
    $("saveQuestionBtn").addEventListener("click", saveQuestionForm);
    $("deleteQuestionBtn").addEventListener("click", deleteQuestionFromForm);
    $("installAppBtn").addEventListener("click", installApp);
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    loadState();
    renderAll();
    setupPwa();
    showPage("bankPage");
  });
})();
