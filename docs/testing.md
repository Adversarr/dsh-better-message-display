# Testing

Run the automated checks from the repository root with Node.js 24 or 26 and the pnpm version in [package.json](../package.json). CI runs the same checks and verifies the tarball on both Node versions.

```sh
pnpm install --frozen-lockfile
pnpm check
```

This checks types, builds the plugin, checks local documentation links and fixture extraction, and runs Vitest. The tests use a restricted VM and simulated browser and DSH services. To validate the examples alone without opening any ports, run `node scripts/fixture-server.mjs --check`.

On Node.js 26, the built-in `localStorage` global can mask jsdom's storage even when no storage file is configured. The [Vitest configuration](../vitest.config.ts) disables Node's Web Storage in test workers so jsdom supplies its own storage for preference and locale tests. No shell flags or storage files are needed.

Record source inspection, automated checks and live Web results separately in [DSH integration](dsh-integration.md). Include the case IDs, plugin build, DSH version, browser and any optional sidebar plugin. A simulated provider exercises DSH rendering but cannot show how a real model chooses a presentation.

## Verify and publish a release

Run **Actions → Publish to npm → Run workflow** on `main` to check both Node versions and download the verified Node 24 artifact, `plugin.tgz`. Manual runs always skip publishing. For `INT-1`, use the absolute path to this tarball in place of the checkout in the [disposable Web profile](#reproduce-a-reply-in-dsh-web).

Configure the package's [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub Actions, owner `Adversarr`, repository `dsh-better-message-display`, workflow `publish.yml` and a blank environment. Enable **Allow npm publish**. No npm token or separate dist-tag permission is needed. Make the first automated release within two days of creating the connection.

For a release, commit a new stable version in `package.json` and push it to `main`. After CI passes, run these commands from that commit. **Pushing the tag publishes the package publicly.**

```sh
tag="v$(node -p "require('./package.json').version")"
git tag -a "$tag" -m "Release $tag"
git push origin "refs/tags/$tag"
```

The [publish workflow](../.github/workflows/publish.yml) runs [CI](../.github/workflows/ci.yml) again on the tagged commit. Only a new `vX.Y.Z` tag matching the packed plugin version can publish. After both checks pass, a separate job publishes the same Node 24 tarball using OIDC. Check `npm view dsh-better-message-display@latest version --registry=https://registry.npmjs.org/` before announcing the release.

## Reproduce a reply in DSH Web

The [fixture server](../scripts/fixture-server.mjs) returns scripted replies and counts requests to a separate local server. Use synthetic messages and files only. In one terminal, start it from the repository root and wait for `BMD_SERVERS_READY`.

```sh
BMD_LLM_PORT=31951 BMD_CANARY_PORT=31952 node scripts/fixture-server.mjs
```

In another terminal, run this Bash example from the built checkout with DSH `0.3.0-rc.1`. It creates a disposable Web profile, points the default workspace at temporary storage and uses a dummy credential. If a port is busy, change it consistently in all commands.

```bash
(
  set -eu
  plugin="$PWD"
  testdir="$(mktemp -d)"
  echo "Test directory $testdir"
  export DSH_HOME="$testdir/home"
  mkdir -p "$DSH_HOME" "$testdir/documents" "$testdir/work"
  cd "$testdir/work"
  dsh --profile web --dump-config > /dev/null
  dsh plugin --profile web add "$plugin"
  cat > "$DSH_HOME/profiles/web/cordis.patch.yml" <<YAML
- id: workspace-controller
  config:
    documentsDirectory: "$testdir/documents"
- id: agent-default-model
  config:
    provider: local-demo
    model: fixture
- id: llm-pi-ai
  config:
    providers:
      local-demo:
        displayName: Demo
        apiKeyEnv: DEMO_TOKEN
        api: openai-completions
        baseURL: http://127.0.0.1:31951/v1
        compat:
          thinkingFormat: deepseek
        models:
          - id: fixture
            name: Local fixture
            contextWindow: 131072
            maxTokens: 16384
YAML
  env -i PATH="$PATH" HOME="$DSH_HOME" DSH_HOME="$DSH_HOME" \
    DEMO_TOKEN=demo DSH_NO_TELEMETRY=1 \
    dsh web --host 127.0.0.1 --no-open --port 31953
)
```

Open the URL DSH prints in a fresh browser profile. Confirm **Local fixture** is selected. For a [gallery demo](../examples/README.md), send the first paragraph below its title exactly as written. The server returns the Markdown in the outer code block. For a streaming test, send `[SCENARIO:GUI1_STREAMING]` in a new chat. In a third terminal, inspect `activeHolds` and release one pause at a time. With one active reply, repeat the second command after each observation.

```sh
curl --fail http://127.0.0.1:31951/control/telemetry
curl --fail --request POST http://127.0.0.1:31951/control/release
```

The queue slider pauses mid-script, after the document, at each of two closing backticks and during trailing prose. By default, wait for the reply to finish and click **Run**. Repeat with **Settings → Message Display → Auto-run interactive HTML widgets** enabled. The slider should appear after 500 ms at the document pause. Set it to six workers and verify it stays there through the remaining pauses and completion.

Use the same `[SCENARIO:NAME]` syntax for the cases below. Stop DSH and the fixture server with Ctrl+C when finished. Discard only the temporary test directory printed above.

## DSH integration

| ID | What to check |
| --- | --- |
| INT-1 | Install, disable, re-enable and remove the plugin in the test profile. Look for duplicate registrations, lingering frames and changes to stored Markdown or file links. Repeat with a packed tarball. |
| INT-2 | Compare assistant text, Reasoning, compaction, tool output and user messages. Record where the fence slot runs. Ordinary `html`, `json`, `diff` and `patch` stay native. |
| INT-3 | Check `height=300`, `placement=sidebar` and quoted titles. Compare an empty fence with a nonempty `file: demos/queue.html` directive. |
| INT-4 | Compare identical final text after completion, Stop and replay. Record the available streaming and message signals, including a final event with no new text. |
| INT-5 | Compare native GFM alerts and `<details>` with plugin callouts and disclosures while streaming and after reload. |
| INT-6 | Check prompt and skill disposal (INT-6A, AGT-1) and iframe isolation (INT-6B, GUI-2). |
| AGT-1 | Use `AGT1_SKILL_CALL` and inspect telemetry. Expect one prompt hint, a catalog entry and skill content only on demand. After disablement, check a fresh chat. Separately assess a real model’s choices for a command, latency comparison, retry flow and literal HTML. |

## Language and preference checks

| ID | What to check |
| --- | --- |
| I18N-1 | Compare keys and named placeholders in both dictionaries. Check for empty strings, invisible characters and untranslated literals in JSX and toolbar props. |
| I18N-2 | Switch English → Simplified Chinese → English under **Settings → General**. Check the navigation label, seven renderers, nested content, tooltips, status messages and accessible names. Authored text and code stay unchanged. |
| I18N-3 | Simulate a missing, late or replaced locale service. Check English fallback, host language fallback and dictionary disposal. |
| I18N-4 | Change language with an active chart, zoomed diagram, open disclosure, populated draft, running inline and sidebar widgets and pending file confirmation. Check that no file is reread, no script restarts and no permission changes. |
| I18N-5 | Check both exported locale files in the tarball and the localized title and introduction in **Plugins**. |
| PREF-1 | Block storage access and simulate quota errors while turning off auto-run. Verify field-specific warnings, retained in-memory preferences, cross-tab updates and cleanup. |
| PREF-2 | Under **Mermaid sizing**, switch a wide diagram from **Auto** to **Fit width** to **100%**. Check the inline width immediately and after reload. Toolbar zoom stays local, **Expand** keeps its own zoom, and missing or invalid preferences use **Auto**. |

## Diagrams and charts

Repeat the [diagram](../examples/mermaid.md) and [chart](../examples/charts.md) examples at 360, 680 and 1,100 px in both display densities. Check [streaming rules](streaming.md) and [sizing limits](components.md).

| ID | What to check |
| --- | --- |
| STR-1 | Use `STR1_SLOW_STREAM` and `STR1_HOLD_COMPLETE`. Stable chart candidates can render after 500 ms and diagrams after 1,500 ms. Errors wait until completion. Test Stop on malformed and valid unclosed blocks. A final empty chunk must not restart the render. |
| STR-2 | Use `STR2_INTERACTIVE` and `STR2_TRAILING_TURN`. Preserve zoom and legend choices through later text, theme changes, source toggles and resize. Identical blocks remain independent. Replacing a failed block with valid input should recover. |
| MER-1 | Compare `MER1_VALID` and `MER1_ADVERSARIAL`. Check SVG export, readable labels, Fit, 100%, dragging, arrow keys and Escape. Reject active markup and disallowed directives without external loads. |
| CHT-1 | Compare `CHT1_VALID` and `CHT1_ADVERSARIAL`. Check height limits, SVG and PNG exports, centered small charts and the automatic slider threshold at 24 categories. Invalid or unsafe options should expose source locally. |

## Interactive HTML

Use the [queue examples](../examples/generative-ui.md) and [sandbox contract](generative-ui.md). For request checks, visit `http://127.0.0.1:31952/positive-control` and verify the hit at `/__canary/stats` on that port before testing blocked loads.

| ID | What to check |
| --- | --- |
| GUI-1 | Repeat the slider exercise with auto-run off and on. Check Reset, replay, false closing tags and changed source. A new payload or session clears manual approval. |
| GUI-2 | With `GUI2_CSP_CANARY`, check opaque origin and blocked parent access, forms, popups, top navigation and external resources. Test `GUI2_SELF_NAV` separately. A request can reach the counter before the frame is removed. `GUI2_TAILWIND` may contact the allowed CDN. |
| GUI-3 | Change theme during `GUI3_CANVAS` and the slider exercise. Check redraw, state preservation, Expand, Escape from inside the frame and focus restoration. |
| GUI-4 | Try `GUI4_GROW_SHRINK` at 360, 639 and 640 px. Check height caps and shrinkage. Use `GUI4_CONCURRENT_ERROR` to verify sibling isolation. Simulate foreign, oversized and rapid bridge messages. |
| GUI-5 | `GUI5_PLAIN_HTML` must display literal HTML without an iframe. |
| SIDE-1 | Release `SIDE1_STREAMING` in stages. With auto-run on, only the first non-file sidebar request opens separately. Test Close, Return inline, Stop and replay. Check one running instance per widget, fullscreen and standalone downloads using trusted examples. |
| SIDE-2 | In the disposable workspace, create `demos/queue.html` with harmless inline HTML. Run `SIDE2_FILE_SUITE`. Files require a click. Unverified or changed text needs confirmation. Check missing files, leaf symlinks, session switches and reload. See the [parent-directory symlink limitation](generative-ui.md#delivery-modes). |

## Review and follow-ups

| ID | What to check |
| --- | --- |
| REV-1 | For `REV1_SUITE`, create a disposable `src/worker.py` with at least 21 lines. The [review card](../examples/code-review.md) opens line 18, falls back to file-only navigation for reversed ranges and disables unsafe paths. No edits are applied. |
| CALL-1 | Try `CALL1_FLW1_SUITE` and the [rich reply](../examples/rich-messages.md). Check visible warning text, Enter and Space, disclosure state during streaming and preservation of nested charts on reopen. Only two explicitly closed visualizations may render per container. |
| FLW-1 | Only the final settled suggestion block should activate, with at most four prompts. Test selection direction, attachments, undo, stale drafts and a locked composer. Expect copy fallback when insertion fails and no submission. |
