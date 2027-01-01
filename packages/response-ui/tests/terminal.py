"""Exercise Pi's actual fullscreen renderer and editor without sending a prompt."""
import fcntl
import json
import os
from pathlib import Path
import pty
import select
import struct
import subprocess
import tempfile
import termios
import time


# Read the real editor buffer only after the last keystroke. Keep the probe out of
# the installed extension and never use a real session or the user's agent dir.
PROBE = '''
import { writeFileSync } from 'node:fs';
export default function (pi) {
  pi.on('session_start', (_, ctx) => {
    ctx.ui.onTerminalInput(data => {
      if (data !== "\\x1d") return;
      writeFileSync('editor.txt', ctx.ui.getEditorText());
      return { consume: true };
    });
  });
}
'''


def fixture(root, copy_test):
    extensions = root / 'agent/extensions'
    extensions.mkdir(parents=True)
    package = Path(__file__).resolve().parents[1]
    if copy_test:
        # Exercise the real click handler without ever writing the desktop clipboard.
        (extensions / 'copy-test.ts').write_text(f"""
import {{ writeFileSync }} from 'node:fs';
import {{ registerResponseUI }} from {json.dumps(str(package / 'index.ts'))};
export default pi => registerResponseUI(pi, async text => writeFileSync('copied.txt', text));
""")
    else:
        (extensions / 'response-ui').symlink_to(package)
    (extensions / 'probe.ts').write_text(PROBE)
    usage = dict(input=0, output=0, cacheRead=0, cacheWrite=0)
    message = dict(role='assistant', provider='openai', api='openai-responses', model='test',
                   timestamp=1760000000000, stopReason='stop',
                   usage=dict(**usage, totalTokens=0, cost=dict(**usage, total=0)),
                   content=[dict(type='text', text='FIRST `한글`\n\n- SECOND\n- THIRD\n\nLAST')])
    if copy_test:
        message['content'][0]['text'] = 'FIRST\n\n```ts\nconst other = 1;\n```\n\n```bash\n\techo 안녕\n\necho done\n```\n\nLAST'
    with (root / 'fixture.jsonl').open('w') as f:
        for entry in [dict(type='session', version=3, id='test', cwd=str(root)),
                      dict(type='message', id='a1', parentId=None, message=message)]:
            print(json.dumps(dict(entry, timestamp='2026-01-01T00:00:00.000Z')), file=f)


def exercise(root, fd, copy_test):
    def read(seconds, marker=None):
        output = bytearray()
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if not select.select([fd], [], [], max(0, deadline - time.monotonic()))[0]:
                break
            data = os.read(fd, 65536)
            if not data:
                break
            output.extend(data)
            if marker and marker in output:
                return output
        if marker:
            raise AssertionError(f'Missing {marker!r}: {output[-400:]!r}')
        return output

    def send(text):
        os.write(fd, text.encode())

    startup = read(12, b'FIRST') + read(0.35)
    if copy_test:
        if b'\x1b[38;2;86;182;194mconst' not in startup or b'\x1b[38;2;198;120;221m1' not in startup:
            raise AssertionError('Missing One Monokai colors for TypeScript storage and number')
    send('/reload\r')
    read(12, b'Reloaded')
    send('draft')
    read(2, b'draft')
    read(0.15)
    label = '[인용]'.encode()
    if copy_test:
        for row in range(1, 30):
            send(f'\x1b[<35;12;{row}M')
            frame = read(0.10)
            if b'bash' in frame and b'Copy' in frame and label in frame:
                break
        else:
            raise AssertionError('Missing bash Copy header after reload')
        send(f'\x1b[<0;42;{row}M\x1b[<0;42;{row}m')
        read(2, b'Copied')
        actual = (root / 'copied.txt').read_text()
        if actual != '\techo 안녕\n\necho done':
            raise AssertionError(f'Wrong block or altered whitespace: {actual!r}')
        read(3, b'Copy')
        send('z\x1d')
        read(0.3)
        if (root / 'editor.txt').read_text() != 'draftz':
            raise AssertionError('Copy changed the draft or editor focus')
        print('PASS: second Copy target, original whitespace, feedback, reset, draft and focus')
        return
    for row in range(1, 30):
        send(f'\x1b[<35;12;{row}M')
        frame = read(0.10)
        if label in frame:
            if b'FIRST' not in frame:
                raise AssertionError('Hover missed the first paragraph')
            break
    else:
        raise AssertionError('Missing hover button; check Pi mouse dispatch and Markdown caches')
    send('\x1b[<35;1;30M')
    if label in read(2, b'FIRST'):
        raise AssertionError('Button remained after leaving the paragraph')
    send(f'\x1b[<35;85;{row}M')
    read(2, label)
    send(f'\x1b[<0;85;{row}M\x1b[<0;85;{row}m')
    read(2, b'> FIRST')
    send('z\x1d')
    snapshot = root / 'editor.txt'
    for _ in range(50):
        read(0.04)
        if snapshot.exists():
            break
    actual = snapshot.read_text()
    expected = 'draft\n\n> FIRST 한글\n\nz'
    if actual != expected:
        raise AssertionError(f'Editor after click and typing: {actual!r} != {expected!r}')
    print('PASS: discovery, reload, hover, leave, click, block selection, draft and cursor')


def run(root, copy_test):
    fixture(root, copy_test)
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 30, 90, 0, 0))
    env = {k: os.environ[k] for k in ('PATH', 'LANG', 'TMPDIR') if k in os.environ}
    env.update(HOME=str(root), TERM='xterm-256color')
    if copy_test:
        # Read only the local theme, not the user's session or Pi configuration.
        extensions = Path.home() / '.vscode/extensions'
        if 'PI_ONE_MONOKAI_THEME' in os.environ:
            env['PI_ONE_MONOKAI_THEME'] = os.environ['PI_ONE_MONOKAI_THEME']
        else:
            installed = json.loads((extensions / 'extensions.json').read_text())
            theme = next(item for item in installed if item['identifier']['id'] == 'azemoh.one-monokai')
            env['PI_ONE_MONOKAI_THEME'] = str(extensions / theme['relativeLocation'] / 'themes/OneMonokai-color-theme.json')
        if 'PI_VSCODE_EXTENSIONS' in os.environ:
            env['PI_VSCODE_EXTENSIONS'] = os.environ['PI_VSCODE_EXTENSIONS']
    command = ['pi', '--agent-dir', str(root / 'agent'), '--session', str(root / 'fixture.jsonl'),
               '--offline', '--tui-mode', 'fullscreen', '-ns', '-np', '-nc']
    with subprocess.Popen(command, cwd=root, stdin=slave, stdout=slave, stderr=slave, env=env) as pi:
        os.close(slave)
        try:
            exercise(root, master, copy_test)
        finally:
            pi.terminate()
            try:
                pi.wait(timeout=3)
            except subprocess.TimeoutExpired:
                pi.kill()
            os.close(master)


for copy_test in [False, True]:
    with tempfile.TemporaryDirectory() as directory:
        run(Path(directory).resolve(), copy_test)
