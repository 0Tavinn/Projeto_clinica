import { useRef } from 'react'
import type { Ref } from 'react'
import { ArrowLeft, Check, CircleAlert, UserPlus } from 'lucide-react'
import { Button } from '../../components/ui'
import type { Notice, RemoteList } from './accessLinksReducer'
import { SearchBox, StateCard, linkCountLabel } from './LinksShared'
import { formatCro } from './types'
import type { DentistSummary, LinkedPatient, LinkedPatientsPage } from './types'

// Telas 08 a 14 e 23: pacientes com vínculo ativo do dentista selecionado.
export function LinkedPatientList({
  dentist,
  search,
  list,
  notice,
  headingRef,
  onBack,
  onSearch,
  onRetry,
  onGrant,
  onRevoke,
}: {
  dentist: DentistSummary
  search: string
  list: RemoteList<LinkedPatientsPage>
  notice: Notice | null
  headingRef: Ref<HTMLHeadingElement>
  onBack: () => void
  onSearch: (search: string) => void
  onRetry: () => void
  onGrant: () => void
  onRevoke: (link: LinkedPatient) => void
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const hasSearch = search.trim() !== ''
  const page = list.data
  const items = page?.items ?? null
  const waiting = list.status === 'loading' && (!items || items.length === 0)
  // Contagem total ativa vem do servidor e não é a quantidade de linhas filtradas.
  const totalActive = page?.totalActive ?? dentist.activeLinkCount
  const showSearch = hasSearch || (items !== null && !(list.status === 'ready' && items.length === 0))
  const grantBlockedReason = dentist.canReceiveLinks
    ? null
    : 'Dentista com cadastro inativo: os vínculos existentes continuam revogáveis, mas não é possível conceder novos.'

  function clearSearch() {
    onSearch('')
    searchRef.current?.focus()
  }

  function renderBody() {
    if (list.status === 'error' && list.error) {
      return (
        <StateCard
          tone="error"
          title="Não foi possível carregar os vínculos"
          message={list.error.message}
          action={<Button onClick={onRetry}>Tentar novamente</Button>}
        />
      )
    }
    if (!items || waiting || list.status === 'idle') {
      return <StateCard title="Carregando pacientes vinculados…" message="Aguarde o carregamento dos vínculos deste dentista." />
    }
    if (items.length === 0) {
      return hasSearch
        ? (
          <StateCard
            title="Nenhum paciente encontrado"
            message="Confira o nome ou o número manual do prontuário."
            action={<Button variant="secondary" onClick={clearSearch}>Limpar pesquisa</Button>}
          />
        )
        : (
          <StateCard
            title="Nenhum paciente vinculado"
            message={`${dentist.fullName} ainda não tem vínculo ativo com pacientes desta clínica.`}
            action={dentist.canReceiveLinks
              ? <Button onClick={onGrant}><UserPlus size={18} /> Vincular paciente</Button>
              : undefined}
          />
        )
    }
    return (
      <>
        {hasSearch && list.status === 'ready' && (
          <p className="links-caption">
            Mostrando {items.length} de {totalActive} {totalActive === 1 ? 'vínculo ativo' : 'vínculos ativos'}.
          </p>
        )}
        <ul
          className="links-list"
          aria-label={`Pacientes vinculados a ${dentist.fullName}`}
          aria-busy={list.status === 'loading' || undefined}
        >
          {items.map((patient) => (
            <li key={patient.linkId} className="links-row links-patient-row">
              <div className="links-row-main">
                <strong>{patient.fullName}</strong>
                <small>Prontuário {patient.medicalRecordNumber}</small>
              </div>
              <div className="links-row-main">
                <strong className="links-row-label">Vínculo ativo</strong>
                <small>{patient.patientActive ? 'Cadastro ativo' : 'Cadastro inativo · vínculo revogável'}</small>
              </div>
              <Button
                variant="danger"
                onClick={() => onRevoke(patient)}
                ariaLabel={`Desvincular ${patient.fullName} de ${dentist.fullName}`}
              >
                Desvincular
              </Button>
            </li>
          ))}
        </ul>
      </>
    )
  }

  return (
    <>
      <button className="back-link" onClick={onBack}><ArrowLeft size={18} /> Voltar aos dentistas</button>
      <header className="links-dentist-header">
        <div>
          <span className="eyebrow">DENTISTA SELECIONADO</span>
          <h1 ref={headingRef} tabIndex={-1}>{dentist.fullName}</h1>
          <p className="links-dentist-meta">{formatCro(dentist)}</p>
          <p className="links-dentist-meta">
            <strong>{totalActive}</strong> {linkCountLabel(totalActive)} · Cadastro {dentist.isActive ? 'ativo' : 'inativo'}
          </p>
        </div>
        <Button onClick={onGrant} disabled={!dentist.canReceiveLinks || items === null}>
          <UserPlus size={18} /> Vincular paciente
        </Button>
      </header>
      {grantBlockedReason && <p className="links-hint">{grantBlockedReason}</p>}

      <div className="links-notice-region" aria-live="polite" aria-atomic="true">
        {notice && (
          <p className={`links-notice ${notice.tone}`}>
            {notice.tone === 'success' ? <Check size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
            <span>{notice.message}</span>
          </p>
        )}
      </div>

      {showSearch && (
        <SearchBox
          id="links-patient-search"
          label="Pesquisar pacientes vinculados"
          placeholder="Buscar por nome ou número do prontuário"
          value={search}
          onChange={onSearch}
          inputRef={searchRef}
        />
      )}
      {renderBody()}
      <p className="links-note">O vínculo permite acesso clínico ao dentista. A administração vê somente estes dados cadastrais.</p>
    </>
  )
}
