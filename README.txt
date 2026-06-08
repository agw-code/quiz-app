本地刷题 PWA 使用说明

主要功能
1. 导入 JSON 文件或粘贴 JSON 内容。
2. 导出或复制当前题库 JSON。
3. 手动添加、编辑、搜索和删除题目。
4. 支持顺序刷题、随机刷题和只刷错题。
5. 答错后自动加入错题本，并记录正确/错误次数。
6. 支持安装为 PWA，已缓存页面可离线打开。

本地运行
- 直接双击 index.html 可以使用题库、刷题和导入导出等基础功能。
- PWA 安装、Service Worker 和离线缓存必须通过 http://localhost 或 HTTPS 测试。
- 可在本目录运行任意静态文件服务器，例如：
  python -m http.server 8000
- 然后访问 http://localhost:8000/

数据说明
- 本工具不提供、上传或内置正式题库。
- sample_questions.json 只用于说明兼容的 JSON 格式，不会被网页自动导入或离线缓存。
- 题库保存在当前浏览器的 localStorage，存储键仍为 local_quiz_bank_v1。
- 换浏览器、清理网站数据或重装系统可能导致数据丢失，建议经常导出 JSON 备份。
- 旧版题库结构继续兼容，包括 question/title、options 或 A/B/C/D、explanation/analysis/parse 等字段。

GitHub Pages
- 保持 index.html、app.js、styles.css、manifest.json、service-worker.js 和图标文件位于发布根目录。
- start_url、scope 和资源路径均使用相对路径，可部署在 GitHub Pages 的项目子路径下。
