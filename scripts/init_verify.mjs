#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { optionsFor, resources, stat, verifyDirectory } from './config.mjs';

const templates = [
  ['VERIFY.template.md', 'VERIFY.md'],
  ['LESSONS.template.md', 'LESSONS.md'],
  ['guard-rules.template.json', 'guard-rules.json'],
];

function init() {
  const { targetDir, force, help } = optionsFor({ force: { type: 'boolean' } });
  if (help) {
    console.log('Usage: node init_verify.mjs [targetDir] [--force]\n' +
      'Create missing verification files. --force replaces all three files, including project lessons.');
    return;
  }
  const dir = verifyDirectory(targetDir);
  const plan = templates.map(([src, name]) => {
    const dst = path.join(dir, name);
    const info = stat(dst);
    if (info && !info.isFile()) throw new Error('Refusing non-file destination: ' + name);
    return { name, dst, data: fs.readFileSync(path.join(resources, src)), exists: !!info };
  });
  fs.mkdirSync(dir, { recursive: true });
  for (const { name, dst, data, exists } of plan) {
    if (exists && !force) {
      console.log('Kept .verify/' + name);
      continue;
    }
    if (!exists) {
      fs.writeFileSync(dst, data, { flag: 'wx' });
    } else {
      // Replace the entry instead of writing through a possible hard link.
      const tmp = fs.mkdtempSync(path.join(dir, '.init-'));
      try {
        fs.writeFileSync(path.join(tmp, name), data, { flag: 'wx' });
        fs.renameSync(path.join(tmp, name), dst);
      } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    }
    console.log((exists ? 'Replaced ' : 'Created ') + '.verify/' + name);
  }
  console.log('Review the project flows and rules in ' + dir + ' before verifying.');
}

try { init(); }
catch (error) {
  console.error('[init_verify] ' + error.message);
  process.exitCode = 2;
}
