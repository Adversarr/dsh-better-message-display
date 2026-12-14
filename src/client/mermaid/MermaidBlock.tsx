import { display, msg, useTranslation, type DisplayText } from '../messages.ts'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { FenceLayerProps } from '../../types/dsh.d.ts'
import { useDisplayDensity, useMermaidSizing } from '../preferences.ts'
import { themeSignature, useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { BlockShell, LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import { ExpandDialog } from '../ui/ExpandDialog.tsx'
import {
  CodeIcon,
  ExpandIcon,
  VectorSvgIcon,
} from '../ui/Icons.tsx'
import { useStableSource } from '../use-stable-source.ts'
import {
  defaultMermaidBackend,
  exportMermaidAsSvg,
  parseSvgIntrinsicDimensions,
  renderMermaidSafely,
} from './engine.ts'
import type { MermaidRenderBackend, SvgIntrinsicDimensions } from './engine.ts'
import { useMermaidViewport } from './viewport.tsx'

export const MERMAID_STABLE_DELAY_MS = 1500

export interface MermaidBlockProps extends FenceLayerProps {
  readonly backend?: MermaidRenderBackend
  readonly themeOverride?: DshTheme
}

interface MountedSvgState {
  readonly code: string
  readonly themeSig: string
  readonly svgElement: SVGSVGElement
  readonly intrinsic: SvgIntrinsicDimensions | null
}

interface RenderOutcomeState {
  readonly code: string
  readonly themeSig: string
  readonly ok: boolean
  readonly errorMessage: DisplayText | null
}

function isAppendOf(next: string, prev: string): boolean {
  const trimmedPrev = prev.trim()
  if (trimmedPrev.length === 0) return false
  return next.trimStart().startsWith(trimmedPrev)
}

function MermaidBlockInner({
  code,
  streaming,
  children,
  sessionId,
  backend = defaultMermaidBackend,
  themeOverride,
}: MermaidBlockProps): ReactNode {
  const t = useTranslation()
  const theme = useDshTheme(themeOverride)
  const density = useDisplayDensity()
  const sizing = useMermaidSizing()
  const compact = density === 'compact'
  const currentThemeSig = themeSignature(theme)
  const reactId = useId()
  const blockId = `${sessionId ?? 'local'}:${reactId}`

  const { candidate } = useStableSource({
    source: code,
    streaming,
    delayMs: MERMAID_STABLE_DELAY_MS,
  })

  const [showSource, setShowSource] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [exportNotice, setExportNotice] = useState<DisplayText | null>(null)
  const [mountedSvg, setMountedSvg] = useState<MountedSvgState | null>(null)
  const [lastOutcome, setLastOutcome] = useState<RenderOutcomeState | null>(null)

  const seqRef = useRef(0)
  const lastOutcomeRef = useRef<RenderOutcomeState | null>(null)
  const inFlightKeyRef = useRef<string | null>(null)
  const themeRef = useRef<DshTheme>(theme)
  themeRef.current = theme

  // Auto-clear transient export toast
  useEffect(() => {
    if (!exportNotice) return
    const timer = setTimeout(() => setExportNotice(null), 2600)
    return () => clearTimeout(timer)
  }, [exportNotice])

  // Render effect intentionally depends on `candidate` (NOT `streaming`), so zero-char
  // finalization never cancels or duplicates a matching in-flight or already-settled render.
  useEffect(() => {
    if (candidate === null) {
      return
    }

    const requestKey = `${candidate}\0${currentThemeSig}`
    const prevOutcome = lastOutcomeRef.current
    if (
      prevOutcome &&
      prevOutcome.code === candidate &&
      prevOutcome.themeSig === currentThemeSig
    ) {
      return
    }
    if (inFlightKeyRef.current === requestKey) {
      return
    }

    const seq = ++seqRef.current
    inFlightKeyRef.current = requestKey
    const task = renderMermaidSafely(blockId, seq, candidate, themeRef.current, backend)

    void task.promise.then((result) => {
      if (inFlightKeyRef.current === requestKey && seqRef.current === seq) {
        inFlightKeyRef.current = null
      }
      if (!result || seqRef.current !== seq) return

      if (!result.ok) {
        const nextOutcome: RenderOutcomeState = {
          code: candidate,
          themeSig: currentThemeSig,
          ok: false,
          errorMessage: result.reason,
        }
        lastOutcomeRef.current = nextOutcome
        setLastOutcome(nextOutcome)
      } else {
        const nextOutcome: RenderOutcomeState = {
          code: candidate,
          themeSig: currentThemeSig,
          ok: true,
          errorMessage: null,
        }
        lastOutcomeRef.current = nextOutcome
        setLastOutcome(nextOutcome)
        setMountedSvg({
          code: candidate,
          themeSig: currentThemeSig,
          svgElement: result.svgElement,
          intrinsic: parseSvgIntrinsicDimensions(result.svgElement),
        })
      }
    })

    return () => {
      if (inFlightKeyRef.current === requestKey) {
        inFlightKeyRef.current = null
      }
      task.cancel()
    }
  }, [candidate, currentThemeSig, blockId, backend])

  const currentFailedOutcome =
    lastOutcome !== null &&
    lastOutcome.code === code &&
    lastOutcome.themeSig === currentThemeSig &&
    !lastOutcome.ok
      ? lastOutcome
      : null

  const showFinalError = !streaming && currentFailedOutcome !== null

  const canDisplayMountedSvg =
    !showFinalError &&
    mountedSvg !== null &&
    (mountedSvg.code === code || isAppendOf(code, mountedSvg.code))

  const isUpdatingPreview = canDisplayMountedSvg && mountedSvg.code !== code
  const activeSvgElement = canDisplayMountedSvg ? mountedSvg.svgElement : null
  const activeIntrinsic = canDisplayMountedSvg ? mountedSvg.intrinsic : null

  const inline = useMermaidViewport(activeSvgElement, activeIntrinsic, density, { sizing })
  const dialog = useMermaidViewport(expanded ? activeSvgElement : null, activeIntrinsic, density, { expanded: true })

  const handleExportSvg = useCallback(() => {
    if (!activeSvgElement) return
    const res = exportMermaidAsSvg(activeSvgElement, themeRef.current.bgBase)
    setExportNotice(res.ok ? msg('svgExported') : msg('svgFailed', { detail: res.reason }))
  }, [activeSvgElement])

  // Streaming placeholder (no valid preview rendered yet)
  if (!canDisplayMountedSvg && !showFinalError && streaming) {
    return (
      <BlockShell
        lang="mermaid"
        statusText={t('streamingDiagram')}
        statusTone="streaming"
        theme={theme}
        density={density}
        showSource={true}
        rawCode={code}
        nativeChildren={children}
        sourceMaxHeight={compact ? '160px' : '220px'}
      />
    )
  }

  const sharedActions = [
    {
      id: 'export-svg',
      icon: <VectorSvgIcon />,
      tooltip: t('exportSvg'),
      ariaLabel: t('diagramSvg'),
      onClick: handleExportSvg,
    },
    {
      id: 'toggle-source',
      icon: <CodeIcon />,
      tooltip: showSource ? t('hideSource') : t('viewSource'),
      ariaLabel: showSource ? t('hideDiagram') : t('showDiagram'),
      toggle: true,
      pressed: showSource,
      onClick: () => setShowSource(v => !v),
    },
  ]

  return (
    <>
      <BlockShell
        lang="mermaid"
        statusTone={showFinalError ? 'error' : isUpdatingPreview ? 'streaming' : 'neutral'}
        theme={theme}
        density={density}
        frameless={true}
        notice={isUpdatingPreview ? t('updating') : exportNotice && display(t, exportNotice)}
        errorMessage={showFinalError ? currentFailedOutcome.errorMessage : null}
        showSource={showFinalError || showSource}
        rawCode={code}
        nativeChildren={children}
      >
        {activeSvgElement ? (
          <>
            <div className="bmd-diagram-controls">
              <span style={{ color: theme.textSecondary }} aria-live="polite">
                {typeof inline.zoom === 'number' && inline.zoom !== 1
                  ? `${inline.canPan ? t('pan') + ' ' : ''}${Math.round(inline.layout.scale * 100)}%`
                  : inline.layout.horizontalScroll ? t('horizontal') : inline.layout.verticalClamped ? t('vertical') : ''}
              </span>
              <ActionToolbar
                ariaLabel={t('diagramActions')}
                theme={theme}
                variant="inline"
                compact={compact}
                pinned={inline.canPan || showSource || inline.zoom !== inline.defaultZoom}
                statusAnnouncement={isUpdatingPreview ? t('updating') : exportNotice && display(t, exportNotice)}
                items={[
                  ...inline.actions,
                  {
                    id: 'expand',
                    icon: <ExpandIcon />,
                    tooltip: t('expandDiagram'),
                    ariaLabel: t('expandDiagramView'),
                    highlight: inline.canPan,
                    onClick: () => setExpanded(true),
                  },
                  ...sharedActions,
                ]}
              />
            </div>
            <div
              {...inline.viewportProps}
              data-bmd-mermaid-viewport="true"
              data-bmd-mermaid-updating={isUpdatingPreview ? 'true' : undefined}
              style={{
                margin: compact ? '4px' : '6px',
                maxHeight: inline.layout.maxHeight,
                minHeight: compact ? '48px' : '64px',
                opacity: isUpdatingPreview ? 0.78 : 1,
              }}
            >
              <div ref={inline.host} />
            </div>
          </>
        ) : null}
      </BlockShell>

      {activeSvgElement ? (
        <ExpandDialog
          open={expanded}
          title={t('diagram')}
          theme={theme}
          onClose={() => setExpanded(false)}
          toolbarAriaLabel={t('expandedDiagram')}
          statusAnnouncement={exportNotice && display(t, exportNotice)}
          headerExtra={
            <span
              data-bmd-mermaid-zoom="true"
              style={{
                fontSize: '12px',
                color: theme.textSecondary,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {Math.round(dialog.layout.scale * 100)}%
            </span>
          }
          toolbarItems={[...dialog.actions, ...sharedActions]}
        >
          <div {...dialog.viewportProps} data-bmd-mermaid-expand-canvas="true">
            <div ref={dialog.host} />
          </div>
          {showSource ? (
            <pre
              data-bmd-expand-source="true"
              className="bmd-scroll-pane"
              style={{
                margin: 0,
                padding: '10px 14px',
                borderTop: `1px solid ${theme.border}`,
                backgroundColor: theme.bgSurface,
                fontFamily: theme.fontMono,
                fontSize: '12px',
                lineHeight: 1.5,
                maxHeight: '30vh',
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: theme.textPrimary,
                flexShrink: 0,
              }}
            >
              <code>{code}</code>
            </pre>
          ) : null}
        </ExpandDialog>
      ) : null}
    </>
  )
}

export function MermaidBlock(props: MermaidBlockProps): ReactNode {
  const theme = useDshTheme(props.themeOverride)
  return (
    <LocalBlockErrorBoundary
      lang="mermaid"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <MermaidBlockInner key={props.sessionId ?? 'local'} {...props} themeOverride={theme} />
    </LocalBlockErrorBoundary>
  )
}
