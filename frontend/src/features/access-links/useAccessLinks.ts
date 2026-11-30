import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { AccessLinkError } from './adapter'
import type { AccessLinksAdapter } from './adapter'
import { accessLinksReducer, initialAccessLinksState } from './accessLinksReducer'
import { grantModeFor } from './types'
import type { DentistSummary, LinkedPatient, PatientOption } from './types'

const SEARCH_DEBOUNCE_MS = 250

const UNKNOWN_OUTCOME_MESSAGE = 'Não foi possível confirmar o resultado da operação. Atualize a lista antes de tentar novamente.'

function describeLoadError(error: unknown, fallback: string): { message: string } {
  return { message: error instanceof AccessLinkError ? error.message : fallback }
}

// Em operações de escrita, um erro inesperado não prova que nada mudou: trata como resultado desconhecido.
export function describeOperationError(error: unknown): { message: string; outcome: 'failed' | 'conflict' | 'unknown' } {
  if (!(error instanceof AccessLinkError)) return { message: UNKNOWN_OUTCOME_MESSAGE, outcome: 'unknown' }
  if (error.kind === 'confirmed_failure') return { message: error.message, outcome: 'failed' }
  if (error.kind === 'conflict') return { message: error.message, outcome: 'conflict' }
  return { message: error.message, outcome: 'unknown' }
}

function debounceFor(search: string): number {
  return search.trim() ? SEARCH_DEBOUNCE_MS : 0
}

export function useAccessLinks(adapter: AccessLinksAdapter) {
  const [state, dispatch] = useReducer(accessLinksReducer, initialAccessLinksState)
  const stateRef = useRef(state)
  stateRef.current = state
  const requestSeq = useRef(0)
  const operationInFlight = useRef(false)
  const mounted = useRef(true)
  const [dentistsReload, setDentistsReload] = useState(0)
  const [linksReload, setLinksReload] = useState(0)
  const [optionsReload, setOptionsReload] = useState(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const { view, dentistSearch, patientSearch, dialog } = state
  const selectedDentistId = state.selectedDentist?.id ?? null
  const grantDialogDentistId = dialog?.kind === 'grant' ? dialog.dentist.id : null
  const grantSearch = dialog?.kind === 'grant' ? dialog.search : ''

  // Lista de dentistas: recarrega ao entrar/voltar para a lista, ao pesquisar e ao tentar novamente.
  useEffect(() => {
    if (view !== 'dentists') return
    const timer = setTimeout(() => {
      const requestId = ++requestSeq.current
      dispatch({ type: 'dentistsRequested', requestId })
      adapter.listDentists({ search: dentistSearch }).then(
        (dentists) => {
          if (mounted.current) dispatch({ type: 'dentistsLoaded', requestId, dentists })
        },
        (error: unknown) => {
          if (mounted.current) {
            dispatch({ type: 'dentistsFailed', requestId, ...describeLoadError(error, 'Não foi possível carregar os dentistas.') })
          }
        },
      )
    }, debounceFor(dentistSearch))
    return () => clearTimeout(timer)
  }, [adapter, view, dentistSearch, dentistsReload])

  // Vínculos ativos do dentista selecionado, com o filtro atual.
  useEffect(() => {
    if (view !== 'patients' || selectedDentistId === null) return
    const timer = setTimeout(() => {
      const requestId = ++requestSeq.current
      dispatch({ type: 'linksRequested', requestId })
      adapter.listActiveLinks(selectedDentistId, { search: patientSearch }).then(
        (page) => {
          if (mounted.current) dispatch({ type: 'linksLoaded', requestId, page })
        },
        (error: unknown) => {
          if (mounted.current) {
            dispatch({ type: 'linksFailed', requestId, ...describeLoadError(error, 'Não foi possível carregar os vínculos.') })
          }
        },
      )
    }, debounceFor(patientSearch))
    return () => clearTimeout(timer)
  }, [adapter, view, selectedDentistId, patientSearch, linksReload])

  // Opções do diálogo de vincular.
  useEffect(() => {
    if (grantDialogDentistId === null) return
    const timer = setTimeout(() => {
      const requestId = ++requestSeq.current
      dispatch({ type: 'grantOptionsRequested', requestId })
      adapter.searchPatientOptions(grantDialogDentistId, { search: grantSearch }).then(
        (options) => {
          if (mounted.current) dispatch({ type: 'grantOptionsLoaded', requestId, options })
        },
        (error: unknown) => {
          if (mounted.current) {
            dispatch({ type: 'grantOptionsFailed', requestId, ...describeLoadError(error, 'Não foi possível carregar os pacientes.') })
          }
        },
      )
    }, debounceFor(grantSearch))
    return () => clearTimeout(timer)
  }, [adapter, grantDialogDentistId, grantSearch, optionsReload])

  const actions = useMemo(() => {
    async function confirmOperation() {
      const current = stateRef.current.dialog
      // Impede envio duplicado mesmo com dois Enter/cliques antes da próxima renderização.
      if (!current || operationInFlight.current) return
      if (current.phase !== 'ready' && current.phase !== 'failed') return
      // Concessão nova e reativação são ações diferentes na API; a escolha vem da opção selecionada.
      const grantMode = current.kind === 'grant' && current.selected ? grantModeFor(current.selected) : null
      if (current.kind === 'grant' && !grantMode) return

      operationInFlight.current = true
      dispatch({ type: 'operationStarted' })
      try {
        if (current.kind === 'revoke') {
          const result = await adapter.revokeLink({
            dentistId: current.dentist.id,
            patientId: current.link.patientId,
            linkId: current.link.linkId,
          })
          if (mounted.current) dispatch({ type: 'revokeSucceeded', result })
        } else if (current.selected && grantMode) {
          const result = await adapter.grantLink({
            dentistId: current.dentist.id,
            patientId: current.selected.patientId,
            mode: grantMode,
          })
          if (mounted.current) dispatch({ type: 'grantSucceeded', result })
        }
        // Reconsulta com o mesmo dentista e filtro de origem para refletir o estado confirmado.
        if (mounted.current) setLinksReload((value) => value + 1)
      } catch (error) {
        if (mounted.current) dispatch({ type: 'operationFailed', ...describeOperationError(error) })
      } finally {
        operationInFlight.current = false
      }
    }

    return {
      setDentistSearch: (search: string) => dispatch({ type: 'dentistSearchChanged', search }),
      retryDentists: () => setDentistsReload((value) => value + 1),
      selectDentist: (dentist: DentistSummary) => dispatch({ type: 'dentistSelected', dentist }),
      backToDentists: () => dispatch({ type: 'backToDentists' }),
      setPatientSearch: (search: string) => dispatch({ type: 'patientSearchChanged', search }),
      retryLinks: () => setLinksReload((value) => value + 1),
      openRevoke: (link: LinkedPatient) => dispatch({ type: 'revokeOpened', link }),
      openGrant: () => dispatch({ type: 'grantOpened' }),
      cancelDialog: () => dispatch({ type: 'dialogCancelled' }),
      setGrantSearch: (search: string) => dispatch({ type: 'grantSearchChanged', search }),
      retryGrantOptions: () => setOptionsReload((value) => value + 1),
      selectGrantOption: (option: PatientOption) => dispatch({ type: 'grantOptionSelected', option }),
      confirmOperation,
      // Após conflito ou resultado desconhecido: fecha o diálogo e reconsulta, sem repetir a escrita.
      acknowledgeAndRefresh: () => {
        dispatch({ type: 'refreshAcknowledged' })
        setLinksReload((value) => value + 1)
      },
      // Usado pelo modo demonstrativo ao trocar de cenário ou restaurar os dados.
      resetPanel: () => {
        dispatch({ type: 'reset' })
        setDentistsReload((value) => value + 1)
      },
    }
  }, [adapter])

  return { state, actions }
}
