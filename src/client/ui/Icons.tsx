import type { ReactNode } from 'react'

export interface IconProps {
  readonly size?: number
}

function SvgIcon({ size = 15, children }: { readonly size?: number; readonly children: ReactNode }): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', flexShrink: 0 }}
    >
      {children}
    </svg>
  )
}

export function CodeIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </SvgIcon>
  )
}

export function ExpandIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </SvgIcon>
  )
}

export function CloseIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </SvgIcon>
  )
}

export function DownloadIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </SvgIcon>
  )
}

export function VectorSvgIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M4 20 10.5 13.5" />
      <path d="M13.5 10.5 20 4" />
      <circle cx="12" cy="12" r="2.2" />
      <rect x="2.5" y="17.5" width="4" height="4" rx="0.8" />
      <rect x="17.5" y="2.5" width="4" height="4" rx="0.8" />
    </SvgIcon>
  )
}

export function ImagePngIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 16-5-5-6 6-2-2-5 5" />
    </SvgIcon>
  )
}

export function ResetIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </SvgIcon>
  )
}

export function PlayIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}

export function SidebarIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="15" y1="4" x2="15" y2="20" />
    </SvgIcon>
  )
}

export function ReturnInlineIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <polyline points="12 9 8 12 12 15" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </SvgIcon>
  )
}

export function ReloadIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </SvgIcon>
  )
}

export function ZoomInIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="11" y1="8" x2="11" y2="14" />
      <line x1="8" y1="11" x2="14" y2="11" />
    </SvgIcon>
  )
}

export function ZoomOutIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
      <line x1="8" y1="11" x2="14" y2="11" />
    </SvgIcon>
  )
}

export function FitIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M4 9V4h5" />
      <path d="M20 9V4h-5" />
      <path d="M4 15v5h5" />
      <path d="M20 15v5h-5" />
    </SvgIcon>
  )
}

export function WrapIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M3 12h15a3 3 0 1 1 0 6h-4" />
      <polyline points="16 15 13 18 16 21" />
      <line x1="3" y1="18" x2="9" y2="18" />
    </SvgIcon>
  )
}

export function CopyIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </SvgIcon>
  )
}

export function CheckIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <polyline points="20 6 9 17 4 12" />
    </SvgIcon>
  )
}

export function ChevronRightIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <polyline points="9 18 15 12 9 6" />
    </SvgIcon>
  )
}

export function FullscreenIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
      <path d="M3 16v3a2 2 0 0 0 2 2h3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </SvgIcon>
  )
}

export function ExitFullscreenIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M8 3v3a2 2 0 0 1-2 2H3" />
      <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
      <path d="M3 16h3a2 2 0 0 1 2 2v3" />
      <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
    </SvgIcon>
  )
}

export function FocusWindowIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </SvgIcon>
  )
}

export function ShieldIcon({ size }: IconProps): ReactNode {
  return (
    <SvgIcon size={size}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </SvgIcon>
  )
}
