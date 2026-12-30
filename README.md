# Escape-Velocities

<p align="center">
  <img src="assets/escape-velocities.jpeg" alt="Escape Velocities" width="280">
</p>

## 在线阅读

**在线阅读器（GitHub Pages）：<https://octives.github.io/Escape-Velocities/>**

在线阅读器支持书库检索与分类筛选、PDF 在线阅读、全文选中、缩放、夜间/护眼配色以及阅读进度记忆。

- 页面入口为根目录 [`index.html`](./index.html)，阅读器代码位于 [`reader/`](./reader/)（已内置 PDF.js，无需外部 CDN）。
- 向 `article/` 目录上传新的 PDF 并推送到 `main` 分支后，GitHub Actions（[`.github/workflows/pages.yml`](./.github/workflows/pages.yml)）会自动重新生成 `articles.json` 并部署到 GitHub Pages。
- 首次使用需在仓库 **Settings → Pages** 中将 **Build and deployment → Source** 设为 **GitHub Actions**（工作流已尝试自动启用）。
- 本地预览：先运行 `node scripts/generate-manifest.mjs`，再用任意静态服务器打开仓库根目录。
- 如需自定义标题、作者、简介或排序，可在 `reader/catalog.json` 中按 PDF 路径配置（见 [`scripts/generate-manifest.mjs`](./scripts/generate-manifest.mjs) 注释）。

## 关于我们

这里是逃逸速度（Escape Velocities）编辑部的一块自留地，也是一块虚拟飞地。我们将在这里上传一些汉译公开资源，由于众所周知的原因，它们无法在内网平台上发布。

然而，我们认为，这些思想与理论对于回应这个几乎同时是光怪陆离和驳杂深暗的时代有着深刻而持久的裨益。因此，它们能够以中文的形式存在本身就是一种激进性。

逃逸速度于2025年开始进行学术文献编译工作与少量原创写作，吸收了来自人文、社会与数据科学的人才参与供稿、修订和发布。我们主要关注人文社科的跨学科研究，以及它与科学技术可能产生的对话，并关注这些成果何以帮助我们理解共和国的过去与未来。
