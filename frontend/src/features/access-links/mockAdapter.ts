import { AccessLinkError } from './adapter'
import type { AccessLinksAdapter } from './adapter'
import { createMockDataset } from './mockData'
import type { MockDataset, MockDentist, MockLink, MockPatient } from './mockData'
import { byName, matchesSearch } from './search'
import { eligibilityFor, isSelectableOption } from './types'
import type { DentistSummary, LinkedPatient, PatientOption } from './types'

// Adaptador do MODO DEMONSTRATIVO: dados em memória, latência simulada e cenários determinísticos.
// Fica isolado do serviço HTTP real; nada aqui é chamado quando o modo "api" está ativo.
// As recusas imitam a API lumina_odonto: 409/404/422 viram "conflict" (o estado mudou, nada foi alterado).

export type MockScenario = 'default' | 'empty-clinic' | 'dentists-load-error' | 'links-load-error' | 'no-eligible'

export const MOCK_SCENARIOS: ReadonlyArray<{ id: MockScenario; label: string }> = [
  { id: 'default', label: 'Padrão' },
  { id: 'empty-clinic', label: 'Clínica sem dentistas' },
  { id: 'dentists-load-error', label: 'Falha ao carregar dentistas (uma vez)' },
  { id: 'links-load-error', label: 'Falha ao carregar vínculos (uma vez)' },
  { id: 'no-eligible', label: 'Nenhum paciente elegível' },
]

// Resultado forçado da próxima escrita, para demonstrar cada tratamento da interface.
// failure: recusa sem alterar nada · conflict: estado mudou (409) · unknown: aplica e "perde" a resposta.
export type MockNextOutcome = 'normal' | 'failure' | 'conflict' | 'unknown'

export const MOCK_NEXT_OUTCOMES: ReadonlyArray<{ id: MockNextOutcome; label: string }> = [
  { id: 'normal', label: 'Concluir normalmente' },
  { id: 'failure', label: 'Falhar sem alterar' },
  { id: 'conflict', label: 'Conflito (estado mudou)' },
  { id: 'unknown', label: 'Resposta perdida' },
]

export type MockControls = {
  scenario: MockScenario
  nextOutcome: MockNextOutcome
}

export interface MockAccessLinksAdapter extends AccessLinksAdapter {
  readonly mode: 'mock'
  getControls(): MockControls
  subscribe(listener: () => void): () => void
  setScenario(scenario: MockScenario): void
  setNextOutcome(outcome: MockNextOutcome): void
  reset(): void
}

function confirmedFailure(message: string): AccessLinkError {
  return new AccessLinkError('confirmed_failure', message)
}

function conflict(message: string): AccessLinkError {
  return new AccessLinkError('conflict', message)
}

export function createMockAccessLinksAdapter({ latencyMs = 600 }: { latencyMs?: number } = {}): MockAccessLinksAdapter {
  let data: MockDataset = createMockDataset()
  let controls: MockControls = { scenario: 'default', nextOutcome: 'normal' }
  const listeners = new Set<() => void>()

  function updateControls(next: Partial<MockControls>) {
    controls = { ...controls, ...next }
    listeners.forEach((listener) => listener())
  }

  function wait(): Promise<void> {
    if (latencyMs <= 0) return Promise.resolve()
    return new Promise((resolve) => setTimeout(resolve, latencyMs))
  }

  // Falhas de carregamento acontecem uma vez e o cenário volta ao padrão, para demonstrar a recuperação.
  function failLoadOnce(scenario: MockScenario, message: string) {
    if (controls.scenario !== scenario) return
    updateControls({ scenario: 'default' })
    throw confirmedFailure(message)
  }

  // Consome o resultado forçado. "unknown" é tratado depois de aplicar a alteração.
  function takeNextOutcome(failureMessage: string): MockNextOutcome {
    const outcome = controls.nextOutcome
    if (outcome === 'normal') return outcome
    updateControls({ nextOutcome: 'normal' })
    if (outcome === 'failure') throw confirmedFailure(failureMessage)
    if (outcome === 'conflict') {
      throw conflict('O vínculo mudou desde que a lista foi carregada. Nada foi alterado. Atualize a lista e decida novamente.')
    }
    return outcome
  }

  function lostResponse(): AccessLinkError {
    return new AccessLinkError('unknown_outcome', 'Não foi possível confirmar se a operação foi concluída. Atualize a lista antes de tentar novamente.')
  }

  function findDentist(dentistId: number): MockDentist {
    const dentist = data.dentists.find((item) => item.id === dentistId)
    if (!dentist) throw confirmedFailure('Dentista não encontrado nesta clínica.')
    return dentist
  }

  function findPatient(patientId: number): MockPatient {
    const patient = data.patients.find((item) => item.id === patientId)
    if (!patient) throw confirmedFailure('Paciente não encontrado nesta clínica.')
    return patient
  }

  function activeLinksOf(dentistId: number): MockLink[] {
    return data.links.filter((link) => link.dentistId === dentistId && link.status === 'ACTIVE')
  }

  function linkOf(dentistId: number, patientId: number): MockLink | undefined {
    return data.links.find((link) => link.dentistId === dentistId && link.patientId === patientId)
  }

  function toDentistSummary(dentist: MockDentist): DentistSummary {
    return {
      id: dentist.id,
      userId: dentist.userId,
      fullName: dentist.fullName,
      croNumber: dentist.croNumber,
      croState: dentist.croState,
      isActive: dentist.isActive,
      canReceiveLinks: dentist.isActive,
      activeLinkCount: activeLinksOf(dentist.id).length,
    }
  }

  function toLinkedPatient(link: MockLink, patient: MockPatient): LinkedPatient {
    return {
      linkId: link.id,
      patientId: patient.id,
      fullName: patient.fullName,
      medicalRecordNumber: patient.medicalRecordNumber,
      patientActive: patient.isActive,
    }
  }

  function replaceLink(next: MockLink) {
    data = { ...data, links: data.links.map((link) => (link.id === next.id ? next : link)) }
  }

  return {
    mode: 'mock',

    async listDentists({ search }) {
      await wait()
      failLoadOnce('dentists-load-error', 'Não foi possível carregar os dentistas. Nenhum vínculo foi alterado.')
      if (controls.scenario === 'empty-clinic') return []
      return data.dentists
        .filter((dentist) => matchesSearch(
          search,
          dentist.fullName,
          dentist.croNumber,
          `${dentist.croState} ${dentist.croNumber}`,
        ))
        .sort(byName)
        .map(toDentistSummary)
    },

    async listActiveLinks(dentistId, { search }) {
      await wait()
      failLoadOnce('links-load-error', 'Não foi possível carregar os vínculos. O dentista selecionado foi mantido.')
      findDentist(dentistId)
      const active = activeLinksOf(dentistId)
      const items = active
        .map((link) => toLinkedPatient(link, findPatient(link.patientId)))
        .filter((patient) => matchesSearch(search, patient.fullName, patient.medicalRecordNumber))
        .sort(byName)
      return { items, totalActive: active.length }
    },

    async searchPatientOptions(dentistId, { search }) {
      await wait()
      const dentist = findDentist(dentistId)
      const options: PatientOption[] = data.patients
        .filter((patient) => matchesSearch(search, patient.fullName, patient.medicalRecordNumber))
        .sort(byName)
        .map((patient) => ({
          patientId: patient.id,
          fullName: patient.fullName,
          medicalRecordNumber: patient.medicalRecordNumber,
          patientActive: patient.isActive,
          eligibility: eligibilityFor(linkOf(dentist.id, patient.id)?.status ?? null, patient.isActive, dentist.isActive),
        }))
      if (controls.scenario === 'no-eligible') return options.filter((option) => !isSelectableOption(option))
      return options
    },

    async grantLink({ dentistId, patientId, mode }) {
      await wait()
      const outcome = takeNextOutcome('Não foi possível vincular. Sua seleção foi mantida. Tente novamente.')
      const dentist = findDentist(dentistId)
      const patient = findPatient(patientId)
      // Mesmas recusas da API: dentista inativo (422), paciente inativo (404) e ação incompatível (409).
      if (!dentist.isActive) {
        throw conflict('Este dentista não pode receber novos vínculos. Nada foi alterado. Atualize a lista.')
      }
      if (!patient.isActive) {
        throw conflict('O paciente não está mais disponível como cadastro ativo desta clínica. Nada foi alterado. Atualize a lista.')
      }
      const existing = linkOf(dentistId, patientId)
      if (mode === 'grant' && existing) {
        throw conflict('O vínculo deste paciente mudou desde que a lista foi carregada. Nada foi alterado. Atualize a lista e decida novamente.')
      }
      if (mode === 'reactivate' && existing?.status !== 'REVOKED') {
        throw conflict('O vínculo deste paciente não está mais revogado. Nada foi alterado. Atualize a lista e decida novamente.')
      }

      if (existing) {
        replaceLink({ ...existing, status: 'ACTIVE', version: existing.version + 1 })
      } else {
        const nextId = Math.max(0, ...data.links.map((item) => item.id)) + 1
        data = { ...data, links: [...data.links, { id: nextId, dentistId, patientId, status: 'ACTIVE', version: 1 }] }
      }
      if (outcome === 'unknown') throw lostResponse()
      return { outcome: mode === 'grant' ? 'granted' : 'reactivated' }
    },

    async revokeLink({ dentistId, patientId }) {
      await wait()
      const outcome = takeNextOutcome('Não foi possível desvincular. O vínculo continua ativo. Tente novamente.')
      findDentist(dentistId)
      // Como na API, o vínculo é localizado pelo par dentista + paciente (dentista e paciente podem estar inativos).
      const link = linkOf(dentistId, patientId)
      if (!link || link.status !== 'ACTIVE') {
        throw conflict('Este vínculo não está mais ativo. Nada foi alterado. Atualize a lista para ver o estado atual.')
      }
      // Revogar só altera este par dentista/paciente; paciente, prontuário e histórico são preservados.
      replaceLink({ ...link, status: 'REVOKED', version: link.version + 1 })
      if (outcome === 'unknown') throw lostResponse()
      return { linkId: link.id }
    },

    getControls: () => controls,

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    setScenario(scenario) {
      updateControls({ scenario })
    },

    setNextOutcome(nextOutcome) {
      updateControls({ nextOutcome })
    },

    reset() {
      data = createMockDataset()
      updateControls({ scenario: 'default', nextOutcome: 'normal' })
    },
  }
}
