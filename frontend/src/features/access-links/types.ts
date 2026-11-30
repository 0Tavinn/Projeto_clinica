// Tipos do painel administrativo de vínculos. Apenas metadados de acesso: nenhum campo clínico
// (descrição, procedimento, evolução ou rascunho) trafega por aqui.

export type DentistSummary = {
  // ID profissional do dentista (tabela dentists), distinto do user_id.
  id: number
  userId: number
  fullName: string
  croNumber: string
  croState: string
  isActive: boolean
  // Dentista inativo continua com vínculos revogáveis, mas não recebe concessões. Hoje equivale a
  // isActive: a API não informa se há senha clínica cadastrada e não usa isso para recusar concessões.
  canReceiveLinks: boolean
  activeLinkCount: number
}

export type LinkedPatient = {
  linkId: number
  patientId: number
  fullName: string
  medicalRecordNumber: string
  patientActive: boolean
}

// Total de vínculos ativos do dentista é diferente da quantidade de linhas que casam com a pesquisa.
export type LinkedPatientsPage = {
  items: LinkedPatient[]
  totalActive: number
}

export type PatientEligibility = 'eligible' | 'reactivatable' | 'already_linked' | 'unavailable'

export type PatientOption = {
  patientId: number
  fullName: string
  medicalRecordNumber: string
  patientActive: boolean
  eligibility: PatientEligibility
}

// A API distingue concessão nova (GRANTED) de reativação de um vínculo revogado (REACTIVATED).
// Enviar a ação errada devolve 409; a interface nunca troca uma pela outra sozinha.
export type GrantMode = 'grant' | 'reactivate'

export type GrantOutcome = 'granted' | 'reactivated'

export type GrantRequest = {
  dentistId: number
  patientId: number
  mode: GrantMode
}

// A API identifica o vínculo pelo par paciente + dentista; linkId serve para conferir a linha na tela.
export type RevokeRequest = {
  dentistId: number
  patientId: number
  linkId: number
}

// A resposta da escrita só confirma a operação: não traz lista, contagem nem nomes.
// O estado autoritativo vem da nova consulta feita após o sucesso.
export type GrantResult = {
  outcome: GrantOutcome
}

export type RevokeResult = {
  linkId: number
}

export function isSelectableOption(option: PatientOption): boolean {
  return option.eligibility === 'eligible' || option.eligibility === 'reactivatable'
}

// Mesma regra no modo demonstrativo e na API: vínculo ativo é "já vinculado"; paciente ou dentista
// inativo é indisponível para concessão; vínculo revogado com participantes ativos é reativável.
export function eligibilityFor(
  linkStatus: 'ACTIVE' | 'REVOKED' | null,
  patientActive: boolean,
  dentistActive: boolean,
): PatientEligibility {
  if (linkStatus === 'ACTIVE') return 'already_linked'
  if (!patientActive || !dentistActive) return 'unavailable'
  return linkStatus === 'REVOKED' ? 'reactivatable' : 'eligible'
}

export function grantModeFor(option: PatientOption): GrantMode | null {
  if (option.eligibility === 'eligible') return 'grant'
  if (option.eligibility === 'reactivatable') return 'reactivate'
  return null
}

export function formatCro(dentist: Pick<DentistSummary, 'croNumber' | 'croState'>): string {
  return `CRO ${dentist.croState} ${dentist.croNumber}`
}
