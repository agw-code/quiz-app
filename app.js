const STORAGE_KEY = "local_quiz_bank_v1";
const MODE_LABELS = {
  none: "未开始",
  all: "顺序刷题",
  random: "随机刷题",
  wrong: "只刷错题"
};

let questions = [];
let currentList = [];
let currentIndex = 0;
let currentMode = "none";
let answered = false;
let deferredInstallPrompt = null;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function now() {
  return Date.now();
}

function createId() {
  return "q_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function toNonNegativeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function toBoolean(value) {
  if (typeof value === "string") {
    return value.toLowerCase() === "true";
  }
  return Boolean(value);
}

function normalizeQuestion(raw) {
  const q = raw && typeof raw === "object" ? raw : {};
  const options = q.options && typeof q.options === "object" ? q.options : {};
  const answer = String(q.answer || "").trim().toUpperCase();

  return {
    id: String(q.id || createId()),
    type: q.type || "single",
    question: String(q.question || q.title || "").trim(),
    options: {
      A: String(options.A ?? options.a ?? q.A ?? q.a ?? "").trim(),
      B: String(options.B ?? options.b ?? q.B ?? q.b ?? "").trim(),
      C: String(options.C ?? options.c ?? q.C ?? q.c ?? "").trim(),
      D: String(options.D ?? options.d ?? q.D ?? q.d ?? "").trim()
    },
    answer: ["A", "B", "C", "D"].includes(answer) ? answer : "",
    explanation: String(q.explanation || q.analysis || q.parse || "").trim(),
    wrongCount: toNonNegativeNumber(q.wrongCount),
    correctCount: toNonNegativeNumber(q.correctCount),
    isWrong: toBoolean(q.isWrong),
    createdAt: Number(q.createdAt) || now(),
    updatedAt: Number(q.updatedAt) || now()
  };
}

function load() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    questions = Array.isArray(parsed) ? parsed.map(normalizeQuestion) : [];
  } catch (error) {
    questions = [];
    showToast("读取本地题库失败，已临时显示为空题库。");
  }
  renderAll();
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(questions));
}

function save() {
  persist();
  syncCurrentList();
  renderAll();
}

function syncCurrentList() {
  if (currentMode === "none") return;

  const currentId = currentList[currentIndex]?.id;
  if (currentMode === "wrong") {
    currentList = currentList
      .map(item => questions.find(question => question.id === item.id))
      .filter(item => item && item.isWrong);
  } else {
    currentList = currentList
      .map(item => questions.find(question => question.id === item.id))
      .filter(Boolean);
  }

  const nextIndex = currentList.findIndex(item => item.id === currentId);
  currentIndex = nextIndex >= 0
    ? nextIndex
    : Math.min(currentIndex, Math.max(currentList.length - 1, 0));
}

function renderAll() {
  renderTopStats();
  renderBankList();
  renderPracticeButtons();
}

function renderTopStats() {
  const wrong = questions.filter(question => question.isWrong).length;
  $("totalCount").textContent = String(questions.length);
  $("wrongCount").textContent = String(wrong);
  $("modeSummary").textContent = MODE_LABELS[currentMode];
}

function renderPracticeButtons() {
  const wrongCount = questions.filter(question => question.isWrong).length;
  $("startAllBtn").disabled = questions.length === 0;
  $("startRandomBtn").disabled = questions.length === 0;
  $("startWrongBtn").disabled = wrongCount === 0;
  $("prevBtn").disabled = currentList.length === 0;
  $("nextBtn").disabled = currentList.length === 0;
  $("toggleWrongBtn").disabled = currentList.length === 0;

  document.querySelectorAll(".mode-btn").forEach(button => button.classList.remove("active"));
  const activeButton = {
    all: $("startAllBtn"),
    random: $("startRandomBtn"),
    wrong: $("startWrongBtn")
  }[currentMode];
  activeButton?.classList.add("active");
}

function switchPage(pageId) {
  document.querySelectorAll(".page").forEach(page => page.classList.remove("active"));
  document.querySelectorAll(".tab").forEach(tab => tab.classList.remove("active"));
  $(pageId)?.classList.add("active");
  document.querySelector(`.tab[data-page="${pageId}"]`)?.classList.add("active");
  window.scrollTo({top: 0, behavior: "smooth"});
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[character]));
}

function startPractice(mode) {
  currentMode = mode;
  answered = false;

  if (mode === "all") {
    currentList = [...questions];
  } else if (mode === "random") {
    currentList = shuffle([...questions]);
  } else if (mode === "wrong") {
    currentList = questions.filter(question => question.isWrong);
  }

  currentIndex = 0;
  $("practiceModeText").textContent = MODE_LABELS[mode];
  renderTopStats();
  renderPracticeButtons();
  renderQuestion();
}

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [items[index], items[randomIndex]] = [items[randomIndex], items[index]];
  }
  return items;
}

function renderQuestion() {
  answered = false;
  $("resultBox").className = "result-box hidden";
  $("resultBox").textContent = "";
  $("explanationBox").className = "explanation-box hidden";
  $("explanationBox").textContent = "";

  if (!currentList.length) {
    $("quizProgress").textContent = currentMode === "none" ? "未开始" : "本模式暂无题目";
    $("quizCountInfo").textContent = currentMode === "wrong" ? "错题本已清空" : "请选择刷题模式";
    $("quizProgressBar").style.width = "0";
    $("quizQuestion").textContent = questions.length
      ? "当前模式没有可刷题目，请切换模式。"
      : "暂无题目，请先导入或添加题目。";
    $("optionList").innerHTML = "";
    $("toggleWrongBtn").textContent = "加入错题";
    renderPracticeButtons();
    return;
  }

  const question = currentList[currentIndex];
  const progress = ((currentIndex + 1) / currentList.length) * 100;
  $("quizProgress").textContent = `第 ${currentIndex + 1} / ${currentList.length} 题`;
  $("quizCountInfo").textContent = `正确 ${question.correctCount} · 错误 ${question.wrongCount}`;
  $("quizProgressBar").style.width = `${progress}%`;
  $("quizQuestion").textContent = question.question || "未填写题干";
  $("toggleWrongBtn").textContent = question.isWrong ? "移出错题" : "加入错题";

  $("optionList").innerHTML = ["A", "B", "C", "D"].map(letter => `
    <button class="option-btn" data-answer="${letter}" type="button">
      <span class="option-letter">${letter}</span>
      <span>${escapeHtml(question.options[letter] || "未填写该选项")}</span>
    </button>
  `).join("");

  document.querySelectorAll(".option-btn").forEach(button => {
    button.addEventListener("click", () => answerQuestion(button.dataset.answer));
  });
  renderPracticeButtons();
}

function answerQuestion(choice) {
  if (!currentList.length || answered) return;
  answered = true;

  const question = currentList[currentIndex];
  const storedQuestion = questions.find(item => item.id === question.id);
  const resultBox = $("resultBox");
  const explanationBox = $("explanationBox");

  document.querySelectorAll(".option-btn").forEach(button => {
    button.disabled = true;
    const letter = button.dataset.answer;
    if (question.answer && letter === question.answer) {
      button.classList.add("correct");
    }
    if (letter === choice && question.answer && choice !== question.answer) {
      button.classList.add("wrong");
    }
  });

  if (!question.answer) {
    resultBox.className = "result-box warn";
    resultBox.textContent = "这道题还没有设置正确答案，请在题库管理中编辑补充。";
    return;
  }

  if (choice === question.answer) {
    resultBox.className = "result-box good";
    resultBox.textContent = `回答正确，答案是 ${question.answer}。`;
    if (storedQuestion) {
      storedQuestion.correctCount += 1;
      if (currentMode === "wrong") {
        storedQuestion.isWrong = false;
        question.isWrong = false;
      }
      storedQuestion.updatedAt = now();
    }
  } else {
    resultBox.className = "result-box bad";
    resultBox.textContent = `回答错误，正确答案是 ${question.answer}。已自动加入错题本。`;
    if (storedQuestion) {
      storedQuestion.wrongCount += 1;
      storedQuestion.isWrong = true;
      storedQuestion.updatedAt = now();
      question.isWrong = true;
    }
  }

  if (question.explanation) {
    explanationBox.className = "explanation-box";
    explanationBox.textContent = "解析\n" + question.explanation;
  }

  persist();
  renderTopStats();
  renderPracticeButtons();
  $("toggleWrongBtn").textContent = storedQuestion?.isWrong ? "移出错题" : "加入错题";
}

function nextQuestion() {
  if (!currentList.length) return;
  currentIndex = (currentIndex + 1) % currentList.length;
  renderQuestion();
  scrollQuizIntoView();
}

function prevQuestion() {
  if (!currentList.length) return;
  currentIndex = (currentIndex - 1 + currentList.length) % currentList.length;
  renderQuestion();
  scrollQuizIntoView();
}

function scrollQuizIntoView() {
  document.querySelector(".quiz-panel")?.scrollIntoView({behavior: "smooth", block: "start"});
}

function toggleCurrentWrong() {
  if (!currentList.length) return;
  const question = currentList[currentIndex];
  const storedQuestion = questions.find(item => item.id === question.id);
  if (!storedQuestion) return;

  storedQuestion.isWrong = !storedQuestion.isWrong;
  storedQuestion.updatedAt = now();
  question.isWrong = storedQuestion.isWrong;
  persist();

  if (currentMode === "wrong" && !storedQuestion.isWrong) {
    currentList.splice(currentIndex, 1);
    if (currentIndex >= currentList.length) currentIndex = 0;
    showToast("已移出错题本");
    renderAll();
    renderQuestion();
    return;
  }

  showToast(storedQuestion.isWrong ? "已加入错题本" : "已移出错题本");
  renderAll();
  renderQuestion();
}

function getFormQuestion() {
  const id = $("editingId").value.trim();
  const existing = questions.find(question => question.id === id);

  return normalizeQuestion({
    id: id || createId(),
    question: $("qQuestion").value,
    options: {
      A: $("optA").value,
      B: $("optB").value,
      C: $("optC").value,
      D: $("optD").value
    },
    answer: $("qAnswer").value,
    explanation: $("qExplanation").value,
    createdAt: existing?.createdAt || now(),
    updatedAt: now(),
    wrongCount: existing?.wrongCount || 0,
    correctCount: existing?.correctCount || 0,
    isWrong: existing?.isWrong || false
  });
}

function saveFormQuestion() {
  const question = getFormQuestion();
  if (!question.question) {
    showToast("请先填写题干。");
    $("qQuestion").focus();
    return;
  }

  const hasEmptyOption = Object.values(question.options).some(option => !option);
  if (hasEmptyOption && !confirm("有选项为空，仍然保存吗？")) return;

  const index = questions.findIndex(item => item.id === question.id);
  const isEditing = index >= 0;
  if (isEditing) {
    questions[index] = question;
  } else {
    questions.push(question);
  }

  save();
  resetForm();
  switchPage("bankPage");
  showToast(isEditing ? "题目已更新" : "题目已添加");
}

function resetForm() {
  $("editingId").value = "";
  $("qQuestion").value = "";
  $("optA").value = "";
  $("optB").value = "";
  $("optC").value = "";
  $("optD").value = "";
  $("qAnswer").value = "";
  $("qExplanation").value = "";
  $("formTitle").textContent = "添加题目";
}

function editQuestion(id) {
  const question = questions.find(item => item.id === id);
  if (!question) return;

  $("editingId").value = question.id;
  $("qQuestion").value = question.question;
  $("optA").value = question.options.A;
  $("optB").value = question.options.B;
  $("optC").value = question.options.C;
  $("optD").value = question.options.D;
  $("qAnswer").value = question.answer;
  $("qExplanation").value = question.explanation;
  $("formTitle").textContent = "编辑题目";
  switchPage("editPage");
}

function deleteQuestion(id) {
  const question = questions.find(item => item.id === id);
  if (!question || !confirm("确定删除这道题吗？此操作不能撤销。")) return;

  questions = questions.filter(item => item.id !== id);
  save();
  renderQuestion();
  showToast("题目已删除");
}

function searchableText(question) {
  return [
    question.question,
    question.answer,
    question.explanation,
    ...Object.values(question.options)
  ].join(" ").toLowerCase();
}

function renderBankList() {
  const bankList = $("bankList");
  if (!bankList) return;

  const keyword = ($("searchInput")?.value || "").trim().toLowerCase();
  const list = keyword
    ? questions.filter(question => searchableText(question).includes(keyword))
    : questions;

  $("bankResultCount").textContent = keyword
    ? `${list.length} / ${questions.length} 道题`
    : `${list.length} 道题`;

  if (!list.length) {
    bankList.innerHTML = `<div class="empty-state">${keyword ? "没有找到匹配的题目。" : "题库还是空的，请先导入或添加题目。"}</div>`;
    return;
  }

  bankList.innerHTML = list.map((question, index) => {
    const answerText = question.answer
      ? `${question.answer}. ${escapeHtml(question.options[question.answer] || "")}`
      : "未设置";

    return `
      <article class="bank-item">
        <div class="bank-item-head">
          <div class="bank-item-title"><span class="question-number">${index + 1}.</span>${escapeHtml(question.question || "未填写题干")}</div>
          <span class="status-badge ${question.isWrong ? "wrong" : ""}">${question.isWrong ? "错题" : "普通题"}</span>
        </div>
        <div class="bank-answer">正确答案：${answerText}</div>
        <div class="bank-options">
          ${["A", "B", "C", "D"].map(letter => `<span>${letter}. ${escapeHtml(question.options[letter] || "未填写")}</span>`).join("")}
        </div>
        <div class="bank-stats">
          <span class="count-chip">答对 ${question.correctCount} 次</span>
          <span class="count-chip">答错 ${question.wrongCount} 次</span>
        </div>
        <div class="bank-item-actions">
          <button type="button" data-action="edit" data-id="${escapeHtml(question.id)}">编辑</button>
          <button type="button" class="secondary" data-action="wrong" data-id="${escapeHtml(question.id)}">${question.isWrong ? "移出错题" : "加入错题"}</button>
          <button type="button" class="danger" data-action="delete" data-id="${escapeHtml(question.id)}">删除</button>
        </div>
      </article>
    `;
  }).join("");
}

function handleBankAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const {action, id} = button.dataset;
  if (action === "edit") editQuestion(id);
  if (action === "wrong") markWrong(id);
  if (action === "delete") deleteQuestion(id);
}

function markWrong(id) {
  const question = questions.find(item => item.id === id);
  if (!question) return;

  question.isWrong = !question.isWrong;
  question.updatedAt = now();
  save();
  renderQuestion();
  showToast(question.isWrong ? "已加入错题本" : "已移出错题本");
}

function importQuestions(rawData) {
  const list = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === "object"
      ? rawData.questions
      : null;

  if (!Array.isArray(list)) {
    throw new Error("JSON 必须是题目数组，或包含 questions 数组。");
  }

  const normalized = list.map(normalizeQuestion).filter(question => question.question);
  if (!normalized.length) {
    throw new Error("没有找到包含题干的有效题目。");
  }

  let added = 0;
  let updated = 0;

  normalized.forEach(question => {
    const existingIndex = questions.findIndex(item => item.id === question.id);
    if (existingIndex >= 0) {
      questions[existingIndex] = {
        ...questions[existingIndex],
        ...question,
        updatedAt: now()
      };
      updated += 1;
      return;
    }

    if (questions.some(item => item.question === question.question)) {
      question.id = createId();
    }
    questions.push(question);
    added += 1;
  });

  save();
  return {added, updated, total: normalized.length};
}

function logImport(message, type = "info") {
  const log = $("importLog");
  log.textContent = message;
  log.className = `notice ${type}`;
}

async function importJsonFile() {
  const file = $("jsonFileInput").files[0];
  if (!file) {
    logImport("请先选择一个 JSON 文件。", "error");
    return;
  }

  try {
    const text = await file.text();
    const result = importQuestions(JSON.parse(text));
    logImport(`导入成功：新增 ${result.added} 道，更新 ${result.updated} 道，共处理 ${result.total} 道题。`, "success");
    $("jsonFileInput").value = "";
    $("fileNameText").textContent = "尚未选择文件";
  } catch (error) {
    logImport(`导入失败：${error.message}`, "error");
  }
}

function importPaste() {
  const text = $("jsonPasteArea").value.trim();
  if (!text) {
    logImport("请先粘贴 JSON 内容。", "error");
    return;
  }

  try {
    const result = importQuestions(JSON.parse(text));
    logImport(`导入成功：新增 ${result.added} 道，更新 ${result.updated} 道，共处理 ${result.total} 道题。`, "success");
  } catch (error) {
    logImport(`导入失败：${error.message}`, "error");
  }
}

function exportJson() {
  const data = JSON.stringify(questions, null, 2);
  const blob = new Blob([data], {type: "application/json;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const date = new Date().toISOString().slice(0, 10);

  link.href = url;
  link.download = `题库备份_${date}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  logImport(`已导出 ${questions.length} 道题的 JSON 备份。`, "success");
}

async function copyJson() {
  const data = JSON.stringify(questions, null, 2);
  try {
    await navigator.clipboard.writeText(data);
    logImport("已复制当前题库 JSON。", "success");
  } catch (error) {
    $("jsonPasteArea").value = data;
    logImport("浏览器未允许直接复制，JSON 已放入上方文本框。", "info");
  }
}

function clearAll() {
  if (!questions.length) {
    showToast("题库已经是空的");
    return;
  }

  const confirmed = confirm("确定清空全部题库吗？此操作不能撤销，请先导出 JSON 备份。");
  if (!confirmed) return;

  questions = [];
  currentList = [];
  currentIndex = 0;
  currentMode = "none";
  $("practiceModeText").textContent = "尚未开始";
  save();
  renderQuestion();
  showToast("题库已清空");
}

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.remove("hidden");
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 2400);
}

function setupPwa() {
  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {
      console.warn("Service worker 注册失败，页面仍可正常使用。");
    });
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $("installAppBtn").classList.remove("hidden");
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    $("installAppBtn").classList.add("hidden");
    showToast("应用已安装");
  });
}

async function installApp() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $("installAppBtn").classList.add("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => switchPage(tab.dataset.page));
  });

  $("startAllBtn").addEventListener("click", () => startPractice("all"));
  $("startRandomBtn").addEventListener("click", () => startPractice("random"));
  $("startWrongBtn").addEventListener("click", () => startPractice("wrong"));
  $("nextBtn").addEventListener("click", nextQuestion);
  $("prevBtn").addEventListener("click", prevQuestion);
  $("toggleWrongBtn").addEventListener("click", toggleCurrentWrong);

  $("saveQuestionBtn").addEventListener("click", saveFormQuestion);
  $("resetFormBtn").addEventListener("click", resetForm);

  $("jsonFileInput").addEventListener("change", event => {
    $("fileNameText").textContent = event.target.files[0]?.name || "尚未选择文件";
  });
  $("importJsonBtn").addEventListener("click", importJsonFile);
  $("importPasteBtn").addEventListener("click", importPaste);
  $("clearPasteBtn").addEventListener("click", () => {
    $("jsonPasteArea").value = "";
    $("jsonPasteArea").focus();
  });
  $("exportJsonBtn").addEventListener("click", exportJson);
  $("copyJsonBtn").addEventListener("click", copyJson);
  $("clearAllBtn").addEventListener("click", clearAll);
  $("searchInput").addEventListener("input", renderBankList);
  $("bankList").addEventListener("click", handleBankAction);
  $("installAppBtn").addEventListener("click", installApp);

  load();
  renderQuestion();
  setupPwa();
});
