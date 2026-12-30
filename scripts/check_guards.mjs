#!/usr/bin/env node
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { Worker } from 'node:worker_threads';
import { optionsFor, loadConfig, stat } from './config.mjs';

const help = `Usage: node check_guards.mjs [targetDir] [options]
  --config <path>     Use a config relative to the current working directory
  --strict            Fail on warnings too
  --json              Emit one JSON report, including on configuration errors
  --dry-run           Preview checks and commands without executing them (exit 3)
  --allow-commands    Execute reviewed project shell commands with your permissions
  -h, --help          Show this help
Exit: 0 passed, 1 failed, 2 invalid configuration or arguments, 3 incomplete`;

function result(type, item, status, message, extra = {}) {
  return { type, id: item.id, severity: item.severity ?? 'error', status,
    passed: status === 'PASS', message, ...extra };
}

function required(root, file, preview) {
  const make = (state, message) => result('requiredFile', { id: 'required:' + file }, state, message);
  if (preview) return make('SKIPPED', 'Preview only');
  let current = root;
  try {
    const parts = file.split('/');
    for (const [index, part] of parts.entries()) {
      current = path.join(current, part);
      const info = stat(current);
      if (!info) return make('FAIL', 'Missing required file: ' + file);
      if (info.isSymbolicLink()) return make('FAIL', 'Links are not allowed in required paths');
      if (index === parts.length - 1 ? !info.isFile() : !info.isDirectory()) {
        return make('FAIL', 'Expected a regular file: ' + file);
      }
    }
    return make('PASS', 'Found ' + file);
  } catch (error) { return make('BLOCKED', 'Cannot inspect file: ' + error.code); }
}

// Keep synchronous pattern matching off the main event loop so it can be timed out.
async function scan(options) {
  const worker = new Worker(new URL('./scan.mjs', import.meta.url), { workerData: options });
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Static scan timed out after 60 seconds')), 60_000);
      timer.unref();
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('Scan ended without a result')));
    });
  } finally {
    clearTimeout(timer);
    // The scanner sends exactly one final result. No further work is needed.
    await worker.terminate();
  }
}

function pattern(rule, stats, failure) {
  const maxCount = rule.maxCount ?? 0;
  const make = (status, message) => result('patternRule', rule, status, message, { ...stats, maxCount });
  if (failure) return make('BLOCKED', failure);
  if (!stats) return make('SKIPPED', 'Preview only');
  if (stats.matchCount > maxCount) return make('FAIL',
    (rule.message ?? rule.description ?? 'Pattern violation') + ' (found ' + stats.matchCount + ', max ' + maxCount + ')');
  if (stats.incomplete) return make('BLOCKED', 'Could not inspect all matching inputs');
  if (!stats.filesChecked) return make('SKIPPED', 'No applicable input');
  return make('PASS', stats.matchCount + '/' + maxCount + ' matches');
}

// Read only the final Node spec/TAP summary. Never include raw log lines in reports.
function nodeTotals(stdout) {
  const lines = stripVTControlCharacters(stdout).split(/\r?\n/);
  // Coverage tables and wrapper logs can follow the summary. Never merge runs.
  const start = lines.findLastIndex(line => /^(?:ℹ|#) tests \d+$/.test(line));
  if (start < 0) return null;
  const prefix = lines[start][0];
  const numbers = {};
  for (let i = start; i < lines.length; i++) {
    const match = /^(ℹ|#) (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/.exec(lines[i]);
    if (!match || match[1] !== prefix || Object.hasOwn(numbers, match[2])) break;
    numbers[match[2]] = Number(match[3]);
  }
  const { tests: total, pass: passed, fail: failed, skipped, todo, cancelled } = numbers;
  if (total !== passed + failed + skipped + todo + cancelled) return null;
  return { total, passed, failed, skipped, todo, cancelled };
}

function command(entry, opts) {
  const make = (status, message, data) => result('command', entry, status, message, data);
  if (opts['dry-run']) return make('SKIPPED', 'Preview only: ' + entry.cmd, { cmd: entry.cmd });
  if (!opts['allow-commands']) return make('BLOCKED', 'Review command before opting in with --allow-commands');
  const proc = spawnSync(entry.cmd, {
    cwd: opts.targetDir, shell: true, encoding: 'utf8', timeout: entry.timeoutMs ?? 120_000,
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024,
  });
  const data = { exitCode: proc.status, signal: proc.signal, errorCode: proc.error?.code ?? null };
  if (proc.error || proc.status === null) return make('BLOCKED',
    'Command interrupted: ' + (data.errorCode || data.signal || 'no exit status'), data);
  const checkTests = entry.testRunner === 'node' || /^\s*node(?:\.exe)?\s+--test(?:\s|$)/i.test(entry.cmd);
  if (checkTests) data.tests = nodeTotals(proc.stdout);
  if (proc.status !== 0) return make('FAIL', (entry.message ?? 'Command failed') + ' (exit ' + proc.status + ')', data);
  if (checkTests) {
    const tests = data.tests;
    if (!tests) return make('BLOCKED', 'No readable Node test summary. Use the spec or TAP reporter.', data);
    if (tests.failed || tests.cancelled) return make('FAIL', 'Tests failed or were cancelled', data);
    if (!tests.passed) return make('BLOCKED', 'No passing tests. Check discovery and skipped cases.', data);
    return make('PASS', tests.passed + '/' + tests.total + ' tests passed', data);
  }
  return make('PASS', 'Exit 0', data);
}

async function verify(opts, config) {
  const { targetDir, strict = false, 'dry-run': preview = false } = opts;
  const { configPath, usingDefaultConfig, rules } = config;
  const { patternRules, requiredFiles, commands, ignoreDirs, maxFileBytes } = rules;
  const results = requiredFiles.map(file => required(targetDir, file, preview));
  let coverage = { filesFound: 0, filesScanned: 0, ignoredLinks: 0, issueCount: 0, issues: [] };
  let scanFailure;
  if (patternRules.length && !preview) {
    try {
      coverage = await scan({ root: targetDir, patterns: patternRules, ignoreDirs, maxFileBytes });
    } catch (error) { scanFailure = error.message; }
  }
  const { counts, ...details } = coverage;
  patternRules.forEach((rule, i) => results.push(pattern(rule, counts?.[i], scanFailure)));
  for (const entry of commands) results.push(command(entry, opts));

  const count = (status, level) => results.filter(r => r.status === status && (!level || level === r.severity)).length;
  const errors = count('FAIL', 'error'), warnings = count('FAIL', 'warn');
  const passed = count('PASS'), skipped = count('SKIPPED'), blocked = count('BLOCKED');
  const failed = errors > 0 || (strict && warnings > 0);
  const incomplete = blocked > 0 || details.issueCount > 0 || results.length === skipped;
  const exitCode = failed ? 1 : incomplete ? 3 : 0;
  return {
    targetDir, configPath, usingDefaultConfig, strict, dryRun: preview, ...details,
    totalChecks: results.length, passed, skipped, blocked, errors, warnings, exitCode,
    status: ['PASS', 'FAIL', 'INVALID', 'BLOCKED'][exitCode], ok: exitCode === 0, results,
  };
}

function print(report, json) {
  if (json) console.log(JSON.stringify(report, null, 2));
  else if (report.message) console.error('[check_guards] ' + report.message);
  else {
    console.log('Target: ' + report.targetDir);
    console.log('Config: ' + report.configPath + (report.usingDefaultConfig ? ' (built-in defaults)' : ''));
    for (const r of report.results) {
      const label = r.status === 'FAIL' && r.severity === 'warn' ? 'WARN' : r.status;
      console.log('[' + label + '] ' + r.id + ' — ' + r.message +
        (r.filesChecked === undefined ? '' : ' (' + r.filesChecked + ' files)'));
      if (r.status === 'FAIL' && r.samples?.length) console.log('  ' + r.samples.join(', '));
    }
    for (const item of report.issues) console.log('  ' + item.path + ' — ' + item.reason);
    console.log('Static scan: ' + report.filesScanned + '/' + report.filesFound + ' files read, ' +
      report.ignoredLinks + ' links ignored, ' + report.issueCount + ' issues');
    console.log('[' + report.status + '] ' + report.passed + ' passed, ' + report.errors + ' errors, ' +
      report.warnings + ' warnings, ' + report.skipped + ' skipped, ' + report.blocked + ' blocked');
  }
  process.exitCode = report.exitCode;
}

let opts, config;
try {
  opts = optionsFor({ config: { type: 'string' }, strict: { type: 'boolean' }, json: { type: 'boolean' },
    'dry-run': { type: 'boolean' }, 'allow-commands': { type: 'boolean' } });
  if (!opts.help) config = loadConfig(opts);
} catch (error) {
  print({ status: 'INVALID', ok: false, exitCode: 2, message: error.message, results: [] }, process.argv.includes('--json'));
}
if (config) {
  try { print(await verify(opts, config), opts.json); }
  catch (error) { print({ status: 'BLOCKED', ok: false, exitCode: 3, message: error.message, results: [] }, opts.json); }
} else if (opts?.help) console.log(help);
