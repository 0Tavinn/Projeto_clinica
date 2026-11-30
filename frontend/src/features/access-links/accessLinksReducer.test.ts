import { describe, expect, it } from 'vitest'
import { AccessLinkError } from './adapter'
import { accessLinksReducer, initialAccessLinksState, needsRefresh } from './accessLinksReducer'
import type { AccessLinksAction, AccessLinksState } from './accessLinksReducer'
import type { DentistSummary, LinkedPatient, PatientOption } from './types'
import { describeOperationError } from './useAccessLinks'

const HELENA: DentistSummary = {
  id: 101, userId: 9001, fullName: 'Helena Duarte', croNumber: '12345', croState: 'PE',
  isActive: true, canReceiveLinks: true, activeLinkCount: 2,
}
const MARCOS: DentistSummary = { ...HELENA, id: 104, userId: 9004, fullName: 'Marcos Alves', isActive: false, canReceiveLinks: false, activeLinkCount: 1 }
const ANA: LinkedPatient = { linkId: 301, patientId: 201, fullName: 'Ana Costa', medicalRecordNumber: 'PRT-001', patientActive: true }
const BRUNO: LinkedPatient = { linkId: 302, patientId: 202, fullName: 'Bruno Ninho', medicalRecordNumber: 'PRT-002', patientActive: false }
const CAMILA: PatientOption = { patientId: 203, fullName: 'Camila Rocha', medicalRecordNumber: 'PRT-003', patientActive: true, eligibility: 'reactivatable' }
const DIEGO: PatientOption = { patientId: 204, fullName: 'Diego Martins', medicalRecordNumber: 'PRT-004', patientActive: true, eligibility: 'eligible' }

function run(state: AccessLinksState, ...actions: AccessLinksAction[]): AccessLinksState {
  return actions.reduce(accessLinksReducer, state)
}

// Painel na lista de pacientes de Helena, com os dois vínculos carregados.
function helenaLoaded(search = ''): AccessLinksState {
  return run(
    initialAccessLinksState,
    { type: 'dentistsRequested', requestId: 1 },
    { type: 'dentistsLoaded', requestId: 1, dentists: [HELENA, MARCOS] },
    { type: 'dentistSelected', dentist: HELENA },
    { type: 'patientSearchChanged', search },
    { type: 'linksRequested', requestId: 2 },
    { type: 'linksLoaded', requestId: 2, page: { items: search ? [] : [ANA, BRUNO], totalActive: 2 } },
  )
}

describe('carregamentos', () => {
  it('descarta resposta atrasada de outra consulta', () => {
    const state = run(
      helenaLoaded(),
      { type: 'linksRequested', requestId: 3 },
      { type: 'linksRequested', requestId: 4 },
      { type: 'linksLoaded', requestId: 3, page: { items: [], totalActive: 0 } },
    )
    expect(state.links.status).toBe('loading')
    expect(state.links.data?.items).toEqual([ANA, BRUNO])
  })

  it('mantém o total ativo separado das linhas e sincroniza a contagem do dentista', () => {
    const state = run(
      helenaLoaded(),
      { type: 'linksRequested', requestId: 3 },
      { type: 'linksLoaded', requestId: 3, page: { items: [ANA], totalActive: 5 } },
    )
    expect(state.links.data).toEqual({ items: [ANA], totalActive: 5 })
    expect(state.selectedDentist?.activeLinkCount).toBe(5)
    expect(state.dentists.data?.find((dentist) => dentist.id === HELENA.id)?.activeLinkCount).toBe(5)
  })

  it('erro de carregamento guarda só a mensagem', () => {
    const state = run(helenaLoaded(), { type: 'linksRequested', requestId: 3 }, { type: 'linksFailed', requestId: 3, message: 'falhou' })
    expect(state.links).toMatchObject({ status: 'error', data: null, error: { message: 'falhou' } })
  })
})

describe('desvincular', () => {
  it('após sucesso confirmado retira a linha, ajusta a contagem e avisa', () => {
    const state = run(
      helenaLoaded(),
      { type: 'revokeOpened', link: ANA },
      { type: 'operationStarted' },
      { type: 'revokeSucceeded', result: { linkId: ANA.linkId } },
    )
    expect(state.dialog).toBeNull()
    expect(state.links.data).toEqual({ items: [BRUNO], totalActive: 1 })
    expect(state.selectedDentist?.activeLinkCount).toBe(1)
    expect(state.dentists.data?.find((dentist) => dentist.id === HELENA.id)?.activeLinkCount).toBe(1)
    expect(state.notice).toMatchObject({ tone: 'success', message: expect.stringContaining('Ana Costa') })
  })

  it('com pesquisa sem resultados, a lista continua vazia e o aviso aparece', () => {
    const state = run(
      helenaLoaded('XYZ'),
      { type: 'revokeOpened', link: ANA },
      { type: 'operationStarted' },
      { type: 'revokeSucceeded', result: { linkId: ANA.linkId } },
    )
    expect(state.links.data).toEqual({ items: [], totalActive: 1 })
    expect(state.notice?.tone).toBe('success')
    expect(state.patientSearch).toBe('XYZ')
  })

  it('durante o processamento nada muda e não se troca de dentista nem se cancela', () => {
    const processing = run(helenaLoaded(), { type: 'revokeOpened', link: ANA }, { type: 'operationStarted' })
    const after = run(processing, { type: 'dentistSelected', dentist: MARCOS }, { type: 'dialogCancelled' }, { type: 'backToDentists' })
    expect(after.selectedDentist?.id).toBe(HELENA.id)
    expect(after.dialog?.phase).toBe('processing')
    expect(after.links.data?.items).toEqual([ANA, BRUNO])
  })

  it('ignora sucesso de outro vínculo', () => {
    const processing = run(helenaLoaded(), { type: 'revokeOpened', link: ANA }, { type: 'operationStarted' })
    expect(run(processing, { type: 'revokeSucceeded', result: { linkId: 999 } })).toBe(processing)
  })
})

describe('vincular', () => {
  function grantProcessing(option: PatientOption) {
    return run(
      helenaLoaded(),
      { type: 'grantOpened' },
      { type: 'grantOptionsRequested', requestId: 5 },
      { type: 'grantOptionsLoaded', requestId: 5, options: [CAMILA, DIEGO] },
      { type: 'grantOptionSelected', option },
      { type: 'operationStarted' },
    )
  }

  it('reativação e concessão nova usam os nomes do diálogo e somam um à contagem', () => {
    const reactivated = run(grantProcessing(CAMILA), { type: 'grantSucceeded', result: { outcome: 'reactivated' } })
    expect(reactivated.notice?.message).toBe('Vínculo reativado: Helena Duarte voltou a acessar o prontuário de Camila Rocha.')
    expect(reactivated.links.data?.totalActive).toBe(3)
    expect(reactivated.selectedDentist?.activeLinkCount).toBe(3)

    const granted = run(grantProcessing(DIEGO), { type: 'grantSucceeded', result: { outcome: 'granted' } })
    expect(granted.notice?.message).toBe('Vínculo concedido: Helena Duarte agora acessa o prontuário de Diego Martins.')
  })

  it('não abre concessão para dentista inativo', () => {
    const state = run(
      initialAccessLinksState,
      { type: 'dentistSelected', dentist: MARCOS },
      { type: 'grantOpened' },
    )
    expect(state.dialog).toBeNull()
  })
})

describe('falhas de operação', () => {
  function revokeProcessing() {
    return run(helenaLoaded(), { type: 'revokeOpened', link: ANA }, { type: 'operationStarted' })
  }

  it('falha confirmada permite nova tentativa', () => {
    const failed = run(revokeProcessing(), { type: 'operationFailed', outcome: 'failed', message: 'tente de novo' })
    expect(failed.dialog).toMatchObject({ phase: 'failed', error: 'tente de novo' })
    expect(failed.links.data?.totalActive).toBe(2)
    expect(run(failed, { type: 'operationStarted' }).dialog?.phase).toBe('processing')
  })

  it('conflito bloqueia nova tentativa e só fecha atualizando a lista', () => {
    const conflict = run(revokeProcessing(), { type: 'operationFailed', outcome: 'conflict', message: 'mudou' })
    expect(conflict.dialog?.phase).toBe('conflict')
    expect(needsRefresh('conflict')).toBe(true)
    expect(run(conflict, { type: 'operationStarted' })).toBe(conflict)
    expect(conflict.links.data?.items).toEqual([ANA, BRUNO])

    const refreshed = run(conflict, { type: 'refreshAcknowledged' })
    expect(refreshed.dialog).toBeNull()
    expect(refreshed.notice).toMatchObject({ tone: 'warning', message: expect.stringContaining('nada foi alterado') })
  })

  it('resultado desconhecido também exige atualizar a lista antes de decidir', () => {
    const unknown = run(revokeProcessing(), { type: 'operationFailed', outcome: 'unknown', message: 'sem confirmação' })
    expect(needsRefresh(unknown.dialog!.phase)).toBe(true)
    expect(run(unknown, { type: 'operationStarted' })).toBe(unknown)
    expect(run(unknown, { type: 'refreshAcknowledged' }).notice?.message).toContain('não foi confirmado')
  })

  it('aviso some ao pesquisar', () => {
    const conflict = run(revokeProcessing(), { type: 'operationFailed', outcome: 'conflict', message: 'mudou' }, { type: 'refreshAcknowledged' })
    expect(run(conflict, { type: 'patientSearchChanged', search: 'a' }).notice).toBeNull()
  })

  it('mapeia o tipo de erro do adaptador para a fase do diálogo', () => {
    expect(describeOperationError(new AccessLinkError('confirmed_failure', 'x')).outcome).toBe('failed')
    expect(describeOperationError(new AccessLinkError('conflict', 'x')).outcome).toBe('conflict')
    expect(describeOperationError(new AccessLinkError('unknown_outcome', 'x')).outcome).toBe('unknown')
    expect(describeOperationError(new Error('inesperado')).outcome).toBe('unknown')
  })
})
