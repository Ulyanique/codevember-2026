import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filter = process.argv.slice(2);

const days = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^\d{2}$/.test(entry.name))
  .map((entry) => entry.name)
  .sort()
  .filter((day) => filter.length === 0 || filter.includes(day));

let installed = 0;
let skipped = 0;
let failed = 0;

for (const day of days) {
  const directory = path.join(root, day);
  const manifest = path.join(directory, 'package.json');
  if (!existsSync(manifest)) continue;
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  const dependencies = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  if (dependencies.length === 0) {
    skipped++;
    continue;
  }
  // `npm ci` where a lock is committed keeps the pinned three.js commit
  // reproducible; the rest fall back to `npm install`.
  const command = existsSync(path.join(directory, 'package-lock.json')) ? 'ci' : 'install';
  console.log(`${day}: npm ${command}`);
  const result = spawnSync('npm', [command], { cwd: directory, stdio: 'inherit' });
  if (result.status === 0) {
    installed++;
  } else {
    failed++;
    console.error(`${day}: npm ${command} failed`);
  }
}

console.log(
  `setup: ${installed} installed, ${skipped} without dependencies, ${failed} failed`,
);
process.exit(failed === 0 ? 0 : 1);
