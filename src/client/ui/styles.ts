/**
 * Single deduplicated CSS stylesheet for dsh-better-message-display client UI.
 *
 * Implements Modern Web Guidance patterns:
 * - Hover / focus-within / touch-visible floating icon toolbars
 * - >= 28px icon button targets (36px on coarse pointers), :focus-visible rings, forced-colors borders
 * - Progressive popover="hint" + CSS Anchor Positioning tooltips
 * - Native <dialog> modal scroll containment (overscroll-behavior: contain on dialog & ::backdrop)
 * - Container queries for responsive width adaptation
 */

const UI_STYLE_ID = 'bmd-ui-styles'

const UI_STYLESHEET = `
.bmd-sr-only {
  position: absolute !important;
  clip-path: inset(50%) !important;
  overflow: hidden !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  border: 0 !important;
  white-space: nowrap !important;
}

.bmd-widget-surface {
  position: relative;
  max-width: 100%;
  box-sizing: border-box;
  container-type: inline-size;
}

.bmd-floating-toolbar {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 8px;
  border: 1px solid var(--bmd-tb-border, rgba(128, 128, 128, 0.22));
  background: var(--bmd-tb-bg, rgba(24, 24, 27, 0.78));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.16);
  opacity: 0;
  pointer-events: none;
}

.bmd-inline-toolbar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.bmd-inline-toolbar[data-bmd-auto-hide="true"] {
  opacity: 0;
  pointer-events: none;
}

.bmd-widget-surface:hover > .bmd-floating-toolbar,
.bmd-widget-surface:focus-within > .bmd-floating-toolbar,
.bmd-floating-toolbar[data-bmd-toolbar-pinned="true"],
.bmd-widget-surface:hover .bmd-inline-toolbar[data-bmd-auto-hide="true"],
.bmd-widget-surface:focus-within .bmd-inline-toolbar[data-bmd-auto-hide="true"],
.bmd-inline-toolbar[data-bmd-toolbar-pinned="true"] {
  opacity: 1;
  pointer-events: auto;
}

@media (hover: none) {
  .bmd-floating-toolbar,
  .bmd-inline-toolbar[data-bmd-auto-hide="true"] {
    opacity: 1;
    pointer-events: auto;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .bmd-floating-toolbar,
  .bmd-inline-toolbar[data-bmd-auto-hide="true"] {
    transition: opacity 140ms ease-out;
  }
  .bmd-icon-btn,
  .bmd-toolbar-btn {
    transition: background-color 120ms ease-out, color 120ms ease-out, border-color 120ms ease-out, transform 100ms ease-out, opacity 120ms ease-out;
  }
}

.bmd-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 28px;
  min-block-size: 28px;
  padding: 4px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  cursor: pointer;
  line-height: 1;
  box-sizing: border-box;
}

.bmd-icon-btn[data-bmd-compact="true"] {
  min-inline-size: 24px;
  min-block-size: 24px;
  padding: 3px;
}

@media (pointer: coarse) {
  .bmd-icon-btn,
  .bmd-icon-btn[data-bmd-compact="true"] {
    min-inline-size: 36px;
    min-block-size: 36px;
    padding: 6px;
  }
}

@media (hover: hover) {
  .bmd-icon-btn:hover:not([aria-disabled="true"]):not(:disabled) {
    background: var(--bmd-btn-hover, rgba(128, 128, 128, 0.16));
  }
  .bmd-toolbar-btn:hover:not([aria-disabled="true"]):not(:disabled) {
    opacity: 0.92;
  }
}

.bmd-icon-btn:active:not([aria-disabled="true"]):not(:disabled),
.bmd-toolbar-btn:active:not([aria-disabled="true"]):not(:disabled) {
  transform: scale(0.96);
}

.bmd-icon-btn:focus-visible,
.bmd-toolbar-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-button-info-fill, #4176e6);
  outline-offset: 2px;
}

.bmd-icon-btn[aria-pressed="true"],
.bmd-icon-btn[data-bmd-highlight="true"] {
  background: var(--bmd-accent, #4176e6);
  color: #ffffff;
  border-color: var(--bmd-accent, #4176e6);
}

.bmd-icon-btn[aria-disabled="true"],
.bmd-icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (forced-colors: active) {
  .bmd-icon-btn,
  .bmd-floating-toolbar,
  .bmd-tooltip {
    border: 1px solid ButtonText;
  }
  .bmd-icon-btn[aria-pressed="true"] {
    background: Highlight;
    color: HighlightText;
    border-color: Highlight;
  }
}

/* Progressive popover="hint" tooltips anchored to toolbar icon triggers */
.bmd-tooltip[popover] {
  position: fixed;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--bmd-tb-border, rgba(128, 128, 128, 0.3));
  background: var(--bmd-tip-bg, #18181b);
  color: var(--bmd-tip-fg, #f3f4f6);
  font-size: 11px;
  line-height: 1.35;
  font-weight: 500;
  white-space: nowrap;
  max-width: min(260px, 90vw);
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.24);
  pointer-events: auto;
}

@supports (position-area: block-end) {
  .bmd-tooltip[popover] {
    inset: auto;
    margin: 6px 0 0 0;
    position-area: block-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  }
}

.bmd-floating-toolbar [interestfor],
.bmd-inline-toolbar [interestfor] {
  --interest-delay-start: 0.2s;
  --interest-delay-end: 0.1s;
  interest-delay: 0.2s 0.1s;
}

.bmd-floating-toolbar:has([interestfor]:is(:interest-source, .interest-source)) [interestfor],
.bmd-inline-toolbar:has([interestfor]:is(:interest-source, .interest-source)) [interestfor] {
  --interest-delay-start: 0s;
  interest-delay-start: 0s;
}

/* Native <dialog> Expand lightbox */
dialog.bmd-expand-dialog {
  padding: 0;
  border: 1px solid var(--bmd-dlg-border, rgba(128, 128, 128, 0.26));
  border-radius: 12px;
  background: var(--bmd-dlg-bg, #151517);
  color: var(--bmd-dlg-fg, #f3f4f6);
  width: min(94vw, 1440px);
  height: min(90vh, 960px);
  max-width: 96vw;
  max-height: 94vh;
  margin: auto;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}

dialog.bmd-expand-dialog[open] {
  display: flex;
  flex-direction: column;
}

dialog.bmd-expand-dialog:modal {
  overscroll-behavior: contain;
}

dialog.bmd-expand-dialog::backdrop {
  background: rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
  overflow: hidden;
  overscroll-behavior: contain;
}

@media (prefers-reduced-motion: no-preference) {
  dialog.bmd-expand-dialog[open] {
    animation: bmd-dialog-in 150ms ease-out both;
  }
  @keyframes bmd-dialog-in {
    from { opacity: 0; transform: scale(0.985); }
    to { opacity: 1; transform: scale(1); }
  }
}

/* Scrollable containers with clean thin scrollbars */
.bmd-scroll-pane {
  scrollbar-width: thin;
  scrollbar-color: rgba(128, 128, 128, 0.35) transparent;
}

.bmd-diagram-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.bmd-diagram-controls > span:not(:empty) {
  margin-inline-end: auto;
  font-variant-numeric: tabular-nums;
}

.bmd-diagram-controls > span:empty { display: none; }

.bmd-diagram-controls .bmd-inline-toolbar,
.bmd-expand-dialog:has([data-bmd-mermaid-zoom]) .bmd-inline-toolbar {
  max-width: 100%;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.bmd-expand-dialog:has([data-bmd-mermaid-zoom]) > header {
  flex-wrap: wrap;
}

.bmd-icon-btn:is([data-bmd-action="zoom-auto"], [data-bmd-action="zoom-actual"]) {
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
}

.bmd-diagram-viewport {
  overflow: auto;
  display: flex;
  min-width: 0;
}

.bmd-diagram-viewport > div {
  flex: none;
  min-width: 100%;
  margin: auto;
}

.bmd-diagram-viewport[data-bmd-mermaid-expand-canvas] {
  margin: 16px;
  flex: 1 1 auto;
  min-height: 0;
}

.bmd-diagram-viewport[tabindex] {
  cursor: grab;
}

.bmd-diagram-viewport[tabindex]:active {
  cursor: grabbing;
  user-select: none;
}

/* Historical follow-ups subtly muted until hovered or focused */
.bmd-followups-stale {
  opacity: 0.56;
}
.bmd-followups-stale:hover,
.bmd-followups-stale:focus-within {
  opacity: 1;
}
@media (prefers-reduced-motion: no-preference) {
  .bmd-followups-stale {
    transition: opacity 150ms ease-out;
  }
}

@container (max-width: 440px) {
  .bmd-floating-toolbar {
    top: 4px;
    right: 4px;
    padding: 2px;
  }
}
`

export function installUiStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  let style = document.querySelector<HTMLStyleElement>('style[data-bmd-owners]#' + UI_STYLE_ID)
  if (!style) {
    if (document.getElementById(UI_STYLE_ID)) return () => {}
    style = document.createElement('style')
    style.id = UI_STYLE_ID
    style.textContent = UI_STYLESHEET
    document.head?.appendChild(style)
  }
  const node = style
  node.dataset.bmdOwners = String(Number(node.dataset.bmdOwners ?? 0) + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const owners = Number(node.dataset.bmdOwners) - 1
    if (!owners) node.remove()
    else node.dataset.bmdOwners = String(owners)
  }
}
