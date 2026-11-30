import { describe, expect, it } from 'vitest'
import {
  PHONE_INVALID_MESSAGE,
  applyPhoneInput,
  caretAfterFormat,
  deleteDigitBackward,
  deleteDigitForward,
  formatPhoneForDisplay,
  formatPhoneInput,
  toPhonePayload,
  validatePhone,
} from './phone'

describe('formatPhoneInput', () => {
  it('formata fixo com 10 dígitos sem inserir nono dígito', () => {
    expect(formatPhoneInput('1130000000')).toBe('(11) 3000-0000')
    expect(toPhonePayload('(11) 3000-0000')).toBe('1130000000')
  })

  it('formata celular com 11 dígitos preservando os dígitos informados', () => {
    expect(formatPhoneInput('11900000002')).toBe('(11) 90000-0002')
  })

  it('formata progressivamente sem inserir separador sem dígito depois', () => {
    expect(formatPhoneInput('')).toBe('')
    expect(formatPhoneInput('1')).toBe('(1')
    expect(formatPhoneInput('11')).toBe('(11')
    expect(formatPhoneInput('113')).toBe('(11) 3')
    expect(formatPhoneInput('113000')).toBe('(11) 3000')
    expect(formatPhoneInput('1130000')).toBe('(11) 3000-0')
    expect(formatPhoneInput('119000000')).toBe('(11) 9000-000')
    expect(formatPhoneInput('1190000000')).toBe('(11) 9000-0000')
    expect(formatPhoneInput('11900000000')).toBe('(11) 90000-0000')
  })

  it('trata colar com ou sem pontuação como o mesmo número', () => {
    const pasted = ['11900000002', '(11) 90000-0002', '11 90000-0002', '(11)90000 0002']
    pasted.forEach((value) => {
      expect(formatPhoneInput(value)).toBe('(11) 90000-0002')
      expect(toPhonePayload(value)).toBe('11900000002')
    })
  })

  it('não trunca excesso de dígitos para outro número', () => {
    expect(formatPhoneInput('+55 11 90000-0002')).toBe('5511900000002')
    expect(validatePhone('5511900000002')).toBe(PHONE_INVALID_MESSAGE)
    expect(toPhonePayload('5511900000002')).toBe('5511900000002')
  })

  it('ignora caracteres não numéricos sem alterar os dígitos', () => {
    expect(formatPhoneInput('11a9b0000-0002')).toBe('(11) 90000-0002')
  })
})

describe('validatePhone', () => {
  it('mantém o campo opcional', () => {
    expect(validatePhone('')).toBeNull()
    expect(validatePhone('   ')).toBeNull()
    expect(toPhonePayload('')).toBeNull()
  })

  it('recusa valor preenchido porém incompleto', () => {
    expect(validatePhone('(11')).toBe(PHONE_INVALID_MESSAGE)
    expect(validatePhone('(11) 9000-000')).toBe(PHONE_INVALID_MESSAGE)
  })

  it('aceita 10 ou 11 dígitos', () => {
    expect(validatePhone('(11) 3000-0000')).toBeNull()
    expect(validatePhone('(11) 90000-0002')).toBeNull()
  })
})

describe('formatPhoneForDisplay', () => {
  it('formata valores completos salvos só com dígitos', () => {
    expect(formatPhoneForDisplay('1130000000')).toBe('(11) 3000-0000')
    expect(formatPhoneForDisplay('11900000002')).toBe('(11) 90000-0002')
  })

  it('não duplica parênteses de valor já formatado', () => {
    expect(formatPhoneForDisplay('(11) 90000-0002')).toBe('(11) 90000-0002')
  })

  it('exibe valores fora do padrão como foram salvos', () => {
    expect(formatPhoneForDisplay('+55 11 3000-0000')).toBe('+55 11 3000-0000')
    expect(formatPhoneForDisplay('3000-0000')).toBe('3000-0000')
    expect(formatPhoneForDisplay(null)).toBe('')
    expect(formatPhoneForDisplay(undefined)).toBe('')
  })
})

describe('cursor', () => {
  it('posiciona o cursor depois do mesmo número de dígitos', () => {
    expect(caretAfterFormat('(11) 3000-0000', 0)).toBe(1)
    expect(caretAfterFormat('(11) 3000-0000', 2)).toBe(3)
    expect(caretAfterFormat('(11) 3000-0000', 3)).toBe(6)
    expect(caretAfterFormat('(11) 3000-0000', 10)).toBe(14)
    expect(caretAfterFormat('', 0)).toBe(0)
  })

  it('edita no meio sem saltar o cursor para o fim', () => {
    // Usuário digita "5" logo após o "3" de "(11) 3000-0000": vira celular e o cursor fica após o 5.
    const edit = applyPhoneInput('(11) 35000-0000', 7)
    expect(edit).toEqual({ value: '(11) 35000-0000', caret: 7 })
  })

  it('troca o DDD mantendo o restante do número', () => {
    // Seleciona o primeiro "1" do DDD e digita "2": a entrada crua fica "(21) 3000-0000" com cursor após o 2.
    expect(applyPhoneInput('(21) 3000-0000', 2)).toEqual({ value: '(21) 3000-0000', caret: 2 })
  })

  it('limpa o campo sem repor dígitos', () => {
    expect(applyPhoneInput('', 0)).toEqual({ value: '', caret: 0 })
  })
})

describe('apagar sobre separadores', () => {
  it('backspace após o hífen apaga o dígito anterior', () => {
    expect(deleteDigitBackward('(11) 3000-0000', 10)).toEqual({ value: '(11) 3000-000', caret: 8 })
  })

  it('backspace após ") " apaga o último dígito do DDD', () => {
    expect(deleteDigitBackward('(11) 3000-0000', 5)).toEqual({ value: '(13) 0000-000', caret: 2 })
  })

  it('deixa o navegador apagar quando há dígito antes do cursor', () => {
    expect(deleteDigitBackward('(11) 3000-0000', 6)).toBeNull()
    expect(deleteDigitBackward('(11) 3000-0000', 0)).toBeNull()
  })

  it('não faz nada com o cursor logo após o parêntese inicial', () => {
    expect(deleteDigitBackward('(11) 3000-0000', 1)).toEqual({ value: '(11) 3000-0000', caret: 1 })
  })

  it('delete antes do hífen apaga o próximo dígito sem mover o cursor', () => {
    expect(deleteDigitForward('(11) 3000-0000', 9)).toEqual({ value: '(11) 3000-000', caret: 9 })
  })

  it('deixa o navegador apagar quando há dígito depois do cursor', () => {
    expect(deleteDigitForward('(11) 3000-0000', 5)).toBeNull()
    expect(deleteDigitForward('(11) 3000-0000', 14)).toBeNull()
  })
})
