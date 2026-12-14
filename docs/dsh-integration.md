# DSH Web compatibility

Better Message Display 0.1.2 works with the Web profile on the 0.2 releases listed below. You can keep a working 0.2 installation. The plugin selects each sidebar operation by capability, so opening a tab and requesting fullscreen can use different generations of the API.

## Version checks

| DSH | Sidebar open | Fullscreen | Source inspected | Simulated service tests | Installed Web check |
| --- | --- | --- | --- | --- | --- |
| `0.2.2-rc.5` | `openResource` | Target and toggle | Yes | Pass | Pass |
| `0.2.3-alpha.1` | `openContent` | Target and toggle | Yes | Pass | Default host failed to start¹ |
| `0.2.3-alpha.2` | `openContent` | Target and toggle | Yes | Pass | Pass |
| `0.2.3-alpha.3` | `openContent` | Target and toggle | Yes | Pass | Pass |
| `0.2.3-alpha.4` | `openContent` | Target and toggle | Yes | Pass | Pass |
| `0.3.0-rc.1` | `openContent` | Enter and exit | Yes | Pass | Pass |
| `0.3.0-rc.2` | `openContent` | Enter and exit | Yes | Pass | Pass |

¹ On a clean npm install of [0.2.3-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.1), DSH failed at `--dump-config` before installing this plugin. Its boot module imports `EntryValidationError`, which `@deepseek-ai/cordis-plugin-loader@1.1.0` did not export. The same Web checks passed in a separate diagnostic installation with Cordis 4.2.0, loader, group and include 1.2.0, and timer 1.3.0. Use a passing 0.2 release for a stock installation.

The [manifest](../package.json) declares a compatibility range. Only the releases marked **Pass** completed the checks with the host's default dependency resolution. Desktop and other releases were outside this run.

## What the checks covered

- **Public npm installation (partial INT-1).** With DSH Web `0.3.0-rc.2`, Node.js 24.22.3 and pnpm 12.29.0, installing `dsh-better-message-display@latest` from the public npm registry resolved to `0.1.2`. An isolated Web profile contained one plugin layer. The loopback Web server returned HTTP 200 and included the plugin in the page. This check covered CLI installation and startup only.
- **Source inspection.** Compared the released chat fence contract, client module loader, sidebar interfaces, session hooks and workspace services. The [bridge](../src/client/dsh-services.ts) probes for `commandTarget()` and `toggleFullscreen(target)` independently of `openContent`. On the 0.3 RCs it uses `enterFullscreen()` and `exitFullscreen()`.
- **Simulations.** [Service tests](../tests/dsh-services.test.ts) cover the three API combinations above, missing services and session guards. React tests use simulated chat snapshots and browser APIs to check streaming transitions, user consent, cleanup and fallbacks. A shared API shape runs the same simulation across versions.
- **Installed Web checks.** Used Node.js 24.22.3, pnpm 12.29.0, an isolated `DSH_HOME` per version, a scratch workspace and Chromium. Installed the tarball through the DSH CLI, then sent synthetic prompts through DSH to a loopback provider. Verified all seven renderers, diagram zoom and expansion, disclosure toggling, draft insertion, interactive HTML, right-sidebar fullscreen and return, and confirmation before running an unverified file. Paused streaming mid-fragment, after a document and during a split closer. Checked that only the first sidebar request opened separately. Disabled and re-enabled the plugin in **Plugins**, then removed it with the CLI and checked the composed configuration. Also exercised a linked checkout on `0.3.0-rc.1`.
- **Display checks.** On `0.2.3-alpha.4`, tested chart fit, diagram zoom and Fit, and light → dark → light at viewport widths of 360, 680 and 1,100 px. The examples use synthetic responses in DSH Web. Earlier checks with a temporary renderer mounted in the DSH shell covered layout only.
- **Language checks (I18N-1–5).** On each passing version above, installed the bilingual tarball and switched English → Simplified Chinese → English in DSH Web. Checked all seven blocks, settings navigation, plugin metadata and sidebar titles. The chart SVG stayed mounted. Diagram zoom, expanded details, editable draft, inline and sidebar inputs and pending file confirmation survived the switch. Exercised fullscreen, return to inline, disable and re-enable. A linked checkout also ran on `0.3.0-rc.1`. On `0.2.3-alpha.4`, checked block widths at 360, 680 and 1,100 px in both languages, themes and densities. Missing and replaced locale services, fallback languages, storage failures and exact file read counts have simulated coverage.

These checks exercise a subset of the [test cases](testing.md). They do not measure how often a model chooses the right block. No external model, personal chat history or Desktop client was used for the compatibility run.

## Mermaid sizing checks

With Better Message Display 0.1.2 linked from a checkout, the following checks covered the sizing controls in `PREF-2` and `MER-1` separately from the Web compatibility run.

- **Web `0.2.2-rc.5` in Chrome.** Changing the setting updated the inline toolbar for all three modes. **Fit width** survived a page reload. Switching back to **Auto** restored automatic sizing.
- **Desktop `0.3.0-rc.1` on macOS with Better Sidebar `0.33.0`.** Both wide diagrams switched to **Fit width** and the horizontal scroll hints disappeared. The setting persisted when reopening Settings. Checked **100%**, then restored **Auto** and confirmed both diagrams showed the scroll hint again. This check covers diagram sizing only.
- **Simulated checks.** React tests cover default and invalid stored values, storage failures, cross-tab changes, separate zoom controls for identical diagrams and independent zoom in **Expand**.

## Integration choices and limits

- **Packaging.** Follow the [DSH bundle guide](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.2/docs/user/develop/basic/publish.md). The host is an ESM entry, the patch adds a Cordis row, and the client uses DSH's module loader and React instance. Install and remove shared CSS with the client effect. Keep previews scoped to the session and release them on disposal.
- **Markdown.** Register one [chat fence](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/packages/client/ui-chat/README.md#L44) per language. In earlier `0.3.0-rc.1` checks, native alerts appeared as quotes and raw `<details>` as text. A small [card renderer](components.md) supplies a limited Markdown subset inside cards. DSH still renders the surrounding reply. Empty fences can bypass the extension slot.
- **Streaming.** DSH provides a message-level streaming flag. Early HTML execution and follow-ups also depend on the current chat snapshot and DOM structure. If association is ambiguous, the plugin withholds early fragment execution or leaves suggestions inert. See [streaming](streaming.md) and the [HTML isolation limits](generative-ui.md#isolation-and-csp).
- **Portability.** The [local interfaces](../src/types/dsh.d.ts) keep builds independent of the DSH monorepo. Check them against releases when upstream contracts change. The plugin uses scoped controls, DSH theme values and the [native locale service](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/packages/client/locale/README.md). The standalone checks cover dictionary parity and visible literals without depending on the monorepo toolchain.
- **Optional previews.** A previous Web check covered the bottom workbench with `dsh-better-sidebar@0.33.0` on `0.2.2-rc.5`. Floating windows require the optional `windowHost` capability. Their integration with 0.35.1 has source and simulated coverage only. The version table uses the native sidebar.
