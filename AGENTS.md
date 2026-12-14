# Contributing to dsh-better-message-display

Keep code, documentation, examples, review notes and commits in English, except for translated resources and [the Chinese README](README.zh.md). Keep both README files in sync. Use typed locale keys for plugin UI text and preserve user-authored content. Respond to users in their preferred language.

## Before changing a renderer

Read the [intent](docs/intent.md), [architecture](docs/architecture.md) and [DSH integration notes](docs/dsh-integration.md). Check the relevant [component](docs/components.md), [streaming](docs/streaming.md) and [HTML](docs/generative-ui.md) contracts. Inspect the worktree and keep the change scoped.

## Boundaries

- Extend DSH through additive fence slots. Preserve native Markdown and readable source fallbacks.
- Leave DSH core and stored conversations untouched. Never submit a suggestion, apply a review edit or broaden file access on the reader's behalf.
- Keep the iframe sandbox, CSP, file approval and [message validation](docs/generative-ui.md#isolation-and-csp) intact.
- Probe optional services independently. Test changes to host assumptions in a disposable DSH Web profile using synthetic data.

## Verification

Update the relevant guide and [examples](examples/README.md). Run `pnpm check` and report the applicable [case IDs](docs/testing.md). Separate source inspection, simulated checks and live Web results. Record version-specific findings in the integration notes. Publish or contact third parties only when explicitly requested.
