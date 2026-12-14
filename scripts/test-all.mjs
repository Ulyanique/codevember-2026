import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filter = process.argv.slice(2);
// Suites are independent, so a few days can run at once; day 08 already caps
// its own heap and test concurrency in its package.json.
const concurrency = Math.max(1, Math.min(4, cpus().length));

const days = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^\d{2}$/.test(entry.name))
  .map((entry) => entry.name)
  .sort()
  .filter((day) => filter.length === 0 || filter.includes(day));

function runDay(day) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn('npm', ['test'], {
      cwd: path.join(root, day),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (code) => {
      // node --test prints one TAP summary; take the last one in case a suite
      // embeds nested output.
      const passes = [...output.matchAll(/^# pass (\d+)$/gm)];
      const failures = [...output.matchAll(/^# fail (\d+)$/gm)];
      resolve({
        day,
        code,
        pass: passes.length ? Number(passes.at(-1)[1]) : null,
        fail: failures.length ? Number(failures.at(-1)[1]) : null,
        seconds: (Date.now() - started) / 1000,
        output,
      });
    });
  });
}

const results = new Map();
let next = 0;

async function worker() {
  while (next < days.length) {
    const day = days[next++];
    const result = await runDay(day);
    results.set(day, result);
    const passed = result.code === 0;
    const counts =
      result.pass === null ? '' : ` ${result.pass}/${result.pass + (result.fail ?? 0)}`;
    console.log(`${passed ? 'ok  ' : 'FAIL'} ${day}${counts} (${result.seconds.toFixed(1)}s)`);
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, days.length) }, worker));

let failed = 0;
for (const day of days) {
  const result = results.get(day);
  if (result.code === 0) continue;
  failed++;
  console.error(`\n--- ${day}: npm test output (tail) ---`);
  console.error(result.output.split('\n').slice(-40).join('\n'));
}

const total = days.reduce((sum, day) => sum + (results.get(day).pass ?? 0), 0);
console.log(
  `\n${failed === 0 ? 'all days passed' : `${failed} day(s) failed`}: ${total} tests across ${days.length} day(s)`,
);
process.exit(failed === 0 ? 0 : 1);
