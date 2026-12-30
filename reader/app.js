import * as pdfjsLib from './vendor/pdfjs/build/pdf.min.mjs';

/* =========================================================
   常量与基础工具
   ========================================================= */

const VENDOR_BASE = new URL('./vendor/pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = `${VENDOR_BASE}build/pdf.worker.min.mjs`;

const THEME_ORDER = ['light', 'sepia', 'dark'];
const THEME_LABELS = { light: '浅色', sepia: '护眼', dark: '夜间' };
const THEME_ICONS = {
  light:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.1M12 19.3v2.1M4.7 4.7l1.5 1.5M17.8 17.8l1.5 1.5M2.6 12h2.1M19.3 12h2.1M4.7 19.3l1.5-1.5M17.8 6.2l1.5-1.5"/></svg>',
  sepia:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5c2.5-.8 5.5-.8 8 0 2.5-.8 5.5-.8 8 0v13c-2.5-.8-5.5-.8-8 0-2.5-.8-5.5-.8-8 0v-13Z"/><path d="M12 5.5v13"/></svg>',
  dark:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/></svg>',
};

const THEME_KEY = 'ev-reader:theme';
const PROGRESS_PREFIX = 'ev-reader:progress:';
const ZOOM_MIN = 0.4;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.12;

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const $ = (id) => document.getElementById(id);
const els = {
  sidebar: $('sidebar'),
  sidebarOverlay: $('sidebarOverlay'),
  sidebarClose: $('sidebarClose'),
  menuBtn: $('menuBtn'),
  searchInput: $('searchInput'),
  categoryTabs: $('categoryTabs'),
  articleList: $('articleList'),
  sidebarCount: $('sidebarCount'),
  themeToggle: $('themeToggle'),
  libraryView: $('libraryView'),
  statCount: $('statCount'),
  libraryHeading: $('libraryHeading'),
  librarySub: $('librarySub'),
  articleGrid: $('articleGrid'),
  libraryEmpty: $('libraryEmpty'),
  readerView: $('readerView'),
  docTitle: $('docTitle'),
  prevPageBtn: $('prevPageBtn'),
  nextPageBtn: $('nextPageBtn'),
  pageInput: $('pageInput'),
  pageTotal: $('pageTotal'),
  zoomOutBtn: $('zoomOutBtn'),
  zoomInBtn: $('zoomInBtn'),
  zoomResetBtn: $('zoomResetBtn'),
  downloadLink: $('downloadLink'),
  findToggleBtn: $('findToggleBtn'),
  findBar: $('findBar'),
  findInput: $('findInput'),
  findCount: $('findCount'),
  findPrevBtn: $('findPrevBtn'),
  findNextBtn: $('findNextBtn'),
  findCaseBtn: $('findCaseBtn'),
  findCloseBtn: $('findCloseBtn'),
  progressFill: $('progressFill'),
  viewerContainer: $('viewerContainer'),
  viewer: $('viewer'),
  readerMessage: $('readerMessage'),
};

const state = {
  articles: [],
  filtered: [],
  categories: ['全部'],
  activeCategory: '全部',
  query: '',
  theme: 'light',

  // 阅读器
  currentId: null,
  currentArticle: null,
  pdf: null,
  loadingTask: null,
  docToken: 0,
  scaleToken: 0,
  pages: [],
  baseWidth: 0,
  baseHeight: 0,
  fitScale: 1,
  scale: 1,
  zoomFactor: 1,
  currentPage: 0,
  totalPages: 0,

  // 文档内关键字搜索
  search: {
    rawQuery: '',
    query: '',
    caseSensitive: false,
    matches: [],
    pageMatches: new Map(),
    activeIndex: -1,
    pendingActiveIndex: -1,
    searching: false,
    progress: 0,
    runToken: 0,
    index: null,
    indexPromise: null,
  },
};

/* =========================================================
   本地存储
   ========================================================= */

function readTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (THEME_ORDER.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyTheme(theme) {
  state.theme = THEME_ORDER.includes(theme) ? theme : 'light';
  document.documentElement.dataset.theme = state.theme;
  const label = THEME_LABELS[state.theme];
  els.themeToggle.innerHTML = THEME_ICONS[state.theme];
  els.themeToggle.title = `配色：${label}（点击切换）`;
  els.themeToggle.setAttribute('aria-label', `当前配色：${label}，点击切换`);
  try {
    localStorage.setItem(THEME_KEY, state.theme);
  } catch {
    /* ignore */
  }
}

function readProgress(id) {
  try {
    const raw = localStorage.getItem(PROGRESS_PREFIX + id);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && Number.isFinite(data.page) && data.page > 0 ? data : null;
  } catch {
    return null;
  }
}

function writeProgress(id, page, total) {
  try {
    localStorage.setItem(PROGRESS_PREFIX + id, JSON.stringify({ page, total, updatedAt: Date.now() }));
  } catch {
    /* ignore */
  }
}

/* =========================================================
   书库渲染
   ========================================================= */

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function loadManifest() {
  try {
    const res = await fetch(new URL('articles.json', document.baseURI).href, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : data.articles;
    state.articles = (Array.isArray(list) ? list : [])
      .filter((item) => item && typeof item.path === 'string')
      .map((item) => ({
        ...item,
        title: item.title || item.path.replace(/\.pdf$/i, ''),
        category: item.category || '未分类',
        url: item.url || item.path.split('/').map(encodeURIComponent).join('/'),
      }));
    const categorySet = new Set(state.articles.map((item) => item.category));
    state.categories = ['全部', ...categorySet];
    els.statCount.textContent = String(state.articles.length);
  } catch (err) {
    state.articles = [];
    state.categories = ['全部'];
    els.libraryEmpty.hidden = false;
    els.libraryEmpty.innerHTML =
      '<p class="empty-title">书库清单加载失败</p>' +
      `<p class="empty-desc">无法读取 articles.json：${esc(err && err.message ? err.message : err)}</p>`;
  }
}

function getFilteredArticles() {
  const query = state.query.trim().toLowerCase();
  return state.articles.filter((item) => {
    if (state.activeCategory !== '全部' && item.category !== state.activeCategory) return false;
    if (!query) return true;
    const haystack = `${item.title} ${item.author || ''} ${item.description || ''} ${item.category}`.toLowerCase();
    return haystack.includes(query);
  });
}

function renderTabs() {
  els.categoryTabs.innerHTML = state.categories
    .map((category) => {
      const count =
        category === '全部'
          ? state.articles.length
          : state.articles.filter((item) => item.category === category).length;
      const active = category === state.activeCategory;
      return (
        `<button class="category-tab${active ? ' is-active' : ''}" type="button" role="tab" ` +
        `aria-selected="${active}" data-category="${esc(category)}">` +
        `${esc(category)}<span class="count">${count}</span></button>`
      );
    })
    .join('');
}

function renderList() {
  state.filtered = getFilteredArticles();
  renderTabs();

  els.articleList.innerHTML = state.filtered
    .map((item) => {
      const href = `#/read/${encodeURIComponent(item.path)}`;
      const progress = readProgress(item.path);
      const badge = progress ? `<span class="read-badge">读到第 ${progress.page} 页</span>` : '';
      return (
        `<a class="article-item" href="${esc(href)}" data-article-id="${esc(item.path)}">` +
        `<span class="article-item-title">${esc(item.title)}</span>` +
        `<span class="article-item-meta"><span class="tag">${esc(item.category)}</span>${badge}</span>` +
        `</a>`
      );
    })
    .join('');

  els.articleGrid.innerHTML = state.filtered
    .map((item) => {
      const href = `#/read/${encodeURIComponent(item.path)}`;
      const progress = readProgress(item.path);
      const progressText = progress ? `<span class="read-badge">读到第 ${progress.page} 页</span>` : '';
      const author = item.author ? `<p class="card-author">${esc(item.author)}</p>` : '';
      const desc = item.description ? `<p class="card-desc">${esc(item.description)}</p>` : '';
      return (
        `<article class="card" data-href="${esc(href)}" tabindex="-1">` +
        `<div class="card-top"><span class="tag">${esc(item.category)}</span>` +
        `<span class="card-size">${esc(formatSize(item.size))}${progressText ? ' · ' : ''}${progressText}</span></div>` +
        `<h3 class="card-title">${esc(item.title)}</h3>${author}${desc}` +
        `<div class="card-foot">` +
        `<a class="btn btn-primary" href="${esc(href)}">开始阅读</a>` +
        `<a class="btn btn-ghost" href="${esc(item.url)}" download>下载 PDF</a>` +
        `</div></article>`
      );
    })
    .join('');

  const query = state.query.trim();
  els.libraryHeading.textContent = state.activeCategory === '全部' ? '全部文献' : state.activeCategory;
  els.librarySub.textContent = query
    ? `搜索“${query}” · ${state.filtered.length} 篇`
    : `${state.filtered.length} 篇`;
  els.sidebarCount.textContent = `共 ${state.filtered.length} 篇`;

  const empty = state.filtered.length === 0 && state.articles.length > 0;
  els.libraryEmpty.hidden = !empty;
  if (empty) {
    els.libraryEmpty.innerHTML =
      '<p class="empty-title">没有找到相关文献</p><p class="empty-desc">试试更换关键词或切换分类。</p>';
  }

  updateSidebarActive();
}

function updateSidebarActive() {
  els.articleList.querySelectorAll('.article-item').forEach((node) => {
    const active = node.dataset.articleId === state.currentId;
    node.classList.toggle('is-active', active);
    if (active) node.setAttribute('aria-current', 'page');
    else node.removeAttribute('aria-current');
  });
}

/* =========================================================
   侧栏交互
   ========================================================= */

function openSidebar() {
  els.sidebar.classList.add('is-open');
  els.sidebarOverlay.hidden = false;
  els.menuBtn.setAttribute('aria-expanded', 'true');
}

function closeSidebar() {
  els.sidebar.classList.remove('is-open');
  els.sidebarOverlay.hidden = true;
  els.menuBtn.setAttribute('aria-expanded', 'false');
}

/* =========================================================
   路由
   ========================================================= */

function parseRoute() {
  const hash = location.hash || '';
  const match = hash.match(/^#\/read\/([^?]+)(?:\?(.*))?$/);
  if (!match) return { name: 'library' };
  let path;
  try {
    path = decodeURIComponent(match[1]);
  } catch {
    return { name: 'library' };
  }
  const params = new URLSearchParams(match[2] || '');
  const page = parseInt(params.get('page') || '', 10);
  return { name: 'read', path, page: Number.isFinite(page) && page > 0 ? page : null };
}

function handleRoute() {
  const route = parseRoute();
  if (route.name === 'read') {
    const article = state.articles.find((item) => item.path === route.path);
    if (!article) {
      showLibrary();
      return;
    }
    if (state.currentId === article.id && state.pdf) {
      if (route.page) goToPage(route.page);
      return;
    }
    openArticle(article, route.page);
  } else {
    showLibrary();
  }
}

function showLibrary() {
  if (state.currentId) {
    saveProgressNow();
    resetReader();
    state.currentId = null;
    state.currentArticle = null;
  }
  els.readerView.hidden = true;
  els.libraryView.hidden = false;
  document.title = '逃逸速度 · 阅览室';
  updateSidebarActive();
  renderList();
  closeSidebar();
}

/* =========================================================
   阅读器核心
   ========================================================= */

function showMessage(html) {
  els.readerMessage.innerHTML = html;
  els.readerMessage.hidden = false;
}

function hideMessage() {
  els.readerMessage.hidden = true;
  els.readerMessage.innerHTML = '';
}

function showLoading(article) {
  showMessage(
    '<div class="msg-card"><div class="msg-spinner"></div>' +
      '<p class="msg-title">正在加载文档</p>' +
      `<p class="msg-desc">${esc(article.title)}</p></div>`
  );
}

function showReaderError(err) {
  const message = err && err.message ? err.message : '无法读取该文档';
  const url = state.currentArticle ? state.currentArticle.url : '#';
  showMessage(
    '<div class="msg-card"><p class="msg-title">文档加载失败</p>' +
      `<p class="msg-desc">${esc(message)}</p>` +
      '<div class="msg-actions">' +
      '<button class="btn btn-primary" type="button" data-action="retry">重新加载</button>' +
      `<a class="btn btn-ghost" href="${esc(url)}" download>下载 PDF</a>` +
      '</div></div>'
  );
}

function resetReader() {
  state.docToken++;
  state.scaleToken++;
  if (state.loadingTask) {
    const task = state.loadingTask;
    state.loadingTask = null;
    try {
      task.destroy();
    } catch {
      /* ignore */
    }
  }
  if (state.pdf) {
    const doc = state.pdf;
    state.pdf = null;
    try {
      doc.destroy();
    } catch {
      /* ignore */
    }
  }
  for (const page of state.pages) unmountPage(page);
  state.pages = [];
  renderQueue.length = 0;
  resetSearch();
  els.viewer.replaceChildren();
  state.baseWidth = 0;
  state.baseHeight = 0;
  state.fitScale = 1;
  state.scale = 1;
  state.zoomFactor = 1;
  state.totalPages = 0;
  state.currentPage = 0;
  updateZoomUI();
  syncPageUI();
}

function computeFitScale() {
  if (!state.baseWidth) return 1;
  const style = getComputedStyle(els.viewer);
  const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const available = Math.max(200, els.viewerContainer.clientWidth - padX);
  return clamp(available / state.baseWidth, 0.2, 4);
}

function layoutPage(page) {
  page.width = Math.max(1, Math.round(page.size.width * state.scale));
  page.height = Math.max(1, Math.round(page.size.height * state.scale));
  page.el.style.width = `${page.width}px`;
  page.el.style.height = `${page.height}px`;
  page.el.style.setProperty('--total-scale-factor', String(state.scale));
  page.el.style.setProperty('--scale-factor', String(state.scale));
}

function updatePageOffsets() {
  const style = getComputedStyle(els.viewer);
  const gap = parseFloat(style.rowGap) || 0;
  const padTop = parseFloat(style.paddingTop) || 0;
  let y = padTop;
  for (const page of state.pages) {
    page.top = y;
    y += page.height + gap;
  }
}

function getAnchor() {
  if (!state.pages.length) return null;
  const top = els.viewerContainer.scrollTop;
  let index = 0;
  for (let i = 0; i < state.pages.length; i++) {
    if (state.pages[i].top <= top) index = i;
    else break;
  }
  const page = state.pages[index];
  const height = Math.max(1, page.height);
  return { index, frac: (top - page.top) / height };
}

function restoreAnchor(anchor) {
  if (!anchor) return;
  const page = state.pages[anchor.index];
  if (!page) return;
  els.viewerContainer.scrollTop = Math.max(0, page.top + anchor.frac * page.height);
}

function updateZoomUI() {
  els.zoomResetBtn.textContent = `${Math.round(state.zoomFactor * 100)}%`;
  els.zoomOutBtn.disabled = state.zoomFactor <= ZOOM_MIN + 0.001;
  els.zoomInBtn.disabled = state.zoomFactor >= ZOOM_MAX - 0.001;
}

function syncPageUI() {
  const total = state.totalPages || 1;
  const current = state.currentPage || 1;
  els.pageInput.value = String(current);
  els.pageTotal.textContent = `/ ${total}`;
  const ratio = state.totalPages > 1 ? (current - 1) / (state.totalPages - 1) : state.totalPages ? 1 : 0;
  els.progressFill.style.width = `${clamp(ratio * 100, 0, 100)}%`;
  els.prevPageBtn.disabled = current <= 1;
  els.nextPageBtn.disabled = current >= total;
}

function relayout(anchor) {
  state.scale = state.fitScale * state.zoomFactor;
  state.scaleToken++;
  for (const page of state.pages) {
    unmountPage(page);
    layoutPage(page);
  }
  updatePageOffsets();
  restoreAnchor(anchor);
  updateZoomUI();
  updateVisiblePages();
}

function setZoomFactor(factor) {
  if (!state.pdf || !state.pages.length) return;
  factor = clamp(factor, ZOOM_MIN, ZOOM_MAX);
  if (Math.abs(factor - state.zoomFactor) < 0.001) return;
  const anchor = getAnchor();
  state.zoomFactor = factor;
  relayout(anchor);
}

function zoomIn() {
  setZoomFactor(state.zoomFactor * ZOOM_STEP);
}

function zoomOut() {
  setZoomFactor(state.zoomFactor / ZOOM_STEP);
}

function resetZoom() {
  if (!state.pdf || !state.pages.length) return;
  if (Math.abs(state.zoomFactor - 1) < 0.001) return;
  const anchor = getAnchor();
  state.zoomFactor = 1;
  relayout(anchor);
}

function goToPage(num, { scroll = true } = {}) {
  if (!state.pdf || !state.pages.length) return;
  num = clamp(Math.round(num), 1, state.totalPages);
  state.currentPage = num;
  syncPageUI();
  if (scroll) {
    const target = state.pages[num - 1];
    if (target) els.viewerContainer.scrollTop = Math.max(0, target.top - 8);
    updateVisiblePages();
  }
  persistPageState();
}

function persistPageState() {
  if (!state.currentId || !state.pdf) return;
  const hash = `#/read/${encodeURIComponent(state.currentId)}?page=${state.currentPage}`;
  if (location.hash !== hash) {
    try {
      history.replaceState(null, '', hash);
    } catch {
      /* ignore */
    }
  }
  scheduleProgressSave();
}

let progressTimer = 0;

function scheduleProgressSave() {
  clearTimeout(progressTimer);
  progressTimer = setTimeout(saveProgressNow, 300);
}

function saveProgressNow() {
  clearTimeout(progressTimer);
  progressTimer = 0;
  if (!state.currentId || !state.pdf || !state.totalPages || !state.currentPage) return;
  writeProgress(state.currentId, state.currentPage, state.totalPages);
}

/* ---------- 页面渲染队列 ---------- */

const renderQueue = [];
let renderQueueRunning = false;

function isNearViewport(page) {
  const scrollTop = els.viewerContainer.scrollTop;
  const viewHeight = els.viewerContainer.clientHeight;
  return page.top + page.height > scrollTop - 700 && page.top < scrollTop + viewHeight + 700;
}

function ensureRendered(page) {
  if (page.rendered || page.rendering || page.queued) return;
  page.queued = true;
  renderQueue.push(page);
  drainRenderQueue();
}

async function drainRenderQueue() {
  if (renderQueueRunning) return;
  renderQueueRunning = true;
  try {
    while (renderQueue.length) {
      const page = renderQueue.shift();
      if (!page) continue;
      page.queued = false;
      if (page.docToken !== state.docToken || page.rendered || page.rendering) continue;
      if (!isNearViewport(page)) continue;
      await renderPage(page);
    }
  } finally {
    renderQueueRunning = false;
  }
}

async function renderPage(page) {
  const doc = state.pdf;
  if (!doc) return;
  const docToken = state.docToken;
  const scaleToken = state.scaleToken;
  const scale = state.scale;
  const gen = ++page.gen;
  page.rendering = true;
  page.el.classList.add('is-rendering');

  try {
    const pdfPage = await doc.getPage(page.num);
    if (docToken !== state.docToken || scaleToken !== state.scaleToken || gen !== page.gen) return;

    const viewport = pdfPage.getViewport({ scale });
    const dpr = getRenderPixelRatio(viewport);
    const canvas = document.createElement('canvas');
    canvas.className = 'page-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
    canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
    const ctx = canvas.getContext('2d', { alpha: false });

    const task = pdfPage.render({
      canvasContext: ctx,
      viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
    });
    page.task = task;
    try {
      await task.promise;
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      throw err;
    }
    page.task = null;
    if (docToken !== state.docToken || scaleToken !== state.scaleToken || gen !== page.gen) return;

    const textDiv = document.createElement('div');
    textDiv.className = 'textLayer';
    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: pdfPage.streamTextContent(),
      container: textDiv,
      viewport,
    });
    page.textLayer = textLayer;
    page.el.replaceChildren(canvas, textDiv);
    page.canvas = canvas;
    page.rendered = true;
    page.el.classList.remove('is-rendering');
    page.el.classList.add('is-rendered');

    try {
      await textLayer.render();
    } catch (err) {
      if (!err || err.name !== 'AbortException') {
        console.warn('[reader] 文本层渲染失败：', err);
      }
      return;
    }
    if (docToken !== state.docToken || gen !== page.gen) return;
    page.spans = textLayer.textDivs.filter((el) => el.textContent !== '');
    page.spanTexts = page.spans.map((el) => el.textContent);
    page.textReady = true;
    applyHighlights(page);

    const search = state.search;
    if (search.pendingActiveIndex >= 0 && search.activeIndex === search.pendingActiveIndex) {
      const match = search.matches[search.activeIndex];
      if (match && match.page === page.num) {
        search.pendingActiveIndex = -1;
        scrollToMatch(page, match);
      }
    }
  } catch (err) {
    if (docToken === state.docToken) {
      console.warn('[reader] 页面渲染失败：', err);
    }
  } finally {
    if (gen === page.gen) {
      page.rendering = false;
      page.queued = false;
      page.el.classList.remove('is-rendering');
    }
  }
}

function unmountPage(page) {
  page.gen++;
  if (page.task) {
    try {
      page.task.cancel();
    } catch {
      /* ignore */
    }
    page.task = null;
  }
  if (page.textLayer) {
    try {
      page.textLayer.cancel();
    } catch {
      /* ignore */
    }
    page.textLayer = null;
  }
  page.canvas = null;
  page.spans = null;
  page.spanTexts = null;
  page.textReady = false;
  page.rendered = false;
  page.rendering = false;
  page.queued = false;
  page.el.classList.remove('is-ready', 'is-rendered', 'is-rendering');
  page.el.replaceChildren();
}

function updateVisiblePages() {
  if (!state.pdf || !state.pages.length) return;
  const container = els.viewerContainer;
  const scrollTop = container.scrollTop;
  const viewHeight = container.clientHeight;
  const probe = scrollTop + 24;
  let current = 1;

  for (const page of state.pages) {
    const top = page.top;
    const height = page.height;
    if (top <= probe) current = page.num;

    const near = top + height > scrollTop - 700 && top < scrollTop + viewHeight + 700;
    if (near) {
      ensureRendered(page);
    } else if (page.rendered || page.rendering) {
      if (top + height < scrollTop - 2200 || top > scrollTop + viewHeight + 2200) {
        unmountPage(page);
      }
    }
  }

  if (current !== state.currentPage) {
    state.currentPage = current;
    syncPageUI();
    persistPageState();
  }
}

let scrollRaf = 0;

function onViewerScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    updateVisiblePages();
  });
}

/* ---------- 打开文档 ---------- */

const MAX_CANVAS_PIXELS = 4_200_000;
const MAX_DEVICE_PIXEL_RATIO = 3;

function getRenderPixelRatio(viewport) {
  // 手机高 DPR 屏幕保留到 3x，用像素总量上限只约束大画布，避免移动端文字发虚
  const baseDpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
  const pixels = viewport.width * viewport.height * baseDpr * baseDpr;
  if (pixels <= MAX_CANVAS_PIXELS) return baseDpr;
  return Math.max(0.75, baseDpr * Math.sqrt(MAX_CANVAS_PIXELS / pixels));
}

async function refinePageSizes(doc, token, baseSize) {
  const total = doc.numPages;
  if (total <= 1) return;
  const batchSize = 8;
  for (let start = 2; start <= total; start += batchSize) {
    if (token !== state.docToken) return;
    const end = Math.min(total, start + batchSize - 1);
    const tasks = [];
    for (let i = start; i <= end; i++) {
      tasks.push(
        doc
          .getPage(i)
          .then((pdfPage) => {
            const viewport = pdfPage.getViewport({ scale: 1 });
            return { index: i - 1, width: viewport.width, height: viewport.height };
          })
          .catch(() => null)
      );
    }
    const results = await Promise.all(tasks);
    if (token !== state.docToken) return;

    let changed = false;
    for (const result of results) {
      if (!result) continue;
      const page = state.pages[result.index];
      if (!page) continue;
      const size = result.width && result.height ? { width: result.width, height: result.height } : baseSize;
      if (Math.abs(size.width - page.size.width) > 0.5 || Math.abs(size.height - page.size.height) > 0.5) {
        const anchor = getAnchor();
        page.size = size;
        if (page.rendered || page.rendering || page.queued) unmountPage(page);
        layoutPage(page);
        updatePageOffsets();
        restoreAnchor(anchor);
        changed = true;
      }
    }
    if (changed) {
      updateVisiblePages();
    }
  }
}

async function openArticle(article, pageParam) {
  if (state.currentId && state.pdf) saveProgressNow();
  closeSidebar();

  state.currentId = article.id;
  state.currentArticle = article;
  els.libraryView.hidden = true;
  els.readerView.hidden = false;
  els.docTitle.textContent = article.title;
  els.docTitle.title = article.title;
  document.title = `${article.title} · 逃逸速度阅览室`;
  els.downloadLink.href = article.url;
  els.downloadLink.setAttribute('download', `${article.title}.pdf`);
  els.viewerContainer.scrollTop = 0;
  updateSidebarActive();

  const activeItem = els.articleList.querySelector('.article-item.is-active');
  if (activeItem) activeItem.scrollIntoView({ block: 'nearest' });

  resetReader();
  const token = state.docToken;
  showLoading(article);

  let loadingTask;
  try {
    loadingTask = pdfjsLib.getDocument({
      url: new URL(article.url, document.baseURI).href,
      cMapUrl: `${VENDOR_BASE}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${VENDOR_BASE}standard_fonts/`,
      wasmUrl: `${VENDOR_BASE}wasm/`,
    });
  } catch (err) {
    showReaderError(err);
    return;
  }
  state.loadingTask = loadingTask;

  loadingTask.onPassword = (updatePassword, reason) => {
    if (token !== state.docToken) return;
    const promptText =
      reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
        ? '密码错误，请重新输入该 PDF 的打开密码：'
        : '该 PDF 受密码保护，请输入打开密码：';
    const password = window.prompt(promptText);
    if (password === null || password === '') {
      try {
        loadingTask.destroy();
      } catch {
        /* ignore */
      }
      return;
    }
    updatePassword(password);
  };

  try {
    const doc = await loadingTask.promise;
    if (token !== state.docToken) {
      doc.destroy();
      return;
    }
    state.pdf = doc;
    state.totalPages = doc.numPages;

    const firstPdfPage = await doc.getPage(1);
    if (token !== state.docToken) return;
    const firstViewport = firstPdfPage.getViewport({ scale: 1 });
    const baseSize = { width: firstViewport.width, height: firstViewport.height };

    state.baseWidth = baseSize.width;
    state.baseHeight = baseSize.height;
    state.fitScale = computeFitScale();
    state.zoomFactor = 1;
    state.scale = state.fitScale;
    state.scaleToken++;

    const fragment = document.createDocumentFragment();
    state.pages = Array.from({ length: doc.numPages }, (_, index) => {
      const el = document.createElement('div');
      el.className = 'page';
      el.dataset.pageNumber = String(index + 1);
      el.setAttribute('aria-label', `第 ${index + 1} 页`);
      const page = {
        num: index + 1,
        el,
        size: baseSize,
        width: 0,
        height: 0,
        top: 0,
        rendered: false,
        rendering: false,
        queued: false,
        gen: 0,
        task: null,
        textLayer: null,
        canvas: null,
        spans: null,
        spanTexts: null,
        textReady: false,
        docToken: token,
      };
      layoutPage(page);
      fragment.append(el);
      return page;
    });
    updatePageOffsets();
    els.viewer.replaceChildren(fragment);
    updateZoomUI();
    hideMessage();

    const saved = readProgress(article.id);
    let startPage = pageParam || (saved ? saved.page : 1);
    startPage = clamp(startPage, 1, doc.numPages);
    state.currentPage = startPage;
    syncPageUI();

    requestAnimationFrame(() => {
      if (token !== state.docToken) return;
      const target = state.pages[startPage - 1];
      if (target) els.viewerContainer.scrollTop = Math.max(0, target.top - 8);
      updateVisiblePages();
    });

    // 空闲时在后台补齐其余页面的真实尺寸；多数学术 PDF 页面尺寸一致，首屏无需等待
    const startRefine = () => {
      refinePageSizes(doc, token, baseSize).catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(startRefine, { timeout: 1500 });
    } else {
      setTimeout(startRefine, 300);
    }
  } catch (err) {
    if (token !== state.docToken) return;
    if (err && (err.name === 'RenderingCancelledException' || err.name === 'AbortException')) return;
    showReaderError(err);
  }
}

/* =========================================================
   文档内关键字搜索
   ========================================================= */

let findTimer = 0;

const LATIN_WORD = /[A-Za-z0-9]/;

function isLatinWordChar(ch) {
  return !!ch && LATIN_WORD.test(ch);
}

function normalizeQuery(raw, caseSensitive) {
  const collapsed = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
  return caseSensitive ? collapsed : collapsed.toLowerCase();
}

/**
 * 把一页的文本项拼接成用于检索的字符串。
 * 只按「连续非空白字符段」记录文本项与原始下标（而非逐字符记录），
 * 既能把命中位置映射回 TextLayer 中的 span，又能显著降低大文档的内存占用。
 */
function buildPageIndex(pageNum, textContent) {
  const items = (textContent && textContent.items) || [];
  const segments = [];
  let text = '';
  let lower = '';
  let itemOrder = -1;
  let prevChar = '';
  let lastSpace = true;
  let openSegment = null;

  const closeSegment = () => {
    if (!openSegment) return;
    openSegment.e = text.length;
    if (openSegment.e > openSegment.s) segments.push(openSegment);
    openSegment = null;
  };

  const emitSpace = () => {
    if (!lastSpace && text.length > 0) {
      closeSegment();
      text += ' ';
      lower += ' ';
      lastSpace = true;
    }
  };

  for (const item of items) {
    const raw = typeof item.str === 'string' ? item.str : '';
    if (raw === '') continue;
    itemOrder++;
    closeSegment();

    let firstChar = '';
    for (let i = 0; i < raw.length; i++) {
      if (!/\s/.test(raw[i])) {
        firstChar = raw[i];
        break;
      }
    }
    if (firstChar && isLatinWordChar(prevChar) && isLatinWordChar(firstChar)) {
      emitSpace();
    }

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (/\s/.test(ch)) {
        emitSpace();
        continue;
      }
      if (!openSegment) {
        openSegment = { s: text.length, e: 0, item: itemOrder, raw: i };
      }
      const lc = ch.toLowerCase();
      text += ch;
      lower += lc.length === 1 ? lc : ch;
      lastSpace = false;
      prevChar = ch;
    }
  }
  closeSegment();

  return { num: pageNum, text, lower, segments };
}

function findMatches(index, query, caseSensitive) {
  const matches = [];
  if (!query) return matches;
  const needle = caseSensitive ? query : query.toLowerCase();
  for (const pageIndex of index) {
    const haystack = caseSensitive ? pageIndex.text : pageIndex.lower;
    let from = 0;
    while (from <= haystack.length - needle.length) {
      const at = haystack.indexOf(needle, from);
      if (at === -1) break;
      matches.push({ page: pageIndex.num, start: at, end: at + needle.length });
      from = at + needle.length;
    }
  }
  return matches;
}

function getMatchRanges(pageIndex, match) {
  const byItem = new Map();
  const segments = pageIndex.segments;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.e <= match.start) continue;
    if (seg.s >= match.end) break;
    const from = Math.max(seg.s, match.start);
    const to = Math.min(seg.e, match.end);
    const rawStart = seg.raw + (from - seg.s);
    const rawEnd = seg.raw + (to - seg.s);
    const range = byItem.get(seg.item);
    if (!range) {
      byItem.set(seg.item, { start: rawStart, end: rawEnd });
    } else {
      if (rawStart < range.start) range.start = rawStart;
      if (rawEnd > range.end) range.end = rawEnd;
    }
  }
  return byItem;
}

async function ensureSearchIndex(docToken) {
  const s = state.search;
  if (s.index) return s.index;
  if (s.indexPromise) return s.indexPromise;
  const doc = state.pdf;
  if (!doc) return null;
  const total = state.totalPages;
  const promise = (async () => {
    const index = new Array(total);
    const batchSize = 4;
    for (let start = 1; start <= total; start += batchSize) {
      if (docToken !== state.docToken) return null;
      const end = Math.min(total, start + batchSize - 1);
      const tasks = [];
      for (let i = start; i <= end; i++) {
        const pageNum = i;
        tasks.push(
          doc
            .getPage(pageNum)
            .then((pdfPage) => pdfPage.getTextContent())
            .then((textContent) => {
              if (docToken !== state.docToken) return;
              index[pageNum - 1] = buildPageIndex(pageNum, textContent);
            })
        );
      }
      await Promise.all(tasks);
      if (docToken !== state.docToken) return null;
      s.progress = end;
      if (s.searching) updateFindUI();
    }
    if (docToken !== state.docToken) return null;
    s.index = index;
    return index;
  })();
  s.indexPromise = promise;
  try {
    return await promise;
  } finally {
    if (s.indexPromise === promise) s.indexPromise = null;
  }
}

function applyHighlights(page) {
  if (!page.spans || !page.spanTexts) return;
  for (let i = 0; i < page.spans.length; i++) {
    const span = page.spans[i];
    if (span.firstElementChild) span.textContent = page.spanTexts[i];
  }
  const s = state.search;
  if (!s.query || !s.matches.length || !s.pageMatches || !s.index) return;
  const entries = s.pageMatches.get(page.num);
  if (!entries || !entries.length) return;
  const pageIndex = s.index[page.num - 1];
  if (!pageIndex) return;

  const byItem = new Map();
  for (const entry of entries) {
    const ranges = getMatchRanges(pageIndex, entry.match);
    for (const [item, range] of ranges) {
      let list = byItem.get(item);
      if (!list) {
        list = [];
        byItem.set(item, list);
      }
      list.push({ start: range.start, end: range.end, current: entry.matchIndex === s.activeIndex });
    }
  }

  for (const [item, ranges] of byItem) {
    const span = page.spans[item];
    if (!span) continue;
    const original = page.spanTexts[item];
    ranges.sort((a, b) => a.start - b.start);
    const fragment = document.createDocumentFragment();
    let pos = 0;
    for (const range of ranges) {
      const start = clamp(range.start, pos, original.length);
      const end = clamp(range.end, start, original.length);
      if (start > pos) fragment.append(original.slice(pos, start));
      if (end > start) {
        const mark = document.createElement('mark');
        mark.className = range.current ? 'ev-search-hit is-current' : 'ev-search-hit';
        mark.textContent = original.slice(start, end);
        fragment.append(mark);
        pos = end;
      }
    }
    if (pos < original.length) fragment.append(original.slice(pos));
    span.replaceChildren(fragment);
  }
}

function refreshRenderedHighlights() {
  for (const page of state.pages) {
    if (page.textReady) applyHighlights(page);
  }
}

function scrollToMatch(page, match) {
  const s = state.search;
  const container = els.viewerContainer;
  if (!page.textReady) {
    s.pendingActiveIndex = s.activeIndex;
    if (page.rendered && !page.rendering) unmountPage(page);
    const top = Math.max(0, page.top - 8);
    if (Math.abs(container.scrollTop - top) > 1) container.scrollTop = top;
    updateVisiblePages();
    ensureRendered(page);
    return;
  }
  s.pendingActiveIndex = -1;
  const mark = page.el.querySelector('mark.ev-search-hit.is-current');
  if (!mark) return;
  const cRect = container.getBoundingClientRect();
  const mRect = mark.getBoundingClientRect();
  const target =
    container.scrollTop + (mRect.top - cRect.top) - container.clientHeight * 0.35 + mRect.height / 2;
  container.scrollTop = Math.max(0, target);
  updateVisiblePages();
}

function setActiveMatch(idx, { scroll = true, wrap = true } = {}) {
  const s = state.search;
  const len = s.matches.length;
  if (!len) {
    s.activeIndex = -1;
    s.pendingActiveIndex = -1;
    updateFindUI();
    return;
  }
  idx = wrap ? ((idx % len) + len) % len : clamp(idx, 0, len - 1);
  s.activeIndex = idx;
  updateFindUI();
  refreshRenderedHighlights();
  const match = s.matches[idx];
  if (!match) return;
  const page = state.pages[match.page - 1];
  if (page && scroll) scrollToMatch(page, match);
}

async function runSearch() {
  const s = state.search;
  const docToken = state.docToken;
  const runToken = ++s.runToken;
  const query = normalizeQuery(s.rawQuery, s.caseSensitive);
  s.query = query;

  if (!query || !state.pdf) {
    s.matches = [];
    s.pageMatches = new Map();
    s.activeIndex = -1;
    s.pendingActiveIndex = -1;
    s.searching = false;
    s.progress = 0;
    refreshRenderedHighlights();
    updateFindUI();
    return;
  }

  s.searching = true;
  s.progress = 0;
  updateFindUI();

  let index;
  try {
    index = await ensureSearchIndex(docToken);
  } catch (err) {
    if (runToken === s.runToken && docToken === state.docToken) {
      s.searching = false;
      s.matches = [];
      s.pageMatches = new Map();
      updateFindUI();
      console.warn('[reader] 全文检索失败：', err);
    }
    return;
  }
  if (runToken !== s.runToken || docToken !== state.docToken || !index) return;

  const matches = findMatches(index, query, s.caseSensitive);
  const pageMatches = new Map();
  matches.forEach((match, matchIndex) => {
    let list = pageMatches.get(match.page);
    if (!list) {
      list = [];
      pageMatches.set(match.page, list);
    }
    list.push({ match, matchIndex });
  });

  s.matches = matches;
  s.pageMatches = pageMatches;
  s.searching = false;
  s.pendingActiveIndex = -1;
  if (matches.length) {
    setActiveMatch(0);
  } else {
    s.activeIndex = -1;
    updateFindUI();
    refreshRenderedHighlights();
  }
}

function updateFindUI() {
  const s = state.search;
  const hasMatches = s.matches.length > 0;
  if (s.searching) {
    els.findCount.textContent = s.progress > 0 ? `搜索中 ${s.progress}/${state.totalPages}` : '搜索中…';
  } else if (!s.query) {
    els.findCount.textContent = '';
  } else if (hasMatches) {
    els.findCount.textContent = `${s.activeIndex + 1} / ${s.matches.length}`;
  } else {
    els.findCount.textContent = '无结果';
  }
  els.findPrevBtn.disabled = !hasMatches;
  els.findNextBtn.disabled = !hasMatches;
  els.findCaseBtn.classList.toggle('is-active', s.caseSensitive);
  els.findCaseBtn.setAttribute('aria-pressed', String(s.caseSensitive));
}

function openFind() {
  if (!state.pdf) return;
  els.findBar.hidden = false;
  els.findToggleBtn.classList.add('is-active');
  els.findInput.focus();
  els.findInput.select();
  if (state.search.rawQuery && !state.search.matches.length && !state.search.searching) {
    runSearch();
  }
}

function closeFind() {
  if (els.findBar.hidden) return;
  els.findBar.hidden = true;
  els.findToggleBtn.classList.remove('is-active');
  clearTimeout(findTimer);
  const s = state.search;
  s.runToken++;
  s.rawQuery = '';
  s.query = '';
  s.matches = [];
  s.pageMatches = new Map();
  s.activeIndex = -1;
  s.pendingActiveIndex = -1;
  s.searching = false;
  s.progress = 0;
  els.findInput.value = '';
  refreshRenderedHighlights();
  updateFindUI();
}

function resetSearch() {
  closeFind();
  const s = state.search;
  s.runToken++;
  s.rawQuery = '';
  s.query = '';
  s.matches = [];
  s.pageMatches = new Map();
  s.activeIndex = -1;
  s.pendingActiveIndex = -1;
  s.searching = false;
  s.progress = 0;
  s.index = null;
  s.indexPromise = null;
  els.findInput.value = '';
  updateFindUI();
}

/* =========================================================
   事件绑定
   ========================================================= */

let resizeTimer = 0;

function handleResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!state.pdf || !state.pages.length || els.readerView.hidden) return;
    const anchor = getAnchor();
    const newFit = computeFitScale();
    if (Math.abs(newFit - state.fitScale) < 0.0005) return;
    state.fitScale = newFit;
    relayout(anchor);
  }, 120);
}

function commitPageInput() {
  const value = parseInt(els.pageInput.value.trim(), 10);
  if (Number.isFinite(value) && value >= 1 && value <= state.totalPages) {
    goToPage(value);
  } else {
    els.pageInput.value = String(state.currentPage || 1);
  }
}

function bindEvents() {
  // 侧栏
  els.menuBtn.addEventListener('click', openSidebar);
  els.sidebarClose.addEventListener('click', closeSidebar);
  els.sidebarOverlay.addEventListener('click', closeSidebar);
  els.articleList.addEventListener('click', (event) => {
    if (event.target.closest('.article-item')) closeSidebar();
  });
  els.searchInput.addEventListener('input', () => {
    state.query = els.searchInput.value;
    renderList();
  });
  els.categoryTabs.addEventListener('click', (event) => {
    const tab = event.target.closest('.category-tab');
    if (!tab) return;
    state.activeCategory = tab.dataset.category || '全部';
    renderList();
  });

  // 书库卡片
  els.articleGrid.addEventListener('click', (event) => {
    if (event.target.closest('a, button')) return;
    const card = event.target.closest('.card');
    if (card && card.dataset.href) location.hash = card.dataset.href;
  });

  // 主题
  els.themeToggle.addEventListener('click', () => {
    const index = THEME_ORDER.indexOf(state.theme);
    applyTheme(THEME_ORDER[(index + 1) % THEME_ORDER.length]);
  });

  // 阅读器工具栏
  els.prevPageBtn.addEventListener('click', () => goToPage(state.currentPage - 1));
  els.nextPageBtn.addEventListener('click', () => goToPage(state.currentPage + 1));
  els.zoomInBtn.addEventListener('click', zoomIn);
  els.zoomOutBtn.addEventListener('click', zoomOut);
  els.zoomResetBtn.addEventListener('click', resetZoom);
  els.pageInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitPageInput();
      els.pageInput.blur();
    } else if (event.key === 'Escape') {
      els.pageInput.value = String(state.currentPage || 1);
      els.pageInput.blur();
    }
  });
  els.pageInput.addEventListener('blur', () => {
    if (state.pdf) commitPageInput();
  });

  // 文档内关键字搜索
  els.findToggleBtn.addEventListener('click', () => {
    if (els.findBar.hidden) openFind();
    else closeFind();
  });
  els.findCloseBtn.addEventListener('click', closeFind);
  els.findPrevBtn.addEventListener('click', () => setActiveMatch(state.search.activeIndex - 1));
  els.findNextBtn.addEventListener('click', () => setActiveMatch(state.search.activeIndex + 1));
  els.findCaseBtn.addEventListener('click', () => {
    state.search.caseSensitive = !state.search.caseSensitive;
    updateFindUI();
    if (state.search.rawQuery.trim()) {
      clearTimeout(findTimer);
      runSearch();
    }
  });
  els.findInput.addEventListener('input', () => {
    state.search.rawQuery = els.findInput.value;
    clearTimeout(findTimer);
    findTimer = setTimeout(runSearch, 220);
  });
  els.findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      clearTimeout(findTimer);
      const s = state.search;
      const pendingQuery = normalizeQuery(els.findInput.value, s.caseSensitive);
      if (s.searching || pendingQuery !== s.query || !s.matches.length) {
        s.rawQuery = els.findInput.value;
        runSearch();
        return;
      }
      setActiveMatch(s.activeIndex + (event.shiftKey ? -1 : 1));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFind();
    }
  });

  // 重试按钮（事件委托）
  els.readerMessage.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="retry"]');
    if (!button || !state.currentArticle) return;
    openArticle(state.currentArticle, state.currentPage || null);
  });

  // 滚动与缩放
  els.viewerContainer.addEventListener('scroll', onViewerScroll, { passive: true });
  els.viewerContainer.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey || !state.pdf) return;
      event.preventDefault();
      setZoomFactor(state.zoomFactor * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    },
    { passive: false }
  );

  window.addEventListener('resize', handleResize);
  window.addEventListener('hashchange', handleRoute);
  window.addEventListener('pagehide', saveProgressNow);
  window.addEventListener('beforeunload', saveProgressNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveProgressNow();
  });

  // 键盘快捷键
  document.addEventListener('keydown', (event) => {
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      (event.key === 'f' || event.key === 'F')
    ) {
      if (!els.readerView.hidden && state.pdf) {
        event.preventDefault();
        openFind();
      }
      return;
    }
    if (event.key === 'Escape' && els.sidebar.classList.contains('is-open')) {
      closeSidebar();
      return;
    }
    if (event.key === 'Escape' && !els.findBar.hidden) {
      closeFind();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]')) return;

    if (els.readerView.hidden) {
      if (event.key === '/') {
        event.preventDefault();
        if (window.matchMedia('(max-width: 900px)').matches) openSidebar();
        els.searchInput.focus();
      }
      return;
    }
    if (!state.pdf) return;
    if (event.key === '/') {
      event.preventDefault();
      openFind();
      return;
    }

    switch (event.key) {
      case 'ArrowLeft':
      case 'PageUp':
        event.preventDefault();
        goToPage(state.currentPage - 1);
        break;
      case 'ArrowRight':
      case 'PageDown':
        event.preventDefault();
        goToPage(state.currentPage + 1);
        break;
      case 'Home':
        event.preventDefault();
        goToPage(1);
        break;
      case 'End':
        event.preventDefault();
        goToPage(state.totalPages);
        break;
      case '+':
      case '=':
        event.preventDefault();
        zoomIn();
        break;
      case '-':
      case '_':
        event.preventDefault();
        zoomOut();
        break;
      case '0':
        event.preventDefault();
        resetZoom();
        break;
      default:
        break;
    }
  });
}

/* =========================================================
   启动
   ========================================================= */

async function init() {
  applyTheme(readTheme());
  bindEvents();
  await loadManifest();
  renderList();
  handleRoute();
}

init();
