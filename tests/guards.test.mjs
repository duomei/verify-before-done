import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../', import.meta.url));
const guard = 'scripts/check_guards.mjs';
const init = 'scripts/init_verify.mjs';

function project(t, files = {}, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verify project '));
  t.after(async () => {
    for (let attempt = 0; attempt < 25; attempt++) {
      try { fs.rmSync(root, { force: true, recursive: true }); return; }
      catch (error) {
        if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(error?.code) || attempt === 24) throw error;
        await delay(100);
      }
    }
  });
  function write(name, data) {
    const dest = path.join(root, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
  }
  function configure(value) {
    write('.verify/guard-rules.json', JSON.stringify(value));
  }
  for (const [name, data] of Object.entries(files)) write(name, data);
  if (config !== undefined) configure(config);
  function run(script, ...args) {
    // Each CLI fixture owns a separate test run, even when this suite uses node --test.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const p = spawnSync(process.execPath, [path.join(skill, script), '.', ...args], {
      cwd: root, env, encoding: 'utf8', timeout: 15_000, maxBuffer: 4 * 1024 * 1024,
    });
    assert.ifError(p.error);
    return p;
  }
  function check(code, ...args) {
    const p = run(guard, '--json', ...args);
    assert.equal(p.status, code, p.stderr || p.stdout.slice(0, 600));
    const report = JSON.parse(p.stdout);
    assert.equal(report.ok, code === 0);
    return report;
  }
  return { root, write, configure, run, check };
}

const pattern = { id: 'sample', pattern: 'BANNED', extensions: ['.js'] };
const cmd = { id: 'test-node', cmd: 'node --version' };

test('init preserves existing lessons, repairs a partial scaffold and supports explicit reset', t => {
  const p = project(t);
  assert.equal(p.run(init).status, 0);
  const lessons = path.join(p.root, '.verify/LESSONS.md');
  p.write('.verify/LESSONS.md', 'keep this');
  fs.unlinkSync(path.join(p.root, '.verify/VERIFY.md'));
  assert.equal(p.run(init).status, 0);
  assert.equal(fs.readFileSync(lessons, 'utf8'), 'keep this');
  assert.ok(fs.statSync(path.join(p.root, '.verify/VERIFY.md')).isFile());
  assert.equal(p.run(init, '--force').status, 0);
  assert.notEqual(fs.readFileSync(lessons, 'utf8'), 'keep this');
  assert.equal(p.run(init, '--foce').status, 2);
});

test('empty project cannot earn a pass', t => {
  const r = project(t).check(3, '--strict');
  assert.equal(r.passed, 0);
  assert.ok(r.results.every(x => x.status === 'SKIPPED'));
});

test('unrelated source files do not count as coverage', t => {
  const r = project(t, { 'Main.java': 'class Main {}' }).check(3);
  assert.equal(r.filesScanned, 0);
  assert.equal(r.filesFound, 1);
});

test('the project-local skill cannot provide its own evidence', t => {
  const p = project(t, { '.agents/skills/verify-before-done/scripts/a.mjs': 'let ok = true;' });
  p.check(3);
  p.write('main.js', 'let ok = true;');
  assert.equal(p.check(0).filesScanned, 1);
});

test('inline JS violations are reported on the correct HTML source line', t => {
  const p = project(t, { 'index.html': '<p>debugger</p>\n<script type="module">\n  debugger;\n</script>' });
  const r = p.check(1, '--strict');
  assert.deepEqual(r.results.find(x => x.id === 'no-debugger-statement').samples, ['index.html:3']);
});

test('ignore prose, non-script data, comments and quoted text', t => {
  const p = project(t, {
    'index.html': '<!-- <script>debugger;</script> --><script type="application/json">"debugger"</script>',
    'app.js': '// debugger;\n/* debugger; */\nconst text = "Open the debugger";\nconsole.log(`debugger`);',
    'App.vue': '<template>debugger</template><script setup>const x = 1;</script>',
  });
  assert.equal(p.check(0).errors, 0);
  p.write('app.js', 'debugger;');
  assert.equal(p.check(1).errors, 1);
});

test('over-limit relevant input blocks a pass even alongside clean files', t => {
  const p = project(t, { 'app.js': 'debugger;\n' + ' '.repeat(2 ** 21), 'ok.js': '1;' });
  const r = p.check(3);
  assert.ok(r.blocked > 0);
  assert.equal(r.filesScanned, 1);
  assert.ok(r.issues.some(x => x.path === 'app.js'));
});

test('explicitly targeted binary data and invalid UTF-8 cannot produce false passes', t => {
  for (const data of [Buffer.from([0]), Buffer.from([0xff])]) {
    project(t, { 'a.js': data }).check(3);
  }
});

test('required files must be actual files', t => {
  const p = project(t, {}, { requiredFiles: ['index.html'] });
  p.check(1);
  fs.mkdirSync(path.join(p.root, 'index.html'));
  p.check(1);
  p.write('src/index.html', 'ok');
  p.configure({ requiredFiles: ['src/index.html'] });
  p.check(0);
});

test('reject invalid config, field typos, duplicate IDs, unsafe paths and bad values', t => {
  const p = project(t, { 'main.js': '1;' });
  for (const config of [
    {}, null, [], { patternRule: [pattern] }, { patternRules: [] },
    { patternRules: [pattern, pattern] }, { commands: [cmd], patternRules: [{ ...pattern, id: cmd.id }] },
    { commands: [{ ...cmd, timeoutMs: 0 }] }, { commands: [{ ...cmd, severity: 'warning' }] },
    { requiredFiles: ['../a'] }, { requiredFiles: ['C:/external'] }, { requiredFiles: ['a', 'a'] },
    ...[{ pattern: '[' }, { flags: 'zz' }, { extensions: ['js'] }, { maxCount: -1 },
      { include: '**' }, { excludePths: [] }, { pattern: '' }].map(extra => ({ patternRules: [{ ...pattern, ...extra }] })),
  ]) {
    p.configure(config);
    assert.ok(p.check(2).message);
  }
  p.write('.verify/guard-rules.json', '{invalid');
  p.check(2);
});

test('invalid CLI inputs return machine-readable errors', t => {
  const p = project(t);
  for (const args of [['--config'], ['--config', 'missing.json'], ['--strcit'], ['extra'], ['--config', '--strict']]) {
    p.check(2, ...args);
  }
});

test('glob filters, prior substring excludes, budgets and sample count', t => {
  const rule = { ...pattern, include: ['src/**/*.js'], exclude: ['**/vendor/**'], excludePaths: ['test/**', 'legacy/'] };
  const p = project(t, {
    'src/vendor/v.js': 'BANNED', 'src/legacy/a.js': 'BANNED', 'src/test/a.js': 'BANNED',
    'test/a.js': 'BANNED', 'src/main.js': 'BANNED\n'.repeat(12), 'src/sub/a.js': 'ok',
  }, { patternRules: [rule] });
  const [r] = p.check(1).results;
  assert.equal(r.matchCount, 12);
  assert.equal(r.filesChecked, 2);
  assert.equal(r.samples.length, 8);
  p.configure({ patternRules: [{ ...rule, maxCount: 12 }] });
  p.check(0);
});

test('zero-width Unicode matches advance past a full code point', t => {
  const p = project(t, { 'app.js': '🌟' }, { patternRules: [{ ...pattern, pattern: '(?=.)', flags: 'u' }] });
  assert.equal(p.check(1).results[0].matchCount, 1);
});

test('strict promotes timer warnings and counts inline scripts', t => {
  const p = project(t, { 'index.html': '<script>' + 'setInterval(f, 1);\n'.repeat(11) + '</script>' });
  assert.equal(p.check(0).warnings, 1);
  assert.equal(p.check(1, '--strict').warnings, 1);
});

test('preview and ordinary checks never run project commands', t => {
  const p = project(t, { 'task.cjs': 'require("node:fs").writeFileSync("ran", "yes");' },
    { commands: [{ id: 'mark', cmd: 'node task.cjs' }] });
  const marker = path.join(p.root, 'ran');
  assert.equal(p.check(3).results[0].status, 'BLOCKED');
  assert.equal(fs.existsSync(marker), false);
  assert.equal(p.check(3, '--allow-commands', '--dry-run').results[0].status, 'SKIPPED');
  assert.equal(fs.existsSync(marker), false);
  p.check(0, '--allow-commands');
  assert.equal(fs.readFileSync(marker, 'utf8'), 'yes');
});

test('custom command failures and warnings preserve the exit code', t => {
  const bad = { id: 'bad', cmd: 'node -e "process.exit(7)"' };
  const p = project(t, {}, { commands: [cmd, bad] });
  const r = p.check(1, '--allow-commands');
  assert.equal(r.results[1].exitCode, 7);
  assert.equal(r.results[0].status, 'PASS');
  p.configure({ commands: [{ ...bad, severity: 'warn' }] });
  assert.equal(p.check(0, '--allow-commands').warnings, 1);
  p.check(1, '--strict', '--allow-commands');
});

test('timeouts are explicit blocked checks', t => {
  const p = project(t, {}, { commands: [{ id: 'timeout', cmd: 'node -e "setTimeout(()=>{}, 500)"', timeoutMs: 10 }] });
  assert.match(p.check(3, '--allow-commands').results[0].message, /ETIMEDOUT|timed out/i);
});

test('large JSON reports are complete over a pipe', t => {
  const files = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['src/component_' + i + '_main_feature_module.js', '1']));
  const p = project(t, files, { requiredFiles: Object.keys(files) });
  assert.equal(p.check(0).results.length, 500);
});

test('missing project config cannot silently fall back when .verify exists', t => {
  const p = project(t, { 'main.js': 'a();', '.verify/LESSONS.md': '# Existing project' });
  p.check(2);
  p.write('trusted baseline.json', JSON.stringify({ requiredFiles: ['main.js'] }));
  assert.equal(p.check(0, '--config', 'trusted baseline.json').usingDefaultConfig, false);
});

test('a separate baseline still detects a relaxed project budget', t => {
  const p = project(t, { 'a.js': 'BANNED' }, { patternRules: [{ ...pattern, maxCount: 1 }] });
  p.write('baseline.json', JSON.stringify({ patternRules: [pattern] }));
  p.check(0);
  p.check(1, '--config', 'baseline.json');
});

test('include and exclude globs stay relative to the project', t => {
  const p = project(t, { 'a.js': 'BANNED', 'test/b.js': 'BANNED', 'src/test/b.js': 'BANNED' },
    { patternRules: [{ ...pattern, include: ['**/*.js'], exclude: ['test/**'] }] });
  assert.equal(p.check(1).results[0].matchCount, 2);
});

test('members, quoted strings and executable template expressions stay distinct', t => {
  const p = project(t, { 'main.js': 'obj.debugger;\nconst str = `text ${(() => { debugger; return 2 })()}`;' });
  assert.equal(p.check(1).results[0].matchCount, 1);
});

test('existing project rules are preserved even on repeated initialization', t => {
  const p = project(t, { 'entry.py': 'print(42)' }, { requiredFiles: ['entry.py'] });
  assert.equal(p.run(init).status, 0);
  assert.equal(p.check(0).totalChecks, 1);
});

test('symlinked verification directories are never used by init or by implicit config loading', t => {
  const p = project(t);
  const other = project(t);
  fs.symlinkSync(other.root, path.join(p.root, '.verify'), 'junction');
  assert.equal(p.run(init, '--force').status, 2);
  assert.deepEqual(fs.readdirSync(other.root), []);
  p.check(2);
});

test('required-file checks reject linked directories', t => {
  const p = project(t, {}, { requiredFiles: ['ref/main.js'] });
  const other = project(t, { 'main.js': 'ok' });
  fs.symlinkSync(other.root, path.join(p.root, 'ref'), 'junction');
  p.check(1);
});

test('dry run lists all checks, even when nothing is applicable', t => {
  const p = project(t, {}, { requiredFiles: ['missing'], patternRules: [pattern], commands: [cmd] });
  const report = p.check(3, '--dry-run');
  assert.equal(report.skipped, 3);
  assert.equal(report.filesScanned, 0);
  assert.equal(report.results[2].cmd, cmd.cmd);
});

test('one blocked command cannot be hidden behind a passing static check', t => {
  const p = project(t, { 'main.js': 'ok' }, { patternRules: [pattern], commands: [cmd] });
  assert.equal(p.check(3).passed, 1);
  assert.equal(p.check(0, '--allow-commands').passed, 2);
});

test('invalid config is rejected before command execution and command logs are private', t => {
  const p = project(t, { 'task.cjs': 'console.error("private-message"); process.exit(1);' },
    { commands: [{ id: 'logs', cmd: 'node task.cjs' }] });
  assert.equal(JSON.stringify(p.check(1, '--allow-commands')).includes('private-message'), false);
  p.configure({ patternRules: [{ ...pattern, flags: 'bad' }], commands: [cmd] });
  assert.equal(p.check(2, '--allow-commands').results.length, 0);
});

test('a project can raise its size limit explicitly', t => {
  const p = project(t, { 'big.js': ' '.repeat(2**21) + 'BANNED' },
    { patternRules: [pattern], maxFileBytes: 3 * 2**20 });
  assert.equal(p.check(1).results[0].matchCount, 1);
});

test('node test runner cannot pass with zero tests, all skipped, or no readable summary', t => {
  const p = project(t, {}, { commands: [{ id: 'suite', cmd: 'node --test' }] });
  const empty = p.check(3, '--allow-commands').results[0];
  assert.equal(empty.exitCode, 0);
  assert.equal(empty.tests.total, 0);
  p.write('fixture.test.cjs', 'require("node:test").skip("skipped", () => {});');
  const skipped = p.check(3, '--allow-commands').results[0];
  assert.equal(skipped.tests.skipped, 1);
  p.write('fixture.test.cjs', 'require("node:test")("runs", () => {});');
  for (const suffix of ['', ' --test-reporter=tap']) {
    p.configure({ commands: [{ id: 'suite', cmd: 'node --test' + suffix }] });
    assert.equal(p.check(0, '--allow-commands').results[0].tests.passed, 1);
  }
  p.configure({ commands: [{ id: 'suite', cmd: 'node --test --test-reporter=dot' }] });
  p.check(3, '--allow-commands');
});

test('test wrappers can opt into Node result verification', t => {
  const p = project(t, {}, { commands: [{ ...cmd, testRunner: 'node' }] });
  p.check(3, '--allow-commands');
  p.configure({ commands: [{ ...cmd, testRunner: 'unknown' }] });
  p.check(2);
});

test('Node coverage output preserves test counts with both built-in reporters', t => {
  const p = project(t, { 'pass.test.cjs': 'require("node:test")("example", () => {});' });
  for (const reporter of ['spec', 'tap']) {
    const command = 'node --test --experimental-test-coverage --test-reporter=' + reporter;
    p.configure({ commands: [{ id: 'coverage', cmd: command }] });
    const [result] = p.check(0, '--allow-commands').results;
    assert.equal(result.tests.passed, 1);
    assert.equal(result.tests.total, 1);
  }
});

test('test summaries survive long trailing logs and never borrow counts from other runs', t => {
  const p = project(t, {}, { commands: [{ id: 'wrapper', cmd: 'node wrap.cjs', testRunner: 'node' }] });
  const summary = ['# tests 1', '# suites 0', '# pass 1', '# fail 0', '# cancelled 0', '# skipped 0', '# todo 0'];
  function emit(lines) {
    const output = lines.join('\r\n') + '\r\n' + 'post-test output\r\n'.repeat(350);
    p.write('wrap.cjs', 'process.stdout.write(' + JSON.stringify(output) + ');');
  }
  emit(summary);
  assert.equal(p.check(0, '--allow-commands').results[0].tests.passed, 1);
  emit([...summary, ...summary.map(line => line.replace('pass 1', 'pass 0').replace('fail 0', 'fail 1'))]);
  assert.equal(p.check(1, '--allow-commands').results[0].tests.failed, 1);
  emit([...summary, '# tests 1', '# suites 0', '# pass 1']);
  assert.equal(p.check(3, '--allow-commands').results[0].tests, null);
});

test('Cursor skill installations do not count as source at the root or in subprojects', t => {
  const p = project(t, {
    '.cursor/skills/verify-before-done/scripts/x.mjs': 'let x = 1;',
    'apps/web/.cursor/skills/other/main.js': 'let y = 2;',
  });
  assert.equal(p.check(3).filesFound, 0);
  p.write('src/skills/main.js', 'debugger;');
  assert.equal(p.check(1).filesScanned, 1);
});

test('a one-shot Worker cannot hold the CLI open after reporting its final result', t => {
  const p = project(t, { 'app.js': 'let x = 1;' }, { patternRules: [pattern] });
  for (const file of ['config.mjs', 'check_guards.mjs', 'scan.mjs']) {
    const script = fs.readFileSync(path.join(skill, 'scripts', file), 'utf8');
    // Simulate a worker that keeps listening after posting its result.
    const tail = file === 'scan.mjs' ? '\nparentPort.on("message", () => {});\n' : '';
    p.write('.agents/skills/fixture/scripts/' + file, script + tail);
  }
  const proc = spawnSync(process.execPath, ['.agents/skills/fixture/scripts/check_guards.mjs', '.', '--json'], {
    cwd: p.root, encoding: 'utf8', timeout: 4_000,
  });
  assert.ifError(proc.error);
  assert.equal(proc.status, 0, proc.stderr);
  assert.equal(JSON.parse(proc.stdout).passed, 1);
});
