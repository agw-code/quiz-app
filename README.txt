本地刷题 PWA
================

这是一个纯前端本地刷题工具，适合部署到 GitHub Pages，也可以直接打开根目录的 index.html 使用。

核心限制
--------

1. 不需要后端。
2. 不需要账号系统。
3. 不提供、上传或内置任何正式题库。
4. 题库、设置、练习进度、收藏夹和考试记录保存在当前浏览器 localStorage 中。
5. 建议经常导出 JSON 备份，避免浏览器数据被清理后丢失。

主要功能
--------

1. 多题库管理：创建题库、查看总题数、错题数、收藏数。
2. 导入导出：JSON 文件导入、粘贴 JSON 导入、当前题库导出、全部题库备份与恢复。
3. 追加导入：可给已有题库继续导入题目，重复 id 默认跳过，也可选择更新重复题。
4. 专用刷题页：顺序练习、随机练习、分题型练习、错题本、收藏夹练习。
5. 练习进度持久化：再次进入同一题库同一练习入口时，可继续上次练习或重新开始。
6. 收藏夹分组：每个题库都有独立收藏夹，旧 isFavorite=true 会迁移到默认收藏夹。
7. 模拟考试：按题型配置数量和分值，交卷后显示可视化成绩，并保存考试快照。
8. 考试复盘与历史考试：可查看本次或历史考试的全部题、答错题、本次收藏题。
9. 设置：答对自动跳转时间、音效开关、音量、字体大小、选项乱序、清空练习进度。
10. 移动端优化：刷题页左右大热区翻题、左右滑动切题、居中 toast、紧凑首页和题库卡片、题库重命名、题库列表搜索图标展开。
11. 视觉体验：题目切换动画、主题皮肤、音效风格、轻量交互反馈，并支持减少动态效果偏好。

数据结构
--------

新版数据保存在 localStorage 的 quiz_banks_v1 中：

{
  "version": 2,
  "banks": [
    {
      "id": "...",
      "name": "...",
      "questions": [],
      "favoriteFolders": [],
      "createdAt": 0,
      "updatedAt": 0
    }
  ],
  "activeBankId": "...",
  "settings": {
    "autoNextDelay": 0.3,
    "soundEnabled": true,
    "soundVolume": "medium",
    "soundStyle": "crisp",
    "theme": "fresh",
    "fontSize": "medium",
    "shuffleOptions": false
  },
  "examRecords": [],
  "practiceSessions": {}
}

旧版 local_quiz_bank_v1 如果存在，会在首次加载时自动迁移成一个名为“默认题库”的题库。旧键不会被删除。

题目结构保持兼容：

{
  "id": "...",
  "type": "single",
  "question": "...",
  "options": {
    "A": "...",
    "B": "...",
    "C": "...",
    "D": "..."
  },
  "answer": "A",
  "explanation": "",
  "wrongCount": 0,
  "correctCount": 0,
  "isWrong": false,
  "createdAt": 0,
  "updatedAt": 0
}

新版会额外保存 isFavorite 字段用于兼容旧显示逻辑，但实际分组收藏以 favoriteFolders 为准。

考试记录 examRecords 会保存 questionSnapshots，包含题目、选项、正确答案、用户答案、得分、本次是否收藏和收藏夹 id，支持历史复盘。

本地测试
--------

可以直接打开 index.html。为了测试 PWA 和 service worker，建议使用本地静态服务器，例如：

python -m http.server 8080

然后访问：

http://localhost:8080/

部署
----

把项目根目录部署到 GitHub Pages 即可。index.html、app.js、styles.css、manifest.json、service-worker.js 都在根目录，适合 GitHub Pages 直接托管。
