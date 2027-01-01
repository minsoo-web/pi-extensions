import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const version = execFileSync('pi', ['--version'], { encoding: 'utf8' }).trim();
const packages = process.env.PI_TEST_PACKAGES ?? join(homedir(), '.pi/agent/install/releases', version, 'node_modules/@earendil-works');
const { discoverAndLoadExtensions } = await import(join(packages, 'pi-coding-agent/dist/index.js'));

test('Pi loads the same extensions from the root and individual packages', async t => {
  const sandbox = mkdtempSync(join(tmpdir(), 'pi-discovery-'));
  t.after(() => rmSync(sandbox, { recursive: true }));
  const dirs = readdirSync(join(root, 'packages'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => join(root, 'packages', entry.name));

  async function load(paths) {
    const { extensions, errors } = await discoverAndLoadExtensions(paths, sandbox, sandbox);
    assert.deepEqual(errors, []);
    assert.equal(extensions.length, dirs.length);
    return extensions.map(ext => ext.path).sort();
  }

  assert.ok(dirs.length > 0);
  assert.deepEqual(await load([root]), await load(dirs));
});
