import { describe, expect, it } from 'vitest'
import { AccessLinkError, resolveAccessLinksMode } from './adapter'
import { createMockAccessLinksAdapter } from './mockAdapter'

const HELENA = 101
const RAFAEL = 102
const BEATRIZ = 103
const MARCOS = 104
const ANA = 201
const BRUNO = 202
const CAMILA = 203
const DIEGO = 204

function createAdapter() {
  return createMockAccessLinksAdapter({ latencyMs: 0 })
}

async function revokeTarget(adapter: ReturnType<typeof createAdapter>, dentistId: number, patientId: number) {
  const page = await adapter.listActiveLinks(dentistId, { search: '' })
  const link = page.items.find((item) => item.patientId === patientId)
  if (!link) throw new Error('vínculo não encontrado')
  return { dentistId, patientId, linkId: link.linkId }
}

async function activeCount(adapter: ReturnType<typeof createAdapter>, dentistId: number) {
  return (await adapter.listActiveLinks(dentistId, { search: '' })).totalActive
}

describe('modo do painel', () => {
  it('usa mock em desenvolvimento e api em produção quando não configurado', () => {
    expect(resolveAccessLinksMode(undefined, true)).toBe('mock')
    expect(resolveAccessLinksMode(undefined, false)).toBe('api')
    expect(resolveAccessLinksMode('api', true)).toBe('api')
    expect(resolveAccessLinksMode('mock', false)).toBe('mock')
  })
})

describe('mock de vínculos', () => {
  it('lista dentistas com contagem ativa e ID profissional distinto do user_id', async () => {
    const dentists = await createAdapter().listDentists({ search: '' })
    const counts = Object.fromEntries(dentists.map((dentist) => [dentist.fullName, dentist.activeLinkCount]))
    expect(counts).toEqual({ 'Beatriz Lopes': 0, 'Helena Duarte': 2, 'Marcos Alves': 1, 'Rafael Nunes': 1 })
    dentists.forEach((dentist) => expect(dentist.id).not.toBe(dentist.userId))
    expect(dentists.find((dentist) => dentist.id === MARCOS)).toMatchObject({ isActive: false, canReceiveLinks: false })
  })

  it('pesquisa dentistas por nome sem acento ou CRO', async () => {
    const adapter = createAdapter()
    expect((await adapter.listDentists({ search: 'helena' })).map((d) => d.id)).toEqual([HELENA])
    expect((await adapter.listDentists({ search: '54321' })).map((d) => d.id)).toEqual([RAFAEL])
    expect(await adapter.listDentists({ search: 'XYZ' })).toEqual([])
  })

  it('separa a contagem total ativa das linhas filtradas', async () => {
    const adapter = createAdapter()
    const ana = await adapter.listActiveLinks(HELENA, { search: 'Ana' })
    expect(ana.items.map((item) => item.fullName)).toEqual(['Ana Costa'])
    expect(ana.totalActive).toBe(2)
    const xyz = await adapter.listActiveLinks(HELENA, { search: 'XYZ' })
    expect(xyz).toEqual({ items: [], totalActive: 2 })
  })

  it('remover Ana de Helena preserva Ana em Rafael', async () => {
    const adapter = createAdapter()
    const target = await revokeTarget(adapter, HELENA, ANA)
    expect(await adapter.revokeLink(target)).toEqual({ linkId: target.linkId })
    const helena = await adapter.listActiveLinks(HELENA, { search: '' })
    expect(helena.items.map((item) => item.patientId)).toEqual([BRUNO])
    const rafael = await adapter.listActiveLinks(RAFAEL, { search: '' })
    expect(rafael.items.map((item) => item.patientId)).toEqual([ANA])
  })

  it('permite revogar vínculo de dentista e paciente inativos sem habilitar concessão', async () => {
    const adapter = createAdapter()
    const options = await adapter.searchPatientOptions(BEATRIZ, { search: 'Bruno' })
    expect(options[0]).toMatchObject({ patientId: BRUNO, eligibility: 'unavailable' })
    await expect(adapter.grantLink({ dentistId: BEATRIZ, patientId: BRUNO, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.grantLink({ dentistId: MARCOS, patientId: DIEGO, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })

    await adapter.revokeLink(await revokeTarget(adapter, MARCOS, BRUNO))
    expect(await activeCount(adapter, MARCOS)).toBe(0)
  })

  it('classifica as opções e reativa o vínculo revogado de Camila', async () => {
    const adapter = createAdapter()
    const options = await adapter.searchPatientOptions(HELENA, { search: '' })
    const byPatient = Object.fromEntries(options.map((option) => [option.patientId, option.eligibility]))
    expect(byPatient).toMatchObject({
      [ANA]: 'already_linked',
      [BRUNO]: 'already_linked',
      [CAMILA]: 'reactivatable',
      [DIEGO]: 'eligible',
    })

    expect(await adapter.grantLink({ dentistId: HELENA, patientId: CAMILA, mode: 'reactivate' })).toEqual({ outcome: 'reactivated' })
    expect(await activeCount(adapter, HELENA)).toBe(3)
    expect(await adapter.grantLink({ dentistId: HELENA, patientId: DIEGO, mode: 'grant' })).toEqual({ outcome: 'granted' })
    expect(await activeCount(adapter, HELENA)).toBe(4)
  })

  it('recusa a ação errada como conflito, como a API (sem trocar conceder por reativar)', async () => {
    const adapter = createAdapter()
    await expect(adapter.grantLink({ dentistId: HELENA, patientId: ANA, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.grantLink({ dentistId: HELENA, patientId: CAMILA, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.grantLink({ dentistId: HELENA, patientId: DIEGO, mode: 'reactivate' })).rejects.toMatchObject({ kind: 'conflict' })
    expect(await activeCount(adapter, HELENA)).toBe(2)
  })

  it('revogar vínculo que já não está ativo é conflito', async () => {
    const adapter = createAdapter()
    const target = await revokeTarget(adapter, HELENA, ANA)
    await adapter.revokeLink(target)
    await expect(adapter.revokeLink(target)).rejects.toMatchObject({ kind: 'conflict' })
  })

  it('falha simulada não altera o vínculo e a nova tentativa conclui', async () => {
    const adapter = createAdapter()
    const target = await revokeTarget(adapter, HELENA, ANA)
    adapter.setNextOutcome('failure')
    await expect(adapter.revokeLink(target)).rejects.toMatchObject({ kind: 'confirmed_failure' })
    expect(adapter.getControls().nextOutcome).toBe('normal')
    expect(await activeCount(adapter, HELENA)).toBe(2)
    await adapter.revokeLink(target)
    expect(await activeCount(adapter, HELENA)).toBe(1)
  })

  it('conflito simulado não altera nada', async () => {
    const adapter = createAdapter()
    adapter.setNextOutcome('conflict')
    await expect(adapter.grantLink({ dentistId: HELENA, patientId: DIEGO, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    expect(await activeCount(adapter, HELENA)).toBe(2)
  })

  it('resposta perdida aplica a alteração e informa resultado desconhecido', async () => {
    const adapter = createAdapter()
    adapter.setNextOutcome('unknown')
    await expect(adapter.grantLink({ dentistId: HELENA, patientId: DIEGO, mode: 'grant' })).rejects.toMatchObject({ kind: 'unknown_outcome' })
    // A reconciliação (nova consulta) mostra que o servidor concluiu.
    expect(await activeCount(adapter, HELENA)).toBe(3)
  })

  it('cenários de clínica vazia, falhas de carregamento únicas e nenhum elegível', async () => {
    const adapter = createAdapter()
    adapter.setScenario('empty-clinic')
    expect(await adapter.listDentists({ search: '' })).toEqual([])

    adapter.setScenario('dentists-load-error')
    await expect(adapter.listDentists({ search: '' })).rejects.toBeInstanceOf(AccessLinkError)
    expect(adapter.getControls().scenario).toBe('default')
    expect(await adapter.listDentists({ search: '' })).toHaveLength(4)

    adapter.setScenario('links-load-error')
    await expect(adapter.listActiveLinks(HELENA, { search: '' })).rejects.toBeInstanceOf(AccessLinkError)
    expect(await activeCount(adapter, HELENA)).toBe(2)

    adapter.setScenario('no-eligible')
    const options = await adapter.searchPatientOptions(BEATRIZ, { search: '' })
    expect(options.every((option) => option.eligibility === 'already_linked' || option.eligibility === 'unavailable')).toBe(true)
  })

  it('restaura os dados de demonstração', async () => {
    const adapter = createAdapter()
    await adapter.revokeLink(await revokeTarget(adapter, HELENA, ANA))
    adapter.setNextOutcome('failure')
    adapter.reset()
    expect(await activeCount(adapter, HELENA)).toBe(2)
    expect(adapter.getControls()).toEqual({ scenario: 'default', nextOutcome: 'normal' })
  })
})
