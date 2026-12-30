#!/usr/bin/env node
/**
 * 扫描 article/ 目录下的 PDF 文件，生成在线阅读器使用的 articles.json。
 *
 * 用法：node scripts/generate-manifest.mjs [outputPath]
 *
 * 可选：在 reader/catalog.json 中按 path 提供标题、作者、简介与排序覆盖，例如：
 * [
 *   { "path": "article/译文/谈论UFO，谈论希望.pdf", "title": "谈论 UFO，谈论希望", "author": "……", "description": "……", "order": 1 }
 * ]
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const articleRoot = path.join(repoRoot, 'article');
const catalogPath = path.join(repoRoot, 'reader', 'catalog.json');
const outputPath = path.resolve(process.argv[2] || path.join(repoRoot, 'articles.json'));

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function encodePath(p) {
  return p
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function listPdfFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch((err) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listPdfFiles(full)));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
      files.push(full);
    }
  }
  return files;
}

async function readCatalog() {
  try {
    const raw = await fs.readFile(catalogPath, 'utf8');
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : Array.isArray(data.articles) ? data.articles : [];
    return new Map(list.filter((item) => item && item.path).map((item) => [toPosix(item.path), item]));
  } catch (err) {
    if (err.code === 'ENOENT') return new Map();
    console.warn(`[manifest] 忽略无效的 reader/catalog.json：${err.message}`);
    return new Map();
  }
}

async function main() {
  const catalog = await readCatalog();
  const pdfPaths = await listPdfFiles(articleRoot);
  const articles = [];

  for (const absPath of pdfPaths) {
    const relPath = toPosix(path.relative(repoRoot, absPath));
    const meta = catalog.get(relPath) || {};
    const relFromArticle = path.relative(articleRoot, absPath);
    const segments = relFromArticle.split(path.sep);
    const category = segments.length > 1 ? segments[0] : '未分类';
    const baseName = path.basename(absPath).replace(/\.pdf$/i, '');
    const stat = await fs.stat(absPath);
    articles.push({
      id: relPath,
      path: relPath,
      url: encodePath(relPath),
      title: typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : baseName,
      category,
      author: typeof meta.author === 'string' ? meta.author.trim() : '',
      description: typeof meta.description === 'string' ? meta.description.trim() : '',
      size: stat.size,
      order: Number.isFinite(meta.order) ? meta.order : null,
    });
  }

  articles.sort((a, b) => {
    if (a.order !== null || b.order !== null) {
      if (a.order === null) return 1;
      if (b.order === null) return -1;
      if (a.order !== b.order) return a.order - b.order;
    }
    return a.title.localeCompare(b.title, 'zh-Hans-CN');
  });

  const manifest = {
    generator: 'scripts/generate-manifest.mjs',
    count: articles.length,
    articles,
  };

  await fs.writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[manifest] 已生成 ${toPosix(path.relative(repoRoot, outputPath))}，共 ${articles.length} 篇文章。`);
}

main().catch((err) => {
  console.error('[manifest] 生成失败：', err);
  process.exit(1);
});
