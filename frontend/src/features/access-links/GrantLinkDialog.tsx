import { useRef } from 'react'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui'
import { needsRefresh } from './accessLinksReducer'
import type { GrantDialogState } from './accessLinksReducer'
import { LinkTargets, SearchBox } from './LinksShared'
import { isSelectableOption } from './types'
import type { PatientOption } from './types'

const STATUS_TEXT: Record<PatientOption['eligibility'], string> = {
  eligible: 'Disponível para vincular',
  reactivatable: 'Vínculo revogado · pode ser reativado',
  already_linked: 'Este dentista já tem acesso',
  unavailable: 'Indisponível para concessão',
}

function optionStatus(option: PatientOption): string {
  if (option.eligibility === 'unavailable' && !option.patientActive) return 'Cadastro inativo · indisponível para concessão'
  return STATUS_TEXT[option.eligibility]
}

// Telas 18 a 22: seleção de paciente da clínica para conceder ou reativar o vínculo.
// Não cria paciente nem agendamento.
export function GrantLinkDialog({
  dialog,
  onCancel,
  onConfirm,
  onSearch,
  onSelect,
  onRetryOptions,
  onRefresh,
  fallbackFocus,
}: {
  dialog: GrantDialogState
  onCancel: () => void
  onConfirm: () => void
  onSearch: (search: string) => void
  onSelect: (option: PatientOption) => void
  onRetryOptions: () => void
  onRefresh: () => void
  fallbackFocus: () => HTMLElement | null
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const processing = dialog.phase === 'processing'
  const refresh = needsRefresh(dialog.phase)
  const locked = processing || refresh
  const canConfirm = dialog.selected !== null && (dialog.phase === 'ready' || dialog.phase === 'failed')
  const hasSearch = dialog.search.trim() !== ''
  const { options } = dialog
  const items = options.data
  const waiting = options.status === 'idle' || (options.status === 'loading' && (!items || items.length === 0))
  const selectableCount = items?.filter(isSelectableOption).length ?? 0

  function clearSearch() {
    onSearch('')
    searchRef.current?.focus()
  }

  function renderOptions() {
    if (options.status === 'error' && options.error) {
      return (
        <div className="links-dialog-block">
          <p className="form-error" role="alert">{options.error.message}</p>
          <Button variant="secondary" onClick={onRetryOptions}>Tentar novamente</Button>
        </div>
      )
    }
    if (!items || waiting) return <p className="links-dialog-muted">Buscando pacientes da clínica…</p>
    if (items.length === 0) {
      return hasSearch
        ? (
          <div className="links-dialog-block">
            <h3>Nenhum paciente encontrado</h3>
            <p className="links-dialog-muted">Confira o nome ou o número manual do prontuário. A pesquisa se limita à sua clínica.</p>
            <Button variant="secondary" onClick={clearSearch}>Limpar pesquisa</Button>
          </div>
        )
        : <p className="links-dialog-muted">Nenhum paciente cadastrado nesta clínica.</p>
    }
    return (
      <>
        {options.status === 'ready' && selectableCount === 0 && (
          <div className="links-dialog-block">
            <h3>Nenhum paciente disponível para vincular</h3>
            <p className="links-dialog-muted">
              Os pacientes encontrados já estão vinculados a este dentista ou estão com cadastro inativo.
            </p>
          </div>
        )}
        <ul className="links-options" aria-label="Pacientes da clínica" aria-busy={options.status === 'loading' || undefined}>
          {items.map((option) => {
            const selectable = isSelectableOption(option)
            const selected = dialog.selected?.patientId === option.patientId
            return (
              <li
                key={option.patientId}
                className={`links-option ${selectable ? '' : 'disabled'} ${selected ? 'selected' : ''}`}
              >
                <div>
                  <strong>{option.fullName}</strong>
                  <small>Prontuário {option.medicalRecordNumber}</small>
                  <small>{optionStatus(option)}</small>
                </div>
                {selectable
                  ? (
                    <button
                      type="button"
                      className="links-option-action"
                      aria-pressed={selected}
                      aria-label={`Selecionar ${option.fullName}`}
                      disabled={locked}
                      onClick={() => onSelect(option)}
                    >
                      {selected ? 'Selecionado' : 'Selecionar'}
                    </button>
                  )
                  : (
                    <span className="links-option-tag">
                      {option.eligibility === 'already_linked' ? 'Já vinculado' : 'Indisponível'}
                    </span>
                  )}
              </li>
            )
          })}
        </ul>
      </>
    )
  }

  function renderActions() {
    if (processing) return <Button disabled>Aguarde…</Button>
    if (refresh) return <Button onClick={onRefresh}>Atualizar lista</Button>
    return (
      <>
        <Button variant="secondary" onClick={onCancel}>Cancelar</Button>
        <Button onClick={onConfirm} disabled={!canConfirm}>
          {dialog.phase === 'failed' ? 'Tentar vincular novamente' : 'Vincular paciente'}
        </Button>
      </>
    )
  }

  return (
    <Modal
      title={processing ? 'Vinculando paciente…' : 'Vincular paciente'}
      busy={processing}
      onCancel={refresh ? onRefresh : onCancel}
      onConfirm={onConfirm}
      confirmEnabled={canConfirm}
      hint={refresh ? undefined : 'Enter confirma · Esc cancela'}
      initialFocus={() => searchRef.current}
      fallbackFocus={fallbackFocus}
      description={(
        <>
          <LinkTargets dentist={dialog.dentist} patient={processing ? dialog.selected : null} />
          <p className="links-dialog-muted">Ao confirmar, o acesso será concedido ou reativado. Nenhum paciente ou agendamento é criado.</p>
        </>
      )}
      actions={renderActions()}
    >
      <div aria-live="polite">
        {processing && (
          <p className="links-dialog-status">
            Aguarde a confirmação. O paciente será incluído e a contagem será atualizada somente após o sucesso.
            A operação já foi enviada e não pode ser cancelada.
          </p>
        )}
      </div>
      {!processing && (
        <>
          <SearchBox
            id="links-grant-search"
            label="Pesquisar paciente da clínica"
            placeholder="Buscar por nome ou número do prontuário"
            value={dialog.search}
            onChange={onSearch}
            disabled={refresh}
            inputRef={searchRef}
          />
          {hasSearch && !refresh && (
            <button type="button" className="links-link-button" onClick={clearSearch}>Limpar pesquisa</button>
          )}
          {renderOptions()}
          <p className="links-selection" aria-live="polite">
            {dialog.selected
              ? `Selecionado: ${dialog.selected.fullName} · Prontuário ${dialog.selected.medicalRecordNumber}${dialog.selected.eligibility === 'reactivatable' ? ' (o vínculo revogado será reativado)' : ''}`
              : 'Nenhum paciente selecionado'}
          </p>
        </>
      )}
      {dialog.phase === 'failed' && dialog.error && <p className="form-error links-dialog-error" role="alert">{dialog.error}</p>}
      {refresh && dialog.error && <p className="links-notice warning links-dialog-error" role="alert">{dialog.error}</p>}
    </Modal>
  )
}
