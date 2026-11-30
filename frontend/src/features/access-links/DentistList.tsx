import { useRef } from 'react'
import type { Ref } from 'react'
import { Button } from '../../components/ui'
import type { RemoteList } from './accessLinksReducer'
import { SearchBox, StateCard, linkCountLabel } from './LinksShared'
import { formatCro } from './types'
import type { DentistSummary } from './types'

// Telas 02 a 07: lista de dentistas da clínica, pesquisa, carregamento, erro e vazios.
export function DentistList({
  search,
  list,
  headingRef,
  onSearch,
  onSelect,
  onRetry,
  onBackToDashboard,
}: {
  search: string
  list: RemoteList<DentistSummary[]>
  headingRef: Ref<HTMLHeadingElement>
  onSearch: (search: string) => void
  onSelect: (dentist: DentistSummary) => void
  onRetry: () => void
  onBackToDashboard: () => void
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const hasSearch = search.trim() !== ''
  const dentists = list.data
  const waiting = list.status === 'loading' && (!dentists || dentists.length === 0)
  // A pesquisa só some no carregamento inicial, no erro sem pesquisa e na clínica sem dentistas.
  const showSearch = hasSearch || (dentists !== null && !(list.status === 'ready' && dentists.length === 0))

  function clearSearch() {
    onSearch('')
    searchRef.current?.focus()
  }

  function renderBody() {
    if (list.status === 'error' && list.error) {
      return (
        <StateCard
          tone="error"
          title="Não foi possível carregar os dentistas"
          message={list.error.message}
          action={<Button onClick={onRetry}>Tentar novamente</Button>}
        />
      )
    }
    if (!dentists || waiting || list.status === 'idle') {
      return <StateCard title="Carregando dentistas…" message="Aguarde um instante. A lista aparecerá após o carregamento." />
    }
    if (dentists.length === 0) {
      return hasSearch
        ? (
          <StateCard
            title="Nenhum dentista encontrado"
            message="Confira o nome ou o CRO e tente outra pesquisa."
            action={<Button variant="secondary" onClick={clearSearch}>Limpar pesquisa</Button>}
          />
        )
        : (
          <StateCard
            title="Nenhum dentista cadastrado"
            message="Não há dentistas nesta clínica para exibir nesta seção."
            action={<Button variant="secondary" onClick={onBackToDashboard}>Voltar ao Dashboard</Button>}
          />
        )
    }
    return (
      <>
        <ul className="links-list" aria-label="Dentistas da clínica" aria-busy={list.status === 'loading' || undefined}>
          {dentists.map((dentist) => (
            <li key={dentist.id} className="links-row">
              <div className="links-row-main">
                <strong>{dentist.fullName}</strong>
                <small>{formatCro(dentist)}</small>
              </div>
              <div className="links-row-count">
                <strong>{dentist.activeLinkCount}</strong>
                <small>{linkCountLabel(dentist.activeLinkCount)}</small>
              </div>
              <span className={`links-status ${dentist.isActive ? 'active' : 'inactive'}`}>
                {dentist.isActive ? 'Ativo' : 'Inativo'}
              </span>
              <Button variant="secondary" onClick={() => onSelect(dentist)} ariaLabel={`Ver pacientes de ${dentist.fullName}`}>
                Ver pacientes
              </Button>
            </li>
          ))}
        </ul>
        <p className="links-note">Um paciente pode estar vinculado a vários dentistas.</p>
      </>
    )
  }

  return (
    <>
      <header className="page-header links-page-header">
        <span className="eyebrow">ADMINISTRAÇÃO</span>
        <h1 ref={headingRef} tabIndex={-1}>Vínculos de pacientes</h1>
        <p>Selecione um dentista da sua clínica para gerenciar seus acessos.</p>
      </header>
      {showSearch && (
        <SearchBox
          id="links-dentist-search"
          label="Pesquisar dentistas"
          placeholder="Buscar por nome ou CRO"
          value={search}
          onChange={onSearch}
          inputRef={searchRef}
        />
      )}
      {renderBody()}
    </>
  )
}
