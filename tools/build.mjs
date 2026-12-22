// Copies the setup prompt where it is needed and zips the extension for download.
// Run: node tools/build.mjs
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
fs.copyFileSync(path.join(root, 'prompts/setup-prompt.md'), path.join(root, 'extension/data/setup-prompt.md'));
fs.copyFileSync(path.join(root, 'prompts/setup-prompt.md'), path.join(root, 'docs/setup-prompt.md'));
fs.copyFileSync(path.join(root, 'extension/icons/icon128.png'), path.join(root, 'docs/icon.png'));
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'jobdeck-'));
fs.cpSync(path.join(root, 'extension'), path.join(tmp, 'job-deck'), { recursive: true, filter: (f) => !f.endsWith('.DS_Store') });
const zip = path.join(root, 'docs/job-deck.zip'); fs.rmSync(zip, { force: true });
execFileSync('zip', ['-rqX', zip, 'job-deck'], { cwd: tmp });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('built', path.relative(root, zip), Math.round(fs.statSync(zip).size / 1024) + ' KB');
