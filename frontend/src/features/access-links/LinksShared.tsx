import { Search } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import { formatCro } from './types'
import type { DentistSummary } from './types'

export function SearchBox({
  id,
  label,
  value,
  placeholder,
  onChange,
  disabled = false,
  inputRef,
}: {
  id: string
  label: string
  value: string
  placeholder: string
  onChange: (value: string) => void
  disabled?: boolean
  inputRef?: Ref<HTMLInputElement>
}) {
  return (
    <div className="links-search">
      <label htmlFor={id}>{label}</label>
      <div className="search-field">
        <Search size={19} aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          type="search"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  )
}

// Cartão para carregamento, erro e vazio. Erros são anunciados como alerta.
export function StateCard({
  title,
  message,
  action,
  tone = 'neutral',
}: {
  title: string
  message: string
  action?: ReactNode
  tone?: 'neutral' | 'error'
}) {
  return (
    <section className={`panel links-state ${tone}`}>
      <div role={tone === 'error' ? 'alert' : undefined}>
        <h2>{title}</h2>
        <p>{message}</p>
      </div>
      {action}
    </section>
  )
}

// Identificação inequívoca do alvo da operação: dentista (com CRO) e paciente (com prontuário manual).
export function LinkTargets({
  dentist,
  patient,
}: {
  dentist: DentistSummary
  patient?: { fullName: string; medicalRecordNumber: string } | null
}) {
  return (
    <dl className="links-targets">
      <div>
        <dt>Dentista selecionado</dt>
        <dd><strong>{dentist.fullName}</strong><small>{formatCro(dentist)}</small></dd>
      </div>
      {patient && (
        <div>
          <dt>Paciente</dt>
          <dd><strong>{patient.fullName}</strong><small>Prontuário {patient.medicalRecordNumber}</small></dd>
        </div>
      )}
    </dl>
  )
}

export function linkCountLabel(count: number): string {
  return count === 1 ? 'paciente com vínculo ativo' : 'pacientes com vínculo ativo'
}
