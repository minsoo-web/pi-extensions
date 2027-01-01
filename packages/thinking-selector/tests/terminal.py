"""Exercise the installed Pi in a disposable agent directory and PTY."""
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

SHORTCUT = b'\x1b[108;6u'


def exercise(root, fd):
    def send(data):
        os.write(fd, data)

    def expect(marker):
        output = bytearray()
        deadline = time.monotonic() + 8
        while marker not in output:
            if not select.select([fd], [], [], max(0, deadline - time.monotonic()))[0]:
                raise AssertionError(f'Missing {marker!r}: {output[-1200:]!r}')
            output.extend(os.read(fd, 65536))
        return output

    def check_state(level, draft):
        send(b'\x1d')
        expect(b'PROBED')
        state = json.loads((root / 'state.json').read_text())
        assert state == [level, draft], state

    expect(b'probe.ts, thinking-selector')
    send(b'/reload\r')
    expect(b'Reloaded')
    send(b'\x0c')  # Legacy Ctrl+L must still open the model picker.
    expect(b'Model Name:')
    send(b'\x1b')
    time.sleep(0.2)
    send(b'draft\x1b[D')
    expect(b'draf')
    send(SHORTCUT)
    menu = expect(b'to cancel')
    assert b'Thinking Level' in menu and b'Light reasoning' in menu
    assert b'Very brief reasoning' not in menu
    send(b'\x1b[B\r')  # medium -> high, not low
    expect(b'Thinking level: high')
    send(b'!')
    check_state('high', 'draf!t')
    assert json.loads((root / 'agent/settings.json').read_text())['defaultThinkingLevel'] == 'medium'

    send(SHORTCUT)
    expect(b'Thinking Level')
    send(b'\x1b[A')
    expect(b'Moderate reasoning')
    send(b'\x1b')
    expect(b'draf!')
    send(b'?')
    check_state('high', 'draf!?t')

    send(SHORTCUT)
    expect(b'Thinking Level')
    send(b'low\x13')
    expect(b'Default thinking level: low')
    check_state('low', 'draf!?t')
    assert json.loads((root / 'agent/settings.json').read_text())['defaultThinkingLevel'] == 'low'
    for level in ('medium', 'high', 'medium', 'high'):
        send(b'\x1b[Z')
        check_state(level, 'draf!?t')
    assert json.loads((root / 'agent/settings.json').read_text())['defaultThinkingLevel'] == 'low'
    print('PASS: Shift+Tab, reload, Ctrl+L, supported levels, Enter, Esc, draft, cursor, search, Ctrl+S')


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory).resolve()
    agent = root / 'agent'
    extensions = agent / 'extensions'
    extensions.mkdir(parents=True)
    (agent / 'keybindings.json').write_text(json.dumps({'app.thinking.cycle': []}))
    (extensions / 'thinking-selector').symlink_to(Path(__file__).resolve().parents[1])
    (extensions / 'probe.ts').write_text(r"""
import { writeFileSync } from 'node:fs';
export default function (pi) {
  pi.on('session_start', (_, ctx) => {
    ctx.ui.onTerminalInput(data => {
      if (data !== '\x1d') return;
      writeFileSync('state.json', JSON.stringify([pi.getThinkingLevel(), ctx.ui.getEditorText()]));
      process.stdout.write('\x1b]0;PROBED\x07');
      return { consume: true };
    });
  });
}
""")
    model = dict(id='fixture-model', reasoning=True, thinkingLevelMap=dict(minimal=None))
    provider = dict(api='openai-completions', baseUrl='http://127.0.0.1:1/v1', apiKey='dummy', models=[model])
    (agent / 'models.json').write_text(json.dumps(dict(providers=dict(fixture=provider))))
    (agent / 'settings.json').write_text(json.dumps(dict(defaultThinkingLevel='medium')))
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 32, 110, 0, 0))
    env = {k: os.environ[k] for k in ('PATH', 'LANG', 'TMPDIR') if k in os.environ}
    env.update(HOME=str(root), TERM='xterm-256color')
    command = ['pi', '--agent-dir', str(agent), '--model', 'fixture/fixture-model',
               '--offline', '--no-session', '--no-mcp', '--tui-mode', 'fullscreen', '-ns', '-np', '-nc']
    with subprocess.Popen(command, cwd=root, stdin=slave, stdout=slave, stderr=slave, env=env) as pi:
        os.close(slave)
        try:
            exercise(root, master)
        finally:
            pi.terminate()
            os.close(master)
