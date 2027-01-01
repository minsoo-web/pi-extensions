import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { loadOneMonokai } from '../monokai.ts';
import { appendQuote, layoutResponse } from '../quote.ts';

// Run against the managed Pi release, not a second copy pinned by the test.
const version = execFileSync('pi', ['--version'], { encoding: 'utf8' }).trim();
const packages = process.env.PI_TEST_PACKAGES ?? join(homedir(), '.pi/agent/install/releases', version, 'node_modules/@earendil-works');
const terminal = await import(join(packages, 'pi-tui/dist/index.js'));
const { Markdown } = terminal;
const { initTheme, getMarkdownTheme } = await import(join(packages, 'pi-coding-agent/dist/index.js'));
initTheme('dark');
const { theme } = await import(join(packages, 'pi-coding-agent/dist/modes/interactive/theme/theme.js'));

const monokai = await loadOneMonokai();
test.after(() => monokai.dispose());
const display = { terminal, theme, monokai, interactive: true };

const first = '구현했습니다. `~/.pi/agent/extensions/response-ui.ts`';
const list = '- FIRST\n- SECOND';
const code = '```text\nEXAMPLE\n\nEND\n```';
const source = [first, list, code, 'LAST'].join('\n\n');

function layout(text: string, width = 80) {
  const md = new Markdown(text, 1, 0, getMarkdownTheme());
  const lines: string[] = md.render(width);
  const view = layoutResponse(md, lines, width, display);
  const rows = view.rows;
  assert.equal(rows.length, view.lines.length, 'Pi Markdown cache or layout changed');
  return view.lines.map((line, i) => ({ displayed: stripVTControlCharacters(line).trim(), quote: rows[i].trim() }));
}

function select(marker: string) {
  const row = layout(source).find(row => row.displayed.includes(marker));
  assert.ok(row, marker);
  return row.quote;
}

test('first paragraph excludes the other three blocks and inline formatting', () => {
  assert.equal(appendQuote('', select('구현했습니다')), '> 구현했습니다. ~/.pi/agent/extensions/response-ui.ts\n\n');
  assert.equal(select('LAST'), 'LAST');
});

test('either item selects only its list', () => {
  for (const item of ['FIRST', 'SECOND']) assert.equal(select(item), list);
});

test('fenced code preserves internal blank lines and fences', () => {
  assert.equal(select('END'), code);
  assert.equal(appendQuote('', select('EXAMPLE')), '> ```text\n> EXAMPLE\n> \n> END\n> ```\n\n');
});

test('every wrapped row points to the same paragraph; spacers have no button', () => {
  const paragraph = '긴 문장입니다. '.repeat(10).trim();
  const rows = layout(paragraph + '\n\nLAST', 24);
  assert.ok(rows.length > 4);
  assert.ok(rows.some(row => !row.displayed));
  for (const row of rows) {
    assert.equal(row.quote, !row.displayed ? '' : row.displayed === 'LAST' ? 'LAST' : paragraph);
  }
});

test('Leaf frames only reply fences and maps wrapped lines to the original block', () => {
  const ts = '```ts\nconst name = "안녕하세요 🦀 길게 이어지는 문자열입니다";\n```';
  const text = ['inline `code`', ts, code, 'LAST'].join('\n\n');
  for (const width of [24, 80]) {
    const md = new Markdown(text, 1, 0, getMarkdownTheme());
    const view = layoutResponse(md, md.render(width), width, display);
    const lines = view.lines.map(stripVTControlCharacters);
    assert.equal(lines.filter((s: string) => s.includes('Copy')).length, 2);
    assert.match(lines.join('\n'), /┌─  ts ─.*Copy ┐/);
    assert.ok(lines.some((s: string) => s.includes('│1│ const')));
    assert.ok(lines.every((s: string) => terminal.visibleWidth(s) <= width));
    assert.ok(!lines.join('').includes('```'));
    assert.equal(view.rows[lines.findIndex((s: string) => s.includes('문자'))].trim(), ts);
    assert.equal(view.rows.at(-1), 'LAST');
  }
});

test('Copy targets contain only the selected source including tabs and blank lines', () => {
  const text = 'FIRST\n\n```ts\nconst other = 1;\n```\n\n```bash\n\techo 안녕\n\necho done\n```\n\nLAST';
  const md = new Markdown(text, 1, 0, getMarkdownTheme());
  const view = layoutResponse(md, md.render(80), 80, display);
  assert.deepEqual([...view.buttons.values()].map(button => button.source), ['const other = 1;', '\techo 안녕\n\necho done']);
  for (const [row, button] of view.buttons) {
    const line = stripVTControlCharacters(view.lines[row]);
    assert.equal(line.slice(button.x, button.x + 6), ' Copy');
  }
});

test('indented fences keep real tabs when copied or quoted', () => {
  const text = '  ```ts\n  \tfirst();\n  \tsecond();\n  ```';
  const md = new Markdown(text, 1, 0, getMarkdownTheme());
  const view = layoutResponse(md, md.render(50), 50, display);
  assert.equal(view.buttons.get(0)?.source, '\tfirst();\n\tsecond();');
  assert.equal(view.rows[1], text);
});

function highlightedLine(lang: string, source: string) {
  const md = new Markdown('```' + lang + '\n' + source + '\n```', 1, 0, getMarkdownTheme());
  const view = layoutResponse(md, md.render(110), 110, display);
  assert.equal(view.buttons.get(0)?.source, source);
  const line = view.lines[1];
  assert.ok(stripVTControlCharacters(line).includes(source));
  return (word: string) => {
    const ansi = [...line.matchAll(/(\x1b\[[\d;]+m)([^\x1b]*)/g)].find(match => match[2].includes(word))?.[1];
    assert.match(ansi ?? '', /^\x1b\[38;/, word);
    return ansi;
  };
}

test('One Monokai matches VS Code string, number, and comment colors', () => {
  const color = highlightedLine('ts', 'const count = 42; const msg = "hello"; // note');
  assert.equal(color('hello'), '\x1b[38;2;229;192;123m');
  assert.equal(color('42'), '\x1b[38;2;198;120;221m');
  assert.equal(color('note'), '\x1b[38;2;103;111;125m');
});

test('TypeScript aliases and filename metadata use the same VS Code grammar', () => {
  for (const lang of ['ts', 'typescript title="index.ts"', 'mts']) {
    const color = highlightedLine(lang, 'const count: number = 42; const msg = "hello"; // note');
    assert.equal(color('const'), '\x1b[38;2;86;182;194m', lang);
    assert.equal(color('number'), color('const'));
    assert.equal(color('count'), '\x1b[38;2;97;175;239m');
    assert.equal(color('42'), '\x1b[38;2;198;120;221m');
  }
});

test('shell commands and flags stand out without recoloring quotes or comments', () => {
  for (const lang of ['bash', 'sh', 'shell', 'console']) {
    const color = highlightedLine(lang, 'npm run dev --host "two --words" # --comment');
    assert.equal(color('npm'), '\x1b[38;2;152;195;121m', lang);
    assert.equal(color('--host'), '\x1b[38;2;86;182;194m');
    assert.equal(color('run'), color('--words'));
    assert.notEqual(color('--host'), color('--words'));
    assert.equal(color('two'), color('--words'));
    assert.equal(color('#'), color('--comment'));
  }
});

test('VS Code font styles, multiline scopes and background stay inside the frame', () => {
  const source = 'function greet(name: string) {\n  /* start\n  still a comment */\n}';
  const md = new Markdown('```ts\n' + source + '\n```\n\nOUTSIDE', 1, 0, getMarkdownTheme());
  const view = layoutResponse(md, md.render(80), 80, display);
  assert.ok(view.lines[1].includes('\x1b[48;2;40;44;52m'));
  assert.ok(view.lines[1].includes('\x1b[3m\x1b[38;2;209;154;102mname'));
  assert.ok(view.lines[3].includes('\x1b[38;2;103;111;125m  still a comment'));
  assert.ok(!view.lines.at(-1)?.includes('\x1b[48;2;40;44;52m'));
  assert.ok(monokai.highlight('**bold**', 'md')[0].includes('\x1b[1m'));
  assert.equal(view.buttons.get(0)?.source, source);
});

test('the system theme uses the same One Monokai colors as dark', t => {
  const source = 'const count: number = 42; const msg = "hello"; // note';
  const words = ['const', 'count', 'number', '42', 'hello', 'note'];
  const expected = words.map(highlightedLine('ts', source));
  initTheme('system');
  t.after(() => initTheme('dark'));
  assert.deepEqual(words.map(highlightedLine('ts', source)), expected);
});

test('preserve draft, separate paragraphs, and leave an empty line before typing', () => {
  for (const draft of ['draft', 'draft\n', 'draft\n\n']) {
    assert.equal(appendQuote(draft, 'one\r\ntwo'), 'draft\n\n> one\n> two\n\n');
  }
});
