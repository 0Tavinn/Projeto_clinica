import type {
  DentistSummary,
  GrantRequest,
  GrantResult,
  LinkedPatientsPage,
  PatientOption,
  RevokeRequest,
  RevokeResult,
} from './types'

export type AccessLinksMode = 'mock' | 'api'

// Mesmas operações lógicas para o modo demonstrativo e para a API lumina_odonto.
// Leituras devolvem o estado atual; escritas só confirmam a operação e a tela reconsulta em seguida.
export interface AccessLinksAdapter {
  readonly mode: AccessLinksMode
  listDentists(params: { search: string }): Promise<DentistSummary[]>
  listActiveLinks(dentistId: number, params: { search: string }): Promise<LinkedPatientsPage>
  searchPatientOptions(dentistId: number, params: { search: string }): Promise<PatientOption[]>
  grantLink(request: GrantRequest): Promise<GrantResult>
  revokeLink(request: RevokeRequest): Promise<RevokeResult>
}

// confirmed_failure: o servidor recusou antes de alterar algo (ou a leitura falhou). Nova tentativa é segura.
// conflict: o servidor recusou porque o estado mudou (409/404/422). Nada mudou, mas repetir daria o mesmo
//           erro: atualizar a lista e deixar o administrador decidir de novo.
// unknown_outcome: a resposta se perdeu (rede, tempo esgotado, 5xx). O servidor pode ter concluído.
//                  Reconciliar com uma nova consulta antes de qualquer repetição.
export type AccessLinkErrorKind = 'confirmed_failure' | 'conflict' | 'unknown_outcome'

export class AccessLinkError extends Error {
  readonly kind: AccessLinkErrorKind

  constructor(kind: AccessLinkErrorKind, message: string) {
    super(message)
    this.name = 'AccessLinkError'
    this.kind = kind
  }
}

// VITE_ACCESS_LINKS_MODE=mock|api. Sem valor: mock em `npm run dev`, api no build de produção.
// A escolha é feita uma única vez; um erro HTTP nunca recorre ao mock.
export function resolveAccessLinksMode(raw: string | undefined, isDev: boolean): AccessLinksMode {
  if (raw === 'mock' || raw === 'api') return raw
  return isDev ? 'mock' : 'api'
}
