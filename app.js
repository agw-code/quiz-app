const STORAGE_KEY = "local_quiz_bank_v1";

let questions = [];
let currentList = [];
let currentIndex = 0;
let currentMode = "none";
let answered = false;

const $ = (id) => document.getElementById(id);

function now() {
  return Date.now();
}

function createId() {
  return "q_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function normalizeQuestion(raw) {
  const q = raw || {};
  const options = q.options || {};
  const answer = String(q.answer || "").trim().toUpperCase();

  return {
    id: q.id || createId(),
    type: "single",
    question: String(q.question || q.title || "").trim(),
    options: {
      A: String(options.A ?? q.A ?? q.a ?? "").trim(),
      B: String(options.B ?? q.B ?? q.b ?? "").trim(),
      C: String(options.C ?? q.C ?? q.c ?? "").trim(),
      D: String(options.D ?? q.D ?? q.d ?? "").trim()
    },
    answer: ["A", "B", "C", "D"].includes(answer) ? answer : "",
    explanation: String(q.explanation || q.analysis || q.parse || "").trim(),
    wrongCount: Number(q.wrongCount || 0),
    correctCount: Number(q.correctCount || 0),
    isWrong: Boolean(q.isWrong || false),
    createdAt: Number(q.createdAt || now()),
    updatedAt: Number(q.updatedAt || now())
  };
}

function load() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    questions = saved ? JSON.parse(saved).map(normalizeQuestion) : [];
  } catch (err) {
    questions = [];
    alert("读取本地题库失败，已临时加载为空题库。");
  }
  renderAll();
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(questions));
  renderAll();
}

function renderAll() {
  renderTopStats();
  renderBankList();
  renderPracticeButtons();
}

function renderTopStats() {
  const wrong = questions.filter(q => q.isWrong).length;
  $("topStats").textContent = `${questions.length} 题｜错题 ${wrong}`;
}

function renderPracticeButtons() {
  $("startAllBtn").disabled = questions.length === 0;
  $("startRandomBtn").disabled = questions.length === 0;
  $("startWrongBtn").disabled = questions.filter(q => q.isWrong).length === 0;
}

function switchPage(pageId) {
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  $(pageId).classList.add("active");
  document.querySelector(`.tab[data-page="${pageId}"]`).classList.add("active");
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[m]));
}

function startPractice(mode) {
  currentMode = mode;
  answered = false;

  if (mode === "all") {
    currentList = [...questions];
    $("practiceModeText").textContent = "当前模式：顺序刷题";
  } else if (mode === "random") {
    currentList = shuffle([...questions]);
    $("practiceModeText").textContent = "当前模式：随机刷题";
  } else if (mode === "wrong") {
    currentList = questions.filter(q => q.isWrong);
    $("practiceModeText").textContent = "当前模式：只刷错题";
  }

  currentIndex = 0;
  renderQuestion();
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function renderQuestion() {
  answered = false;
  $("resultBox").className = "result-box hidden";
  $("resultBox").textContent = "";
  $("explanationBox").className = "explanation-box hidden";
  $("explanationBox").textContent = "";

  if (!currentList.length) {
    $("quizProgress").textContent = "无题目";
    $("quizCountInfo").textContent = "";
    $("quizQuestion").textContent = "暂无可刷题目。";
    $("optionList").innerHTML = "";
    return;
  }

  const q = currentList[currentIndex];
  $("quizProgress").textContent = `第 ${currentIndex + 1} / ${currentList.length} 题`;
  $("quizCountInfo").textContent = `正确 ${q.correctCount}｜错误 ${q.wrongCount}${q.isWrong ? "｜错题" : ""}`;
  $("quizQuestion").textContent = q.question || "未填写题干";

  const letters = ["A", "B", "C", "D"];
  $("optionList").innerHTML = letters.map(letter => `
    <button class="option-btn" data-answer="${letter}">
      <strong>${letter}.</strong> ${escapeHtml(q.options[letter] || "")}
    </button>
  `).join("");

  document.querySelectorAll(".option-btn").forEach(btn => {
    btn.addEventListener("click", () => answerQuestion(btn.dataset.answer));
  });
}

function answerQuestion(choice) {
  if (!currentList.length || answered) return;
  answered = true;

  const q = currentList[currentIndex];
  const realQuestion = questions.find(item => item.id === q.id);
  const resultBox = $("resultBox");
  const explanationBox = $("explanationBox");

  document.querySelectorAll(".option-btn").forEach(btn => {
    btn.disabled = true;
    const letter = btn.dataset.answer;
    if (q.answer && letter === q.answer) btn.classList.add("correct");
    if (letter === choice && q.answer && choice !== q.answer) btn.classList.add("wrong");
  });

  if (!q.answer) {
    resultBox.className = "result-box warn";
    resultBox.textContent = "这道题还没有设置正确答案，请在题库管理里补充。";
    return;
  }

  if (choice === q.answer) {
    resultBox.className = "result-box good";
    resultBox.textContent = "回答正确。";
    if (realQuestion) {
      realQuestion.correctCount += 1;
      if (currentMode === "wrong") {
        realQuestion.isWrong = false;
      }
      realQuestion.updatedAt = now();
    }
  } else {
    resultBox.className = "result-box bad";
    resultBox.textContent = `回答错误。正确答案是 ${q.answer}。`;
    if (realQuestion) {
      realQuestion.wrongCount += 1;
      realQuestion.isWrong = true;
      realQuestion.updatedAt = now();
    }
  }

  if (q.explanation) {
    explanationBox.className = "explanation-box";
    explanationBox.textContent = "解析：\n" + q.explanation;
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(questions));
  renderTopStats();
  renderPracticeButtons();
}

function nextQuestion() {
  if (!currentList.length) return;
  currentIndex = (currentIndex + 1) % currentList.length;
  renderQuestion();
}

function prevQuestion() {
  if (!currentList.length) return;
  currentIndex = (currentIndex - 1 + currentList.length) % currentList.length;
  renderQuestion();
}

function toggleCurrentWrong() {
  if (!currentList.length) return;
  const q = currentList[currentIndex];
  const realQuestion = questions.find(item => item.id === q.id);
  if (!realQuestion) return;
  realQuestion.isWrong = !realQuestion.isWrong;
  realQuestion.updatedAt = now();
  save();
  renderQuestion();
}

function getFormQuestion() {
  const id = $("editingId").value.trim();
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
    createdAt: id ? (questions.find(q => q.id === id)?.createdAt || now()) : now(),
    updatedAt: now(),
    wrongCount: id ? (questions.find(q => q.id === id)?.wrongCount || 0) : 0,
    correctCount: id ? (questions.find(q => q.id === id)?.correctCount || 0) : 0,
    isWrong: id ? (questions.find(q => q.id === id)?.isWrong || false) : false
  });
}

function saveFormQuestion() {
  const q = getFormQuestion();
  if (!q.question) {
    alert("题干不能为空。");
    return;
  }
  if (!q.options.A || !q.options.B || !q.options.C || !q.options.D) {
    if (!confirm("有选项为空，仍然保存吗？")) return;
  }

  const idx = questions.findIndex(item => item.id === q.id);
  if (idx >= 0) {
    questions[idx] = q;
  } else {
    questions.push(q);
  }
  save();
  resetForm();
  switchPage("bankPage");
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
  const q = questions.find(item => item.id === id);
  if (!q) return;
  $("editingId").value = q.id;
  $("qQuestion").value = q.question;
  $("optA").value = q.options.A;
  $("optB").value = q.options.B;
  $("optC").value = q.options.C;
  $("optD").value = q.options.D;
  $("qAnswer").value = q.answer;
  $("qExplanation").value = q.explanation;
  $("formTitle").textContent = "编辑题目";
  switchPage("editPage");
}

function deleteQuestion(id) {
  const q = questions.find(item => item.id === id);
  if (!q) return;
  if (!confirm("确定删除这道题吗？")) return;
  questions = questions.filter(item => item.id !== id);
  save();
}

function renderBankList() {
  const keyword = ($("searchInput")?.value || "").trim().toLowerCase();
  const list = keyword
    ? questions.filter(q => JSON.stringify(q).toLowerCase().includes(keyword))
    : questions;

  if (!$("bankList")) return;

  if (!list.length) {
    $("bankList").innerHTML = `<div class="muted">暂无题目。</div>`;
    return;
  }

  $("bankList").innerHTML = list.map((q, index) => `
    <div class="bank-item">
      <div class="bank-item-title">${index + 1}. ${escapeHtml(q.question || "未填写题干")}</div>
      <div class="bank-item-meta">
        答案：${q.answer || "未设置"}｜
        正确：${q.correctCount}｜
        错误：${q.wrongCount}｜
        ${q.isWrong ? "错题" : "普通题"}
      </div>
      <div class="small muted">
        A. ${escapeHtml(q.options.A)}　B. ${escapeHtml(q.options.B)}　C. ${escapeHtml(q.options.C)}　D. ${escapeHtml(q.options.D)}
      </div>
      <div class="bank-item-actions">
        <button onclick="editQuestion('${q.id}')">编辑</button>
        <button class="secondary" onclick="markWrong('${q.id}')">${q.isWrong ? "移出错题" : "加入错题"}</button>
        <button class="danger" onclick="deleteQuestion('${q.id}')">删除</button>
      </div>
    </div>
  `).join("");
}

function markWrong(id) {
  const q = questions.find(item => item.id === id);
  if (!q) return;
  q.isWrong = !q.isWrong;
  q.updatedAt = now();
  save();
}

function importQuestions(rawList) {
  const list = Array.isArray(rawList) ? rawList : rawList.questions;
  if (!Array.isArray(list)) {
    throw new Error("JSON 必须是数组，或包含 questions 数组。");
  }

  const normalized = list.map(normalizeQuestion).filter(q => q.question);
  if (!normalized.length) {
    throw new Error("没有找到有效题目。");
  }

  let added = 0;
  let updated = 0;

  normalized.forEach(q => {
    const existingIndex = questions.findIndex(item => item.id === q.id);
    if (existingIndex >= 0) {
      questions[existingIndex] = {...questions[existingIndex], ...q, updatedAt: now()};
      updated++;
    } else {
      if (questions.some(item => item.question === q.question)) {
        q.id = createId();
      }
      questions.push(q);
      added++;
    }
  });

  save();
  return {added, updated, total: normalized.length};
}

function logImport(message) {
  $("importLog").textContent = message;
}

async function importJsonFile() {
  const file = $("jsonFileInput").files[0];
  if (!file) {
    alert("请先选择 JSON 文件。");
    return;
  }
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const result = importQuestions(data);
    logImport(`导入完成：新增 ${result.added}，更新 ${result.updated}，共处理 ${result.total} 道题。`);
  } catch (err) {
    logImport("导入失败：" + err.message);
  }
}

function importPaste() {
  try {
    const text = $("jsonPasteArea").value.trim();
    if (!text) {
      alert("请先粘贴 JSON。");
      return;
    }
    const data = JSON.parse(text);
    const result = importQuestions(data);
    logImport(`导入完成：新增 ${result.added}，更新 ${result.updated}，共处理 ${result.total} 道题。`);
  } catch (err) {
    logImport("导入失败：" + err.message);
  }
}

function exportJson() {
  const data = JSON.stringify(questions, null, 2);
  const blob = new Blob([data], {type: "application/json;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `题库备份_${date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function copyJson() {
  const data = JSON.stringify(questions, null, 2);
  try {
    await navigator.clipboard.writeText(data);
    logImport("已复制当前题库 JSON。");
  } catch (err) {
    $("jsonPasteArea").value = data;
    logImport("浏览器不允许直接复制，已把 JSON 放到上方输入框。");
  }
}

function clearAll() {
  if (!questions.length) return;
  const ok1 = confirm("确定清空全部题库吗？这个操作不能撤销。请先导出备份。");
  if (!ok1) return;
  const ok2 = confirm("再次确认：真的清空全部题目？");
  if (!ok2) return;
  questions = [];
  save();
  currentList = [];
  renderQuestion();
}

function loadSample() {
  const sample = [
    {
      id: "sample_001",
      type: "single",
      question: "瓷绝缘子的绝缘电阻宜用（ ）V绝缘电阻表进行测量，电阻值应大于500MΩ。",
      options: {
        A: "500",
        B: "1000",
        C: "2500",
        D: "5000"
      },
      answer: "",
      explanation: "示例题。请根据你的题库答案补充正确选项。"
    }
  ];

  const result = importQuestions(sample);
  logImport(`示例题导入完成：新增 ${result.added}，更新 ${result.updated}。`);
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

  $("importJsonBtn").addEventListener("click", importJsonFile);
  $("importPasteBtn").addEventListener("click", importPaste);
  $("clearPasteBtn").addEventListener("click", () => $("jsonPasteArea").value = "");
  $("exportJsonBtn").addEventListener("click", exportJson);
  $("copyJsonBtn").addEventListener("click", copyJson);
  $("clearAllBtn").addEventListener("click", clearAll);
  $("loadSampleBtn").addEventListener("click", loadSample);
  $("searchInput").addEventListener("input", renderBankList);

  load();
  renderQuestion();
});
