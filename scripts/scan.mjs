import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

// Preserve source offsets so that a match in an inline script points to the HTML line.
const blank = s => s.replace(/[^\r\n]/g, ' ');
function scriptBlocks(source) {
  const block = /<!--[\s\S]*?-->|(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>|$)/gi;
  const parts = [];
  let from = 0;
  for (const m of source.matchAll(block)) {
    const type = m[1]?.match(/\stype\s*=\s*["']?([^"'\s>]+)/i)?.[1];
    if (!m[1] || (type && !/^(?:module|(?:text|application)\/(?:javascript|ecmascript|typescript))$/i.test(type))) continue;
    const start = m.index + m[1].length;
    parts.push(blank(source.slice(from, start)), m[2]);
    from = start + m[2].length;
  }
  if (!parts.length) return '';
  parts.push(blank(source.slice(from)));
  return parts.join('');
}

// Lightweight lexical filter, not a full JS parser. Keep code in template expressions.
function codeOnly(source) {
  let i = 0, start = 0;
  const pieces = [], templates = [];
  function mask(end) {
    pieces.push(source.slice(start, i), blank(source.slice(i, end)));
    start = i = end;
  }
  function quoted(mark) {
    let end = i + 1;
    while (end < source.length) {
      const c = source[end++];
      if (c === '\\') { end++; continue; }
      if (c === mark) break;
      if (mark === '`' && c === '$' && source[end] === '{') {
        templates.push(0);
        end++;
        break;
      }
      if (mark !== '`' && (c === '\n' || c === '\r')) break;
    }
    mask(end);
  }
  while (i < source.length) {
    const c = source[i];
    if (c === '/' && source[i+1] === '/') {
      let end = i + 2;
      while (end < source.length && !/[\r\n]/.test(source[end])) end++;
      mask(end);
    } else if (c === '/' && source[i+1] === '*') {
      const end = source.indexOf('*/', i + 2);
      mask(end < 0 ? source.length : end + 2);
    } else if (c === '"' || c === "'" || c === '`') {
      quoted(c);
    } else if (templates.length && c === '}' && templates.at(-1) === 0) {
      templates.pop();
      quoted('`');
    } else {
      if (templates.length && (c === '{' || c === '}')) templates[templates.length-1] += c === '{' ? 1 : -1;
      i++;
    }
  }
  pieces.push(source.slice(start));
  return pieces.join('');
}

function applicable(rule, rel, ext) {
  if (rule.extensions && !rule.extensions.some(e => e.toLowerCase() === ext)) return false;
  const matches = glob => path.posix.matchesGlob(rel, glob);
  if (rule.include && !rule.include.some(matches)) return false;
  if (rule.exclude?.some(matches)) return false;
  return !rule.excludePaths?.some(s => /[*?[\]{}]/.test(s) ? (matches(s) || matches('**/' + s)) : rel.includes(s));
}

function count(state, source, rel) {
  state.filesChecked++;
  // matchAll handles zero-width matches, including Unicode surrogate pairs.
  for (const m of source.matchAll(state.regex)) {
    state.matchCount++;
    if (state.samples.length < 8) {
      let line = 1;
      for (let i = 0; i < m.index; i++) if (source.charCodeAt(i) === 10) line++;
      state.samples.push(rel + ':' + line);
    }
  }
}

function scan({ root, patterns, maxFileBytes, ignoreDirs }) {
  const ignored = new Set(['.git', '.verify', 'node_modules', 'dist', 'build', 'coverage',
    '.next', '.venv', '__pycache__', ...ignoreDirs]);
  const states = patterns.map(rule => ({
    rule, regex: new RegExp(rule.pattern, (rule.flags ?? '').replace('g', '') + 'g'),
    filesChecked: 0, matchCount: 0, samples: [], incomplete: 0,
  }));
  const issues = [];
  let filesFound = 0, filesScanned = 0, ignoredLinks = 0, issueCount = 0;
  const decoder = new TextDecoder('utf8', { fatal: true });
  function issue(rel, reason, affected) {
    for (const state of affected) state.incomplete++;
    issueCount++;
    if (issues.length < 20) issues.push({ path: rel, reason });
  }
  function checkFile(rel, full) {
    filesFound++;
    const ext = path.posix.extname(rel).toLowerCase();
    const relevant = states.filter(s => applicable(s.rule, rel, ext));
    if (!relevant.length) return;
    let source;
    try {
      const info = fs.lstatSync(full);
      if (!info.isFile()) return issue(rel, 'Not a regular file', relevant);
      if (info.size > maxFileBytes) return issue(rel, 'Exceeds maxFileBytes', relevant);
      const bytes = fs.readFileSync(full);
      if (bytes.includes(0)) return issue(rel, 'Binary file', relevant);
      source = decoder.decode(bytes);
    } catch (error) { return issue(rel, error.code ?? 'Read error', relevant); }
    let js;
    filesScanned++;
    for (const state of relevant) {
      if (state.rule.scope === 'javascript') {
        js ??= codeOnly(['.html', '.htm', '.vue', '.svelte'].includes(ext) ? scriptBlocks(source) : source);
        if (!js.trim()) continue;
        count(state, js, rel);
      } else count(state, source, rel);
    }
  }
  function walk(dir, prefix = '') {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (error) { return issue(prefix || '.', error.code ?? 'Directory read error', states); }
    for (const entry of entries) {
      const rel = prefix + entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) { ignoredLinks++; continue; }
      if (entry.isDirectory()) {
        if (ignored.has(entry.name) || /(?:^|\/)\.(?:agents|claude|codex|cursor)\/skills$/.test(rel)) continue;
        walk(full, rel + '/');
      } else if (entry.isFile()) checkFile(rel, full);
    }
  }
  walk(root);
  return {
    filesFound, filesScanned, ignoredLinks, issueCount, issues,
    counts: states.map(({ filesChecked, matchCount, samples, incomplete }) =>
      ({ filesChecked, matchCount, samples, incomplete })),
  };
}

if (parentPort) parentPort.postMessage(scan(workerData));
