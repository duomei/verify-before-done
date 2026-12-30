import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

export const resources = fileURLToPath(new URL('../resources/', import.meta.url));
export const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

function ensure(condition, reason) {
  if (!condition) throw new Error(reason);
}

export function optionsFor(options, args = process.argv.slice(2)) {
  const { values, positionals, tokens } = parseArgs({
    options: { help: { type: 'boolean', short: 'h' }, ...options },
    allowPositionals: true, strict: true, tokens: true, args,
  });
  ensure(positionals.length <= 1, 'Expected a single target directory');
  const names = tokens.filter(token => token.kind === 'option').map(token => token.name);
  ensure(new Set(names).size === names.length, 'Duplicate command-line option');
  if (values.config !== undefined) text(values.config, '--config');
  const targetDir = path.resolve(positionals[0] ?? '.');
  if (!values.help) ensure(fs.statSync(targetDir).isDirectory(), 'Expected a target directory');
  return { ...values, targetDir };
}

export function verifyDirectory(root) {
  const dir = path.join(root, '.verify');
  const info = stat(dir);
  ensure(!info || info.isDirectory(), 'Expected a real .verify directory, not a link or file');
  return dir;
}

function text(value, key) {
  ensure(typeof value === 'string' && value.trim() && !value.includes('\0'), 'Invalid string in ' + key);
  return value;
}

function keys(obj, allowed, where) {
  ensure(obj && typeof obj === 'object' && !Array.isArray(obj), 'Expected an object in ' + where);
  for (const key of Object.keys(obj)) ensure(allowed.includes(key), 'Unknown field ' + where + '.' + key);
}

function list(value, key) {
  ensure(Array.isArray(value), key + ' must be an array');
  return value;
}

function strings(value, key) {
  const items = list(value, key).map(v => text(v, key));
  ensure(items.length === new Set(items).size, 'Duplicate entry in ' + key);
  return items;
}

function integer(value, min, max, key) {
  ensure(Number.isSafeInteger(value) && value >= min && value <= max,
    key + ' must be an integer between ' + min + ' and ' + max);
}

const patternFields = ['pattern', 'maxCount', 'extensions', 'flags', 'excludePaths', 'include', 'exclude', 'scope'];

export function validate(config) {
  keys(config, ['$schema_note', 'ignoreDirs', 'requiredFiles', 'patternRules', 'commands', 'maxFileBytes'], 'config');
  const { requiredFiles = [], patternRules = [], commands = [], ignoreDirs = [],
    maxFileBytes = 2 * 1024 * 1024 } = config;
  integer(maxFileBytes, 1, 64 * 1024 * 1024, 'maxFileBytes');
  for (const dir of strings(ignoreDirs, 'ignoreDirs')) {
    ensure(!/[/\\]/.test(dir) && !['.', '..'].includes(dir), 'ignoreDirs takes directory names only');
  }
  const ids = new Set();
  for (const file of strings(requiredFiles, 'requiredFiles')) {
    ensure(!/[\\:]/.test(file) && file.split('/').every(s => s && s !== '.' && s !== '..'),
      'Use a project-relative path with forward slashes in requiredFiles');
    ids.add('required:' + file);
  }
  function common(item, fields, where) {
    keys(item, ['id', 'description', 'message', 'severity', ...fields], where);
    const id = text(item.id, where + '.id');
    ensure(!ids.has(id) && id.trim() === id, 'Duplicate or invalid check id: ' + id);
    ids.add(id);
    for (const field of ['description', 'message']) if (field in item) text(item[field], id + '.' + field);
    if ('severity' in item) ensure(['warn', 'error'].includes(item.severity), 'Invalid severity for ' + id);
  }
  for (const rule of list(patternRules, 'patternRules')) {
    common(rule, patternFields, 'patternRules');
    const { id, flags = '', maxCount = 0, scope = 'text' } = rule;
    text(rule.pattern, id + '.pattern');
    ensure(typeof flags === 'string' && /^[gimsu]*$/.test(flags), 'Invalid regex flags for ' + id);
    try { new RegExp(rule.pattern, flags); } catch { throw new Error('Invalid regex for ' + id); }
    integer(maxCount, 0, Number.MAX_SAFE_INTEGER, id + '.maxCount');
    ensure(['text', 'javascript'].includes(scope), 'Invalid scope for ' + id);
    for (const key of ['extensions', 'include', 'exclude', 'excludePaths']) {
      if (!(key in rule)) continue;
      const items = strings(rule[key], id + '.' + key);
      if (key === 'extensions') {
        ensure(items.length && items.every(x => /^\.[\w+-]+$/.test(x)), 'Expected extensions such as ".js" in ' + id);
      }
      if (key === 'include') ensure(items.length, 'Empty include in ' + id);
    }
  }
  for (const entry of list(commands, 'commands')) {
    common(entry, ['cmd', 'timeoutMs', 'testRunner'], 'commands');
    if ('testRunner' in entry) ensure(entry.testRunner === 'node', 'Unsupported testRunner for ' + entry.id);
    text(entry.cmd, entry.id + '.cmd');
    if ('timeoutMs' in entry) integer(entry.timeoutMs, 1, 3_600_000, entry.id + '.timeoutMs');
  }
  ensure(ids.size, 'Configuration contains no checks');
  return { requiredFiles, patternRules, commands, ignoreDirs, maxFileBytes };
}

export function loadConfig({ targetDir, config }) {
  const project = config ? path.resolve(config) : path.join(verifyDirectory(targetDir), 'guard-rules.json');
  const usingDefaultConfig = !config && !stat(project);
  if (usingDefaultConfig && stat(path.dirname(project))) {
    throw new Error('Incomplete .verify directory: missing guard-rules.json. Restore the project rules before checking.');
  }
  const configPath = usingDefaultConfig ? path.join(resources, 'guard-rules.template.json') : project;
  const info = stat(configPath);
  ensure(info?.isFile(), 'Expected a regular config file: ' + configPath);
  ensure(info.size <= 1024 * 1024, 'Configuration exceeds 1 MiB');
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')); }
  catch { throw new Error('Cannot read valid JSON from ' + configPath); }
  return { configPath, usingDefaultConfig, rules: validate(parsed) };
}
