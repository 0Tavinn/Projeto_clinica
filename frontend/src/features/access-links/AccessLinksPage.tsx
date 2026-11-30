import { useEffect, useRef } from 'react'
import { ClinicalApiGate } from '../../clinicalApi/ClinicalApiGate'
import { useClinicalApiSession } from '../../clinicalApi/clinicalApi'
import { getAccessLinksMode, getHttpAccessLinksAdapter, getMockAccessLinksAdapter, isMockAdapter } from './accessLinksService'
import type { AccessLinksAdapter } from './adapter'
import { DemoModeBanner } from './DemoModeBanner'
import { DentistList } from './DentistList'
import { GrantLinkDialog } from './GrantLinkDialog'
import { LinkedPatientList } from './LinkedPatientList'
import { RevokeLinkDialog } from './RevokeLinkDialog'
import { useAccessLinks } from './useAccessLinks'
import type { AccessLinksState } from './accessLinksReducer'
import './access-links.css'

// Texto para leitores de tela durante carregamentos e após pesquisas.
function statusMessage(state: AccessLinksState): string {
  if (state.view === 'dentists') {
    const { dentists } = state
    if (dentists.status === 'loading') return 'Carregando dentistas…'
    if (dentists.status === 'ready' && state.dentistSearch.trim()) {
      return `${dentists.data?.length ?? 0} dentistas encontrados.`
    }
    return ''
  }
  const { links } = state
  if (links.status === 'loading') return 'Carregando pacientes vinculados…'
  if (links.status === 'ready' && state.patientSearch.trim()) {
    return `${links.data?.items.length ?? 0} pacientes vinculados encontrados.`
  }
  return ''
}

// Painel exclusivo do administrador da própria clínica: administra metadados de acesso dentista ↔ paciente.
// A clínica decorre da sessão autorizada; não há seletor de outra clínica.
// Modo API: o painel fica atrás do segundo login (API de prontuário), compartilhado com Prontuários.
export function AccessLinksPage({ onBackToDashboard }: { onBackToDashboard: () => void }) {
  if (getAccessLinksMode() === 'mock') {
    return <AccessLinksPanel adapter={getMockAccessLinksAdapter()} onBackToDashboard={onBackToDashboard} />
  }
  return (
    <ClinicalApiGate requiredRole="ADMINISTRATOR" moduleName="Vínculos de pacientes">
      <ApiAccessLinksPanel onBackToDashboard={onBackToDashboard} />
    </ClinicalApiGate>
  )
}

// Montado só com sessão de administrador; o portão o remonta a cada troca de sessão.
function ApiAccessLinksPanel({ onBackToDashboard }: { onBackToDashboard: () => void }) {
  const session = useClinicalApiSession()
  return <AccessLinksPanel adapter={getHttpAccessLinksAdapter(session.generation)} onBackToDashboard={onBackToDashboard} />
}

function AccessLinksPanel({ adapter, onBackToDashboard }: { adapter: AccessLinksAdapter; onBackToDashboard: () => void }) {
  const { state, actions } = useAccessLinks(adapter)
  const listHeadingRef = useRef<HTMLHeadingElement>(null)
  const dentistHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousView = useRef(state.view)

  // O botão que trocou a tela deixa de existir: move o foco para o título da nova tela.
  useEffect(() => {
    if (previousView.current === state.view) return
    previousView.current = state.view
    const target = state.view === 'patients' ? dentistHeadingRef.current : listHeadingRef.current
    target?.focus()
  }, [state.view])

  const { dialog } = state

  return (
    <div className="access-links">
      {isMockAdapter(adapter) && <DemoModeBanner adapter={adapter} onReset={actions.resetPanel} />}

      {state.view === 'dentists' && (
        <DentistList
          search={state.dentistSearch}
          list={state.dentists}
          headingRef={listHeadingRef}
          onSearch={actions.setDentistSearch}
          onSelect={actions.selectDentist}
          onRetry={actions.retryDentists}
          onBackToDashboard={onBackToDashboard}
        />
      )}

      {state.view === 'patients' && state.selectedDentist && (
        <LinkedPatientList
          dentist={state.selectedDentist}
          search={state.patientSearch}
          list={state.links}
          notice={state.notice}
          headingRef={dentistHeadingRef}
          onBack={actions.backToDentists}
          onSearch={actions.setPatientSearch}
          onRetry={actions.retryLinks}
          onGrant={actions.openGrant}
          onRevoke={actions.openRevoke}
        />
      )}

      <p className="sr-only" role="status" aria-live="polite">{statusMessage(state)}</p>

      {dialog?.kind === 'revoke' && (
        <RevokeLinkDialog
          dialog={dialog}
          onCancel={actions.cancelDialog}
          onConfirm={() => void actions.confirmOperation()}
          onRefresh={actions.acknowledgeAndRefresh}
          fallbackFocus={() => dentistHeadingRef.current}
        />
      )}
      {dialog?.kind === 'grant' && (
        <GrantLinkDialog
          dialog={dialog}
          onCancel={actions.cancelDialog}
          onConfirm={() => void actions.confirmOperation()}
          onSearch={actions.setGrantSearch}
          onSelect={actions.selectGrantOption}
          onRetryOptions={actions.retryGrantOptions}
          onRefresh={actions.acknowledgeAndRefresh}
          fallbackFocus={() => dentistHeadingRef.current}
        />
      )}
    </div>
  )
}
