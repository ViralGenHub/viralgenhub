import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// The build rewrites @gitroom/ path aliases only in top-level imports. A lazy
// import('@gitroom/...') stays as written and fails in the container with
// MODULE_NOT_FOUND (14 Dec 2026: every media delete and clean-up on prod
// returned 500). Lazy imports must use a relative path.
const ROOT = join(__dirname, '..', '..', '..', '..');
const DIRS = ['apps', 'libraries'];
const LAZY_ALIAS = /import\(\s*['"`]@gitroom\//;

const walk = (dir: string, out: string[]) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) {
      continue;
    }
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path, out);
    } else if (
      /\.tsx?$/.test(name) &&
      !/\.(spec|test)\.tsx?$/.test(name) &&
      !name.endsWith('.d.ts')
    ) {
      out.push(path);
    }
  }
  return out;
};

describe('lazy imports', () => {
  it('never lazy-import an @gitroom/ alias in server code', () => {
    const offenders = DIRS.flatMap((d) => walk(join(ROOT, d), []))
      .filter((f) => !f.includes(`${join('apps', 'frontend')}`))
      .filter((f) => LAZY_ALIAS.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});
