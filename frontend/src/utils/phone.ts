// Campo Telefone único: aceita fixo (10 dígitos) ou celular (11 dígitos), sempre com DDD.
// A apresentação é formatada; o valor enviado à API continua sendo somente dígitos.

export const PHONE_MIN_DIGITS = 10
export const PHONE_MAX_DIGITS = 11
export const PHONE_INVALID_MESSAGE = 'Informe o telefone com DDD (10 ou 11 dígitos).'

export type PhoneEdit = { value: string; caret: number }

const DIGIT = /\d/

export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '')
}

// Máscara progressiva. O separador só aparece quando há dígito depois dele, para o backspace não travar.
// Com mais de 11 dígitos a máscara não trunca: devolve os dígitos crus para a validação acusar o excesso,
// em vez de transformar a entrada silenciosamente em outro número.
export function formatPhoneInput(value: string): string {
  const digits = phoneDigits(value)
  if (!digits) return ''
  if (digits.length > PHONE_MAX_DIGITS) return digits
  if (digits.length <= 2) return `(${digits}`

  const ddd = digits.slice(0, 2)
  const local = digits.slice(2)
  const prefixLength = digits.length === PHONE_MAX_DIGITS ? 5 : 4
  if (local.length <= prefixLength) return `(${ddd}) ${local}`
  return `(${ddd}) ${local.slice(0, prefixLength)}-${local.slice(prefixLength)}`
}

// Para listas e para carregar um cadastro existente: só formata valores completos (10 ou 11 dígitos).
// Valores fora do padrão (legado, com +55, ramal) são exibidos como foram salvos, sem dupla formatação.
export function formatPhoneForDisplay(value: string | null | undefined): string {
  if (!value) return ''
  const digits = phoneDigits(value)
  if (digits.length === PHONE_MIN_DIGITS || digits.length === PHONE_MAX_DIGITS) {
    return formatPhoneInput(digits)
  }
  return value.trim()
}

// Vazio continua permitido (o campo é opcional); preenchido precisa ter DDD + número completo.
export function validatePhone(value: string): string | null {
  if (!value.trim()) return null
  const digits = phoneDigits(value)
  if (digits.length < PHONE_MIN_DIGITS || digits.length > PHONE_MAX_DIGITS) return PHONE_INVALID_MESSAGE
  return null
}

export function toPhonePayload(value: string): string | null {
  return phoneDigits(value) || null
}

export function countDigitsBefore(value: string, position: number): number {
  return phoneDigits(value.slice(0, Math.max(0, position))).length
}

// Posiciona o cursor logo após o mesmo número de dígitos que havia antes dele na entrada crua.
export function caretAfterFormat(formatted: string, digitsBeforeCaret: number): number {
  if (digitsBeforeCaret <= 0) {
    const firstDigit = formatted.search(DIGIT)
    return firstDigit === -1 ? formatted.length : firstDigit
  }
  let seen = 0
  for (let index = 0; index < formatted.length; index += 1) {
    if (DIGIT.test(formatted[index])) {
      seen += 1
      if (seen === digitsBeforeCaret) return index + 1
    }
  }
  return formatted.length
}

// Aplica a máscara a um valor digitado/colado preservando uma posição de cursor utilizável.
export function applyPhoneInput(rawValue: string, rawCaret: number): PhoneEdit {
  const value = formatPhoneInput(rawValue)
  return { value, caret: caretAfterFormat(value, countDigitsBefore(rawValue, rawCaret)) }
}

function removeCharAt(value: string, index: number): PhoneEdit {
  const next = formatPhoneInput(value.slice(0, index) + value.slice(index + 1))
  return { value: next, caret: caretAfterFormat(next, countDigitsBefore(value, index)) }
}

// Backspace logo após um separador "(", ")", " " ou "-" apaga o dígito anterior ao separador.
// Retorna null quando o comportamento padrão do navegador já resolve (há um dígito antes do cursor).
export function deleteDigitBackward(value: string, caret: number): PhoneEdit | null {
  if (caret <= 0 || DIGIT.test(value[caret - 1] ?? '')) return null
  let index = caret - 1
  while (index >= 0 && !DIGIT.test(value[index])) index -= 1
  if (index < 0) return { value, caret }
  return removeCharAt(value, index)
}

// Delete logo antes de um separador apaga o próximo dígito, mantendo o cursor no lugar.
export function deleteDigitForward(value: string, caret: number): PhoneEdit | null {
  if (caret >= value.length || DIGIT.test(value[caret] ?? '')) return null
  let index = caret
  while (index < value.length && !DIGIT.test(value[index])) index += 1
  if (index >= value.length) return { value, caret }
  return removeCharAt(value, index)
}
