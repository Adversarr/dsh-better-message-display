<div align="center">
  <h1>Better Message Display</h1>
  <p>English | <a href="README.zh.md">中文</a></p>
  <p><strong>Explore charts, run interactive examples and review code in DeepSeek Harness Web.</strong></p>
  <p>
    <a href="#-core-features">Core Features</a> ·
    <a href="#-installation">Installation</a> ·
    <a href="https://www.npmjs.com/package/dsh-better-message-display">npm</a> ·
    <a href="#-quick-start">Quick Start</a> ·
    <a href="#-settings">Settings</a> ·
    <a href="examples/README.md">Demo Gallery</a> ·
    <a href="docs/dsh-integration.md">Compatibility</a>
  </p>
  <a href="examples/demos/optimizer.md"><img src="docs/images/optimizer.png" alt="A DSH answer explaining gradient descent beside a sidebar where you can change the learning rate and step through the updates" width="100%" /></a>
  <br />
  <sub>Change the learning rate in the sidebar and follow each step without losing your place in the answer.</sub>
</div>

## ✨ Core Features

This independent [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin adds [seven Markdown blocks](docs/components.md) to assistant replies. DSH keeps the original Markdown, so the conversation stays readable when you disable the plugin.

### Charts and financial reports

<table>
  <tr>
    <th width="50%">📈 Moving averages</th>
    <th width="50%">💰 Personal cash flow</th>
  </tr>
  <tr>
    <td><a href="examples/demos/markets.md"><img src="docs/images/markets.png" width="100%" alt="A fictional stock price, two moving averages and a zoom slider" /></a></td>
    <td><a href="examples/demos/personal-finance.md"><img src="docs/images/finance.png" width="100%" alt="An April cash flow statement, spending breakdown and flexible spending slider" /></a></td>
  </tr>
  <tr>
    <td><strong>Zoom in</strong> on the rebound. Hide the price line to see where the two averages cross.</td>
    <td><strong>Adjust spending</strong> in the inline simulator and compare the new savings rate with the monthly statement.</td>
  </tr>
</table>

### Interactive models

<table>
  <tr>
    <th width="50%">📐 Gradient descent</th>
    <th width="50%">⚙️ Pareto frontier</th>
  </tr>
  <tr>
    <td><a href="examples/demos/optimizer.md"><img src="docs/images/optimizer-sidebar.png" width="100%" alt="Gradient descent diverging at a learning rate of 2.10 in the DSH sidebar" /></a></td>
    <td><a href="examples/demos/pareto.md"><img src="docs/images/pareto.png" width="100%" alt="Cache designs plotted by hourly cost and latency with a draggable budget limit" /></a></td>
  </tr>
  <tr>
    <td><strong>Step through the updates</strong> in the sidebar. Switch from <strong>Zigzag</strong> to <strong>Diverge</strong> to see when overshooting stops helping.</td>
    <td><strong>Set a budget</strong> or select a design on the frontier. See how much latency the next upgrade saves.</td>
  </tr>
</table>

### Arguments and code reviews

<table>
  <tr>
    <th width="50%">🕰️ The stopped clock</th>
    <th width="50%">💻 A search race condition</th>
  </tr>
  <tr>
    <td><a href="examples/demos/philosophy.md"><img src="docs/images/philosophy.png" width="100%" alt="A Mermaid argument map with two premises, a counterargument and suggested questions" /></a></td>
    <td><a href="examples/demos/coding.md"><img src="docs/images/coding.png" width="100%" alt="A code review with a file link, a proposed diff, a test tip and two follow-up prompts" /></a></td>
  </tr>
  <tr>
    <td><strong>Trace the premises</strong> in a Mermaid diagram. Expand the counterargument, then choose a question to add to your draft.</td>
    <td><strong>Jump to the cited line</strong>, inspect the diff and expand a sequence diagram to see which request finishes last.</td>
  </tr>
</table>

Select a screenshot for the prompt, walkthrough and complete reply. These screenshots show DSH Web with a local provider replaying scripted examples. All financial figures are fictional.

## 🚀 Installation

1. In DSH Web, open **Plugins → Add plugin**. If prompted, choose **Install a third-party plugin**.
2. Enter `dsh-better-message-display@latest` and confirm. The [npm package](https://www.npmjs.com/package/dsh-better-message-display) includes the built plugin.
3. Restart DSH if prompted, then reload the page.

To install or update from the command line, stop DSH Web and run these commands with Node.js 24 or later.

```sh
dsh plugin --profile web add dsh-better-message-display@latest
dsh web
```

<details>
<summary><strong>Build from source for development</strong></summary>

Stop DSH Web, then run these commands from the repository root using Node.js 24 or 26 and pnpm 12.29.0.

```sh
pnpm install --frozen-lockfile
pnpm build
dsh plugin --profile web add "$PWD"
dsh web
```

This links the checkout to your Web profile. Keep the directory in place and rebuild after updates.

To install a packaged copy instead, replace the last two commands with the following.

```sh
pnpm pack --out "$PWD/plugin.tgz"
dsh plugin --profile web add "$PWD/plugin.tgz"
dsh web
```

</details>

<details>
<summary><strong>Tested DSH versions</strong></summary>

| Web series | Verified releases |
| --- | --- |
| 0.2 | `0.2.2-rc.5`, `0.2.3-alpha.2`, `0.2.3-alpha.3`, `0.2.3-alpha.4` |
| 0.3 | `0.3.0-rc.1`, `0.3.0-rc.2` |

You can stay on 0.2. See [compatibility notes](docs/dsh-integration.md) for the startup issue in `0.2.3-alpha.1`. Desktop testing is limited to Mermaid sizing on `0.3.0-rc.1`.

</details>

## 💬 Quick Start

Check that **Better Message Display** is enabled under **Plugins**, then ask your model in a new conversation.

> Use the better-message-display skill. Draw a Mermaid flowchart with three steps, Read → Transform → Render. Show a bar chart of their durations, 15, 25 and 60 ms. Which step would you optimize first?

Hover over the diagram or focus its controls to zoom, view the source or export an SVG. The chart also supports PNG export. If you get plain text, ask for separate `mermaid` and `chart` fences.

The plugin adds a short system prompt hint and an on-demand [skill](src/guidance.ts). Ordinary `html`, `json` and `diff` fences still show code. Suggestions fill the draft and review cards describe changes. You decide what to send or edit.

## 🔧 Settings

Choose your language in **Settings → General → Language**. The plugin follows DSH and includes English and Simplified Chinese. Other languages use DSH’s fallback chain. Switching languages updates the controls and keeps the original reply, draft and running widgets intact.

Open **Settings → Message Display** to adjust the following preferences.

| Setting | Choices |
| --- | --- |
| Display density | Choose **Standard** or **Compact** for tighter spacing. |
| Mermaid sizing | **Auto** (default) keeps labels readable. **Fit width** shows wide diagrams without horizontal scrolling. **100%** uses the diagram’s natural size. The toolbar overrides the setting for one diagram. |
| Interactive preview destination | Use the native right sidebar. [Better Sidebar](https://github.com/omdsh-dev/DSH-better-sidebar) can also provide a bottom workbench or a floating window on [compatible versions](docs/dsh-integration.md#integration-choices-and-limits). |
| Auto-run interactive HTML widgets | Leave it off to review the source before running a widget. With auto-run on, non-file widgets may run during streaming, when you reopen a chat or after you stop a reply. |

The plugin saves these preferences in this browser’s local storage. If saving fails, check the warning beside the setting before reloading.

> [!IMPORTANT]
> **Check the path before opening workspace HTML.** Files always require a click. Unverified or changed files require confirmation. A symlink in a parent directory can lead outside the workspace.
>
> The iframe restricts scripts and network access. A self-navigation request can leave before the frame is removed. Optional Tailwind support loads a script from Google’s CDN. Downloaded HTML runs outside the sandbox when opened. See [HTML isolation and execution](docs/generative-ui.md).

### Disable or remove

Switch the plugin off under **Plugins**. If controls remain visible, restart DSH Web and reload the page. To uninstall, stop DSH Web and run the following command.

```sh
dsh plugin --profile web remove dsh-better-message-display
```

## 🛠️ Development

Run `pnpm check` to type-check, build, validate the documentation and examples, and run the tests.

[Design goals](docs/intent.md) · [Architecture](docs/architecture.md) · [Block syntax](docs/components.md) · [Streaming](docs/streaming.md) · [Testing](docs/testing.md)

[MIT](LICENSE) © 2026 Adversarr. The build includes third-party license notices in `lib/THIRD_PARTY_NOTICES.txt`.
