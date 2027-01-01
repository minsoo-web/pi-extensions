# response-ui

Quote response blocks and view syntax-highlighted code with line numbers and a copy button in Pi.

Pi fullscreen: hover an assistant paragraph, list or code block and click **[인용]**. The editor keeps the draft, appends a Markdown quote and leaves a blank line before the cursor. In regular mode, `/quote` quotes the last assistant text part, not the hovered block.

Top-level backtick fences in assistant replies appear as Leaf-style frames with line numbers. Use a Nerd Font for the colored language icons. In fullscreen mode, click **Copy** in the frame header to copy just the code. **✓ Copied** appears for 1.5 seconds. In regular mode the terminal owns mouse input, so the button is hidden. Very narrow windows fall back to Pi's original layout.

![Pi in Rex showing the 인용 button beside a paragraph and Copy above a syntax-highlighted TypeScript block](../../docs/screenshots/response-ui.png)

## One Monokai

Run `npm ci --ignore-scripts` at the repository root on a new machine. Pi reads the active installation of `azemoh.one-monokai` from `~/.vscode/extensions/extensions.json`. It uses the theme's TextMate rules, font styles and editor background with VS Code's built-in grammars. It does not start a language server or apply semantic tokens.

By default, Pi looks for built-in grammars in `/Applications/Visual Studio Code.app/Contents/Resources/app/extensions`, then in the equivalent directory in `RSCode.app`. To use another location, set `PI_VSCODE_EXTENSIONS` to the built-in extensions directory. Set `PI_ONE_MONOKAI_THEME` to override the theme JSON path. Keep included themes alongside the original. Run `/reload` after changes.

Unknown languages use the theme's default text color. If the theme or dependencies cannot load, Pi keeps its own syntax colors and shows a warning.

## Link the extension

From the repository root, if the extension is not linked yet:

```sh
mkdir -p ~/.pi/agent/extensions
ln -s "$PWD/packages/response-ui" ~/.pi/agent/extensions/
```

If upgrading, unlink the old `quote-response` directory symlink or standalone `quote-response.ts` before running `/reload` in Pi.

## Checks

In this directory, run **`npm run check`** after Pi upgrades. The color tests use One Monokai 1.3.0 and the local VS Code grammars.

- `npm test`: Node 22.19+ regression tests using the managed Pi release selected by `pi --version`. For a different layout set `PI_TEST_PACKAGES` to the directory containing `pi-tui` and `pi-coding-agent`. The repository pre-commit hook runs these tests when changes in this package are staged.
- `npm run test:pty`: Python 3 on macOS/Linux, with `pi` on PATH. Uses a temporary home, agent directory and synthetic session. It routes **Copy** to a temporary file, not the system clipboard. No prompt is submitted.

Tested with Pi 1.12.0. The Markdown cache and fullscreen mouse hooks are internal, so version upgrades require the terminal check as well as unit tests.
