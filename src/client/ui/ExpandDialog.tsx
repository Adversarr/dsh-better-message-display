import { useTranslation } from '../messages.ts'
import { useEffect, useId, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from './ActionToolbar.tsx'
import type { ActionToolbarItem } from './ActionToolbar.tsx'
import { CloseIcon } from './Icons.tsx'

export interface ExpandDialogProps {
  readonly open: boolean
  readonly title: string
  readonly theme: DshTheme
  readonly onClose: () => void
  readonly toolbarItems?: readonly ActionToolbarItem[]
  readonly toolbarAriaLabel?: string
  readonly statusAnnouncement?: string | null
  readonly headerExtra?: ReactNode
  readonly children: ReactNode
}

function supportsClosedBy(): boolean {
  return typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype
}

export function ExpandDialog({
  open,
  title,
  theme,
  onClose,
  toolbarItems = [],
  toolbarAriaLabel,
  statusAnnouncement,
  headerExtra,
  children,
}: ExpandDialogProps): ReactNode {
  const t = useTranslation()

  const headingId = useId()
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const prevFocusedRef = useRef<HTMLElement | null>(null)

  // Open/close native <dialog> via showModal() / close() without mutating document.body.style.overflow.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        prevFocusedRef.current = document.activeElement
      }
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          try {
            dialog.showModal()
          } catch {
            dialog.setAttribute('open', '')
          }
        } else {
          // jsdom fallback where showModal is absent
          dialog.setAttribute('open', '')
        }
      }
      closeBtnRef.current?.focus()
    } else if (dialog.open || dialog.hasAttribute('open')) {
      if (typeof dialog.close === 'function') {
        try {
          dialog.close()
        } catch {
          dialog.removeAttribute('open')
        }
      } else {
        dialog.removeAttribute('open')
      }
    }
  }, [open])

  // Listen for native close (Esc, closedby="any", dialog.close()) & reset returnValue cleanly.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleClose = () => {
      try {
        dialog.returnValue = ''
      } catch {
        // ignore read-only in mocked envs
      }
      onCloseRef.current()
      if (prevFocusedRef.current && prevFocusedRef.current.isConnected) {
        // Native showModal() restores focus automatically in modern browsers; restore in fallback envs too.
        if (typeof dialog.showModal !== 'function') {
          prevFocusedRef.current.focus()
        }
      }
    }

    // Fallback Escape listener only when native showModal is absent (e.g. jsdom)
    const handleFallbackKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open && typeof dialog.showModal !== 'function') {
        event.preventDefault()
        onCloseRef.current()
      }
    }

    dialog.addEventListener('close', handleClose)
    if (typeof window !== 'undefined' && typeof dialog.showModal !== 'function') {
      window.addEventListener('keydown', handleFallbackKeyDown)
    }
    return () => {
      dialog.removeEventListener('close', handleClose)
      if (typeof window !== 'undefined' && typeof dialog.showModal !== 'function') {
        window.removeEventListener('keydown', handleFallbackKeyDown)
      }
    }
  }, [open])

  // Pointer-coordinate backdrop light-dismiss fallback when <dialog closedby="any"> is unsupported (e.g. Safari).
  useEffect(() => {
    if (!open || supportsClosedBy()) return
    const dialog = dialogRef.current
    if (!dialog) return

    const isOutside = (event: PointerEvent): boolean => {
      const rect = dialog.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return false
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
    }

    let pressedOutside = false
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event)
    }
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        pressedOutside = false
        if (typeof dialog.close === 'function') {
          try {
            dialog.close()
            return
          } catch {
            // fall through
          }
        }
        onCloseRef.current()
      } else {
        pressedOutside = false
      }
    }

    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown)
      dialog.removeEventListener('pointerup', onPointerUp)
    }
  }, [open])

  if (!open) return null

  const allItems: ActionToolbarItem[] = [
    ...toolbarItems,
    {
      id: 'collapse',
      icon: <CloseIcon />,
      tooltip: t('close'),
      ariaLabel: t('closeExpanded'),
      buttonRef: closeBtnRef,
      onClick: () => {
        const dialog = dialogRef.current
        if (dialog && typeof dialog.close === 'function' && dialog.open) {
          try {
            dialog.close()
            return
          } catch {
            // fall through
          }
        }
        onClose()
      },
    },
  ]

  const dialogVars = {
    '--bmd-dlg-bg': theme.bgBase,
    '--bmd-dlg-fg': theme.textPrimary,
    '--bmd-dlg-border': theme.borderStrong,
    fontFamily: theme.fontSans,
  } as CSSProperties

  const closedByAttr = { closedby: 'any' } as Record<string, unknown>

  return (
    <dialog
      ref={dialogRef}
      className="bmd-expand-dialog"
      data-bmd-expand-dialog="true"
      aria-labelledby={headingId}
      style={dialogVars}
      {...closedByAttr}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '10px 14px',
          borderBottom: `1px solid ${theme.border}`,
          backgroundColor: theme.bgSurface,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 auto' }}>
          <h1
            id={headingId}
            style={{
              margin: 0,
              fontSize: '14px',
              fontWeight: 600,
              color: theme.textPrimary,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </h1>
          {headerExtra}
        </div>
        <ActionToolbar
          ariaLabel={toolbarAriaLabel ?? t('expandedControls')}
          items={allItems}
          theme={theme}
          variant="inline"
          autoHide={false}
          pinned={true}
          statusAnnouncement={statusAnnouncement}
        />
      </header>
      <div
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          backgroundColor: theme.bgBase,
        }}
      >
        {children}
      </div>
    </dialog>
  )
}
