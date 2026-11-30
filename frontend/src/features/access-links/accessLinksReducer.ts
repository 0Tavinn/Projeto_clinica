import { isSelectableOption } from './types'
import type {
  DentistSummary,
  GrantResult,
  LinkedPatient,
  LinkedPatientsPage,
  PatientOption,
  RevokeResult,
} from './types'

// Estado do painel de vínculos. Regras centrais do guia:
// - respostas de carregamento antigas (outro dentista/pesquisa) são descartadas pelo requestId;
// - avisos somem ao iniciar outra operação, mudar a pesquisa ou trocar de contexto;
// - contagem total ativa é separada das linhas filtradas;
// - lista e contagem só mudam após sucesso confirmado; durante o processamento nada é alterado.

export type RemoteList<T> = {
  requestId: number | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  data: T | null
  error: { message: string } | null
}

export type Notice = { tone: 'success' | 'warning'; message: string }

// ready: aguardando confirmação · processing: enviada · failed: falha confirmada (nova tentativa segura)
// conflict: o servidor recusou porque o estado mudou (atualizar a lista) · unknown: resultado desconhecido
export type OperationPhase = 'ready' | 'processing' | 'failed' | 'conflict' | 'unknown'

// Fases em que o diálogo só oferece "Atualizar lista": repetir a escrita não é seguro ou não adianta.
export function needsRefresh(phase: OperationPhase): boolean {
  return phase === 'conflict' || phase === 'unknown'
}

export type RevokeDialogState = {
  kind: 'revoke'
  dentist: DentistSummary
  link: LinkedPatient
  originSearch: string
  phase: OperationPhase
  error: string | null
}

export type GrantDialogState = {
  kind: 'grant'
  dentist: DentistSummary
  originSearch: string
  search: string
  options: RemoteList<PatientOption[]>
  selected: PatientOption | null
  phase: OperationPhase
  error: string | null
}

export type DialogState = RevokeDialogState | GrantDialogState

export type AccessLinksState = {
  view: 'dentists' | 'patients'
  dentistSearch: string
  dentists: RemoteList<DentistSummary[]>
  selectedDentist: DentistSummary | null
  patientSearch: string
  links: RemoteList<LinkedPatientsPage>
  notice: Notice | null
  dialog: DialogState | null
}

export type AccessLinksAction =
  | { type: 'dentistSearchChanged'; search: string }
  | { type: 'dentistsRequested'; requestId: number }
  | { type: 'dentistsLoaded'; requestId: number; dentists: DentistSummary[] }
  | { type: 'dentistsFailed'; requestId: number; message: string }
  | { type: 'dentistSelected'; dentist: DentistSummary }
  | { type: 'backToDentists' }
  | { type: 'patientSearchChanged'; search: string }
  | { type: 'linksRequested'; requestId: number }
  | { type: 'linksLoaded'; requestId: number; page: LinkedPatientsPage }
  | { type: 'linksFailed'; requestId: number; message: string }
  | { type: 'revokeOpened'; link: LinkedPatient }
  | { type: 'grantOpened' }
  | { type: 'dialogCancelled' }
  | { type: 'grantSearchChanged'; search: string }
  | { type: 'grantOptionsRequested'; requestId: number }
  | { type: 'grantOptionsLoaded'; requestId: number; options: PatientOption[] }
  | { type: 'grantOptionsFailed'; requestId: number; message: string }
  | { type: 'grantOptionSelected'; option: PatientOption }
  | { type: 'operationStarted' }
  | { type: 'operationFailed'; message: string; outcome: 'failed' | 'conflict' | 'unknown' }
  | { type: 'revokeSucceeded'; result: RevokeResult }
  | { type: 'grantSucceeded'; result: GrantResult }
  | { type: 'refreshAcknowledged' }
  | { type: 'reset' }

function idleList<T>(): RemoteList<T> {
  return { requestId: null, status: 'idle', data: null, error: null }
}

export const initialAccessLinksState: AccessLinksState = {
  view: 'dentists',
  dentistSearch: '',
  dentists: idleList(),
  selectedDentist: null,
  patientSearch: '',
  links: idleList(),
  notice: null,
  dialog: null,
}

function requested<T>(list: RemoteList<T>, requestId: number): RemoteList<T> {
  // Mantém os dados anteriores durante a nova consulta para não piscar a lista já exibida.
  return { requestId, status: 'loading', data: list.data, error: null }
}

function loaded<T>(list: RemoteList<T>, requestId: number, data: T): RemoteList<T> | null {
  if (list.requestId !== requestId) return null
  return { requestId, status: 'ready', data, error: null }
}

function failed<T>(list: RemoteList<T>, requestId: number, message: string): RemoteList<T> | null {
  if (list.requestId !== requestId) return null
  return { requestId, status: 'error', data: null, error: { message } }
}

// Aplica a contagem confirmada de um dentista na lista de dentistas e no dentista selecionado.
function withDentist(state: AccessLinksState, dentist: DentistSummary): AccessLinksState {
  const dentists = state.dentists.data
    ? {
      ...state.dentists,
      data: state.dentists.data.map((item) => (item.id === dentist.id ? dentist : item)),
    }
    : state.dentists
  const selectedDentist = state.selectedDentist?.id === dentist.id ? dentist : state.selectedDentist
  return { ...state, dentists, selectedDentist }
}

function canStartOperation(dialog: DialogState): boolean {
  if (dialog.phase !== 'ready' && dialog.phase !== 'failed') return false
  return dialog.kind === 'revoke' || dialog.selected !== null
}

export function accessLinksReducer(state: AccessLinksState, action: AccessLinksAction): AccessLinksState {
  switch (action.type) {
    case 'dentistSearchChanged':
      return { ...state, dentistSearch: action.search, notice: null }

    case 'dentistsRequested':
      return { ...state, dentists: requested(state.dentists, action.requestId) }

    case 'dentistsLoaded': {
      const dentists = loaded(state.dentists, action.requestId, action.dentists)
      return dentists ? { ...state, dentists } : state
    }

    case 'dentistsFailed': {
      const dentists = failed(state.dentists, action.requestId, action.message)
      return dentists ? { ...state, dentists } : state
    }

    case 'dentistSelected':
      // Com diálogo aberto não se troca o dentista ao fundo.
      if (state.dialog) return state
      return {
        ...state,
        view: 'patients',
        selectedDentist: action.dentist,
        patientSearch: '',
        links: idleList(),
        notice: null,
      }

    case 'backToDentists':
      if (state.dialog) return state
      // A pesquisa de dentistas é preservada ao voltar.
      return { ...state, view: 'dentists', selectedDentist: null, patientSearch: '', links: idleList(), notice: null }

    case 'patientSearchChanged':
      if (state.dialog) return state
      return { ...state, patientSearch: action.search, notice: null }

    case 'linksRequested':
      return { ...state, links: requested(state.links, action.requestId) }

    case 'linksLoaded': {
      const links = loaded(state.links, action.requestId, action.page)
      if (!links) return state
      const next = { ...state, links }
      return state.selectedDentist
        ? withDentist(next, { ...state.selectedDentist, activeLinkCount: action.page.totalActive })
        : next
    }

    case 'linksFailed': {
      const links = failed(state.links, action.requestId, action.message)
      return links ? { ...state, links } : state
    }

    case 'revokeOpened':
      if (state.dialog || !state.selectedDentist) return state
      return {
        ...state,
        notice: null,
        dialog: {
          kind: 'revoke',
          dentist: state.selectedDentist,
          link: action.link,
          originSearch: state.patientSearch,
          phase: 'ready',
          error: null,
        },
      }

    case 'grantOpened':
      if (state.dialog || !state.selectedDentist?.canReceiveLinks) return state
      return {
        ...state,
        notice: null,
        dialog: {
          kind: 'grant',
          dentist: state.selectedDentist,
          originSearch: state.patientSearch,
          search: '',
          options: idleList(),
          selected: null,
          phase: 'ready',
          error: null,
        },
      }

    case 'dialogCancelled':
      // Uma operação já enviada não é cancelada: não existe cancelamento real contratado.
      if (!state.dialog || state.dialog.phase === 'processing') return state
      return { ...state, dialog: null }

    case 'grantSearchChanged':
      if (state.dialog?.kind !== 'grant' || state.dialog.phase === 'processing') return state
      // A seleção é preservada ao mudar ou limpar a pesquisa do diálogo.
      return { ...state, dialog: { ...state.dialog, search: action.search } }

    case 'grantOptionsRequested':
      if (state.dialog?.kind !== 'grant') return state
      return { ...state, dialog: { ...state.dialog, options: requested(state.dialog.options, action.requestId) } }

    case 'grantOptionsLoaded': {
      if (state.dialog?.kind !== 'grant') return state
      const options = loaded(state.dialog.options, action.requestId, action.options)
      return options ? { ...state, dialog: { ...state.dialog, options } } : state
    }

    case 'grantOptionsFailed': {
      if (state.dialog?.kind !== 'grant') return state
      const options = failed(state.dialog.options, action.requestId, action.message)
      return options ? { ...state, dialog: { ...state.dialog, options } } : state
    }

    case 'grantOptionSelected': {
      const dialog = state.dialog
      if (dialog?.kind !== 'grant' || !isSelectableOption(action.option)) return state
      if (dialog.phase !== 'ready' && dialog.phase !== 'failed') return state
      return { ...state, dialog: { ...dialog, selected: action.option, phase: 'ready', error: null } }
    }

    case 'operationStarted':
      if (!state.dialog || !canStartOperation(state.dialog)) return state
      return { ...state, dialog: { ...state.dialog, phase: 'processing', error: null } }

    case 'operationFailed':
      if (state.dialog?.phase !== 'processing') return state
      // Falha confirmada preserva vínculo, contagem e seleção; nada da mutação de sucesso é aplicado.
      return {
        ...state,
        dialog: { ...state.dialog, phase: action.outcome, error: action.message },
      }

    case 'revokeSucceeded': {
      const dialog = state.dialog
      if (dialog?.kind !== 'revoke' || dialog.phase !== 'processing') return state
      if (dialog.link.linkId !== action.result.linkId) return state
      // Sucesso confirmado (HTTP 200): retira a linha e ajusta a contagem; a nova consulta traz o valor oficial.
      const page = state.links.data
      const totalActive = Math.max(0, (page?.totalActive ?? dialog.dentist.activeLinkCount) - 1)
      const links = page
        ? {
          ...state.links,
          data: { items: page.items.filter((item) => item.linkId !== action.result.linkId), totalActive },
        }
        : state.links
      return withDentist({
        ...state,
        links,
        dialog: null,
        notice: {
          tone: 'success',
          message: `Vínculo removido: ${dialog.dentist.fullName} não acessa mais o prontuário de ${dialog.link.fullName}. O prontuário e as evoluções foram preservados.`,
        },
      }, { ...dialog.dentist, activeLinkCount: totalActive })
    }

    case 'grantSucceeded': {
      const dialog = state.dialog
      if (dialog?.kind !== 'grant' || dialog.phase !== 'processing' || !dialog.selected) return state
      const patient = dialog.selected
      const message = action.result.outcome === 'reactivated'
        ? `Vínculo reativado: ${dialog.dentist.fullName} voltou a acessar o prontuário de ${patient.fullName}.`
        : `Vínculo concedido: ${dialog.dentist.fullName} agora acessa o prontuário de ${patient.fullName}.`
      // A lista é reconsultada com o filtro de origem; se o paciente não casar com ele, a lista continua vazia.
      const page = state.links.data
      const totalActive = (page?.totalActive ?? dialog.dentist.activeLinkCount) + 1
      const links = page ? { ...state.links, data: { ...page, totalActive } } : state.links
      return withDentist(
        { ...state, links, dialog: null, notice: { tone: 'success', message } },
        { ...dialog.dentist, activeLinkCount: totalActive },
      )
    }

    case 'refreshAcknowledged': {
      const phase = state.dialog?.phase
      if (phase !== 'unknown' && phase !== 'conflict') return state
      return {
        ...state,
        dialog: null,
        notice: {
          tone: 'warning',
          message: phase === 'unknown'
            ? 'O resultado da última operação não foi confirmado. A lista foi atualizada com o estado atual; confira antes de tentar novamente.'
            : 'O vínculo havia mudado e nada foi alterado. A lista foi atualizada com o estado atual; confira antes de decidir novamente.',
        },
      }
    }

    case 'reset':
      return initialAccessLinksState

    default:
      return state
  }
}
