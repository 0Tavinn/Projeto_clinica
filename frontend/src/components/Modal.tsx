import { useEffect, useId, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './modal.css'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

type ModalProps = {
  title: string
  description?: ReactNode
  children?: ReactNode
  actions: ReactNode
  // Em processamento: Esc não cancela e o foco volta ao título, pois os botões ficam desabilitados.
  busy?: boolean
  onCancel: () => void
  // Atalho Enter: só dispara quando a ação principal está habilitada e o foco não está num campo/botão.
  onConfirm?: () => void
  confirmEnabled?: boolean
  hint?: string
  initialFocus?: () => HTMLElement | null
  // Destino do foco ao fechar quando o controle que abriu o diálogo deixou de existir (ex.: linha removida).
  fallbackFocus?: () => HTMLElement | null
}

// Diálogo modal acessível: foco contido, fundo inerte (sem troca de contexto ao fundo) e retorno de foco.
export function Modal({
  title,
  description,
  children,
  actions,
  busy = false,
  onCancel,
  onConfirm,
  confirmEnabled = false,
  hint,
  initialFocus,
  fallbackFocus,
}: ModalProps) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  // Mantém as funções mais recentes sem reexecutar o efeito de montagem.
  const focusRefs = useRef({ initialFocus, fallbackFocus })
  focusRefs.current = { initialFocus, fallbackFocus }

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const appRoot = document.getElementById('root')
    appRoot?.setAttribute('inert', '')
    const target = focusRefs.current.initialFocus?.() ?? titleRef.current
    target?.focus()

    return () => {
      appRoot?.removeAttribute('inert')
      if (opener && opener.isConnected && !opener.hasAttribute('disabled')) {
        opener.focus()
      } else {
        focusRefs.current.fallbackFocus?.()?.focus()
      }
    }
  }, [])

  useEffect(() => {
    if (busy) titleRef.current?.focus()
  }, [busy])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!busy) onCancel()
      return
    }

    if (event.key === 'Enter') {
      const target = event.target as HTMLElement
      // Enter dentro de um campo nunca envia por acidente; em botões vale o comportamento nativo.
      if (target.matches('input, textarea, select')) {
        event.preventDefault()
        return
      }
      if (target.matches('button, a[href]')) return
      event.preventDefault()
      if (!busy && confirmEnabled) onConfirm?.()
      return
    }

    if (event.key === 'Tab' && dialogRef.current) {
      const focusables = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusables.length === 0) {
        event.preventDefault()
        titleRef.current?.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement as HTMLElement | null
      const insideList = active ? focusables.includes(active) : false
      if (event.shiftKey && (active === first || !insideList)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !insideList)) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  return createPortal(
    <div className="modal-backdrop">
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={busy || undefined}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="modal-title">{title}</h2>
        {description && <div id={descriptionId} className="modal-description">{description}</div>}
        {children}
        <div className="modal-actions">{actions}</div>
        {hint && !busy && <p className="modal-hint">{hint}</p>}
      </div>
    </div>,
    document.body,
  )
}
