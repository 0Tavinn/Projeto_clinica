import { useLayoutEffect, useRef } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { applyPhoneInput, deleteDigitBackward, deleteDigitForward } from '../utils/phone'
import type { PhoneEdit } from '../utils/phone'

type PhoneInputProps = {
  value: string
  onChange: (value: string) => void
  invalid?: boolean
  disabled?: boolean
  id?: string
  name?: string
}

// Campo Telefone com máscara progressiva: digitar, colar, apagar e editar no meio mantêm o cursor
// numa posição utilizável. Não limita o tamanho para não cortar silenciosamente um valor colado.
export function PhoneInput({ value, onChange, invalid = false, disabled, id, name }: PhoneInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCaret = useRef<number | null>(null)

  useLayoutEffect(() => {
    const input = inputRef.current
    const caret = pendingCaret.current
    pendingCaret.current = null
    if (!input || caret === null || document.activeElement !== input) return
    input.setSelectionRange(caret, caret)
  }, [value])

  function commit(input: HTMLInputElement, edit: PhoneEdit) {
    if (edit.value === value) {
      // Sem mudança de estado o React não renderiza de novo; ajusta o DOM aqui para não perder o cursor.
      input.value = edit.value
      input.setSelectionRange(edit.caret, edit.caret)
      return
    }
    pendingCaret.current = edit.caret
    onChange(edit.value)
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    commit(input, applyPhoneInput(input.value, input.selectionStart ?? input.value.length))
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Backspace' && event.key !== 'Delete') return
    const input = event.currentTarget
    const { selectionStart, selectionEnd } = input
    if (selectionStart === null || selectionStart !== selectionEnd) return

    const edit = event.key === 'Backspace'
      ? deleteDigitBackward(input.value, selectionStart)
      : deleteDigitForward(input.value, selectionStart)
    if (!edit) return
    event.preventDefault()
    commit(input, edit)
  }

  return (
    <input
      ref={inputRef}
      id={id}
      name={name}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="(00) 00000-0000"
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      aria-invalid={invalid || undefined}
    />
  )
}
