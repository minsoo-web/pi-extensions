"""Run the real Pi TUI offline, with a faux provider and two disposable CLIs."""
import fcntl
import json
import os
from pathlib import Path
import pty
import select
import shutil
import struct
import subprocess
import tempfile
import termios
import time


def setup(root):
    extensions = root / "agent/extensions"
    extensions.mkdir(parents=True)
    (extensions / "rex-tab-title").symlink_to(Path(__file__).resolve().parents[1])
    (extensions / "fixture.ts").write_text("""
import { fauxProvider, fauxAssistantMessage } from "@earendil-works/pi-ai";
export default function (pi) {
  const fake = fauxProvider({provider: "fixture", models: [{id: "demo"}]});
  fake.setResponses(Array.from({length: 10}, () => fauxAssistantMessage("REPLIED")));
  pi.registerProvider(fake.provider);
  pi.on("session_start", (_, ctx) => {
    const hasUser = ctx.sessionManager.getEntries().some(e => e.type === "message" && e.message.role === "user");
    process.stdout.write(hasUser ? "\\x1b]0;HISTORY-READY\\x07" : "\\x1b]0;READY\\x07");
  });
  pi.on("agent_settled", () => process.stdout.write("\\x1b]0;SETTLED\\x07"));
}
""")
    skill = root / "agent/skills/plan"
    skill.mkdir(parents=True)
    (skill / "SKILL.md").write_text("---\nname: plan\ndescription: Test skill\n---\nPrivate instructions\n")
    (root / "rex").write_text("""#!/usr/bin/env python3
import json, sys
from pathlib import Path
args = sys.argv[1:]
if "whoami" in args:
    print(json.dumps(dict(block_id="block:test", window_id=Path("window").read_text())))
elif "rename" in args:
    with open("changes", "a") as log:
        print(json.dumps(args), file=log)
""")
    (root / "pi").write_text("""#!/usr/bin/env python3
import json, os, sys, time
from pathlib import Path
with open("calls", "a") as log:
    print(json.dumps([sys.argv[1:], sys.stdin.read()]), file=log)
Path("child").write_text(str(os.getpid()))
while Path("hold").exists():
    time.sleep(0.01)
print(Path("reply").read_text())
""")
    for name in ("rex", "pi"):
        (root / name).chmod(0o755)
    (root / "window").write_text("window:original")
    (root / "reply").write_text("로그인 오류 수정")


def exercise(root, fd, scenario):
    def wait(marker):
        until = time.monotonic() + 8
        output = bytearray()
        while marker not in output:
            if not select.select([fd], [], [], max(0, until - time.monotonic()))[0]:
                raise AssertionError(f"Missing {marker!r}: {output[-1500:]!r}")
            output.extend(os.read(fd, 65536))

    def pump(seconds, until=lambda: False):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline and not until():
            if select.select([fd], [], [], 0.02)[0]:
                os.read(fd, 65536)

    def prompt(text):
        os.write(fd, text.encode() + b"\r")
        wait(b"SETTLED")

    def rows(name):
        path = root / name
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def command(name):
        os.write(fd, name.encode() + b"\r")
        wait(b"READY")

    wait(b"HISTORY-READY" if scenario == "resume" else b"READY")
    if scenario != "new":
        before = rows("calls")
        prompt("keep the current title")
        pump(0.5)
        assert rows("calls") == before
        print(f"PASS: no subagent on {scenario}")
        return

    hold = root / "hold"
    hold.touch()
    prompt("/skill:plan fix login")
    pump(3, lambda: (root / "child").exists())
    assert (root / "child").exists()
    (root / "window").write_text("window:other")
    hold.unlink()
    pump(3, lambda: rows("changes"))
    assert [args[-2:] for args in rows("changes")] == [["window:original", "로그인 오류 수정"]], rows("calls")
    prompt("a different task")
    pump(0.4)
    [(args, text)] = rows("calls")
    assert text == "fix login" and text not in " ".join(args), (args, text)
    assert args[args.index("--model") + 1] == "fixture/demo"
    assert {"--no-session", "--no-tools", "--no-extensions", "--no-mcp",
            "--no-skills", "--no-context-files", "--no-prompt-templates"} <= set(args)
    print("PASS: nonblocking, original tab, first prompt only, raw skill arguments, model, isolation")

    command("/reload")
    prompt("already started")
    pump(0.4)
    assert len(rows("calls")) == 1
    command("/new")
    (root / "reply").write_text("새 작업")
    prompt("another session")
    pump(3, lambda: len(rows("changes")) == 2)
    assert rows("changes")[-1][-2:] == ["window:other", "새 작업"]
    print("PASS: reload ignores existing history, new session gets its own title")

    command("/new")
    hold.touch()
    old_pid = (root / "child").read_text()
    prompt("cancel this")
    pump(3, lambda: (root / "child").read_text() != old_pid)
    pid = int((root / "child").read_text())
    assert str(pid) != old_pid
    command("/new")
    pump(0.3)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        pass
    else:
        raise AssertionError("previous session subagent still running")
    hold.unlink()
    print("PASS: switching sessions cancels the pending title")

    (root / "reply").write_text("잘못된 제목\n설명 추가")
    prompt("reject invalid title")
    pump(0.5)
    assert len(rows("calls")) == 4 and len(rows("changes")) == 2
    print("PASS: invalid response leaves the title alone")


def run(root, scenario):
    env = {k: os.environ[k] for k in ("PATH", "LANG", "TMPDIR") if k in os.environ}
    env.update(HOME=str(root), TERM="xterm-256color", REX_BLOCK="block:test", PATH=f"{root}:{env['PATH']}")
    cmd = [shutil.which("pi"), "--agent-dir", str(root / "agent"), "--model", "fixture/demo",
           "--offline", "--no-mcp", "--tui-mode", "fullscreen", "-nc", "-np"]
    if scenario == "resume":
        cmd.append("--continue")
    elif scenario == "non-Rex terminal":
        env.pop("REX_BLOCK")
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 110, 0, 0))
    with subprocess.Popen(cmd, cwd=root, stdin=slave, stdout=slave, stderr=slave, env=env) as pi:
        os.close(slave)
        try:
            exercise(root, master, scenario)
        finally:
            pi.terminate()
            os.close(master)


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory).resolve()
    setup(root)
    run(root, "new")
    run(root, "resume")
    run(root, "non-Rex terminal")
