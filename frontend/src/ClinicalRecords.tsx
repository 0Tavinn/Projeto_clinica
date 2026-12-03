import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ApiError,
  authApi,
  clinicalAccessStorageService,
  clinicalRecordsApi,
  getErrorMessage,
} from './api'
import type {
  ClinicalAttachment,
  ClinicalEvolution,
  MedicalRecord,
  Patient,
} from './api'
import './clinical-records.css'

type Gate = 'checking' | 'setup' | 'unlock' | 'reset' | 'records'

type EvolutionForm = {
  description: string
  procedure_performed: string
  notes: string
  duration_minutes: string
}

const EMPTY_FORM: EvolutionForm = {
  description: '',
  procedure_performed: '',
  notes: '',
  duration_minutes: '',
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function formatFileSize(size: number) {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export default function ClinicalRecords() {
  const [gate, setGate] = useState<Gate>('checking')
  const [patients, setPatients] = useState<Patient[]>([])
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  const [record, setRecord] = useState<MedicalRecord | null>(null)
  const [evolutions, setEvolutions] = useState<ClinicalEvolution[]>([])
  const [attachments, setAttachments] = useState<ClinicalAttachment[]>([])
  const [loadingRecord, setLoadingRecord] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [accountPassword, setAccountPassword] = useState('')
  const [clinicalPassword, setClinicalPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [editingEvolution, setEditingEvolution] = useState<number | null>(null)
  const [evolutionForm, setEvolutionForm] = useState<EvolutionForm>(EMPTY_FORM)

  useEffect(() => {
    let active = true

    async function initialize() {
      if (clinicalAccessStorageService.getToken()) {
        try {
          const accessiblePatients = await clinicalRecordsApi.accessiblePatients()
          if (!active) return
          setPatients(accessiblePatients)
          setGate('records')
          return
        } catch (requestError) {
          clinicalAccessStorageService.clear()
          if (!active) return
          if (!(requestError instanceof ApiError) || requestError.status !== 401) {
            setError(getErrorMessage(requestError))
          }
        }
      }

      try {
        const status = await authApi.clinicalAccessStatus()
        if (active) setGate(status.password_configured ? 'unlock' : 'setup')
      } catch (requestError) {
        if (active) {
          setError(getErrorMessage(requestError))
          setGate('unlock')
        }
      }
    }

    void initialize()
    return () => {
      active = false
    }
  }, [])

  async function loadAccessiblePatients() {
    const accessiblePatients = await clinicalRecordsApi.accessiblePatients()
    setPatients(accessiblePatients)
    setSelectedPatient(null)
    setRecord(null)
    setEvolutions([])
    setGate('records')
  }

  async function unlock(password: string) {
    await authApi.unlockClinicalRecords(password)
    await loadAccessiblePatients()
  }

  async function submitAccessForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (gate === 'setup' || gate === 'reset') {
        if (clinicalPassword.length < 12) {
          throw new Error('A senha clínica deve ter pelo menos 12 caracteres.')
        }
        if (clinicalPassword !== passwordConfirmation) {
          throw new Error('A confirmação da senha clínica não confere.')
        }
        if (clinicalPassword === accountPassword) {
          throw new Error('Use uma senha clínica diferente da senha da conta.')
        }
        await authApi.setClinicalAccessPassword({
          account_password: accountPassword,
          clinical_password: clinicalPassword,
        })
        await unlock(clinicalPassword)
      } else {
        await unlock(clinicalPassword)
      }
      setAccountPassword('')
      setClinicalPassword('')
      setPasswordConfirmation('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSubmitting(false)
    }
  }

  async function openPatient(patient: Patient) {
    setSelectedPatient(patient)
    setRecord(null)
    setEvolutions([])
    setAttachments([])
    setLoadingRecord(true)
    setError('')
    try {
      const patientRecord = await clinicalRecordsApi.getRecord(patient.id)
      const [patientEvolutions, patientAttachments] = await Promise.all([
        clinicalRecordsApi.listEvolutions(patient.id),
        clinicalRecordsApi.listAttachments(patient.id),
      ])
      setRecord(patientRecord)
      setEvolutions(patientEvolutions)
      setAttachments(patientAttachments)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      if (requestError instanceof ApiError && requestError.status === 401) {
        setGate('unlock')
        setSelectedPatient(null)
      }
    } finally {
      setLoadingRecord(false)
    }
  }

  async function uploadAttachment(file: File) {
    if (!selectedPatient) return
    if (file.size > 10 * 1024 * 1024) {
      setError('O arquivo excede o limite de 10 MB.')
      return
    }

    setUploadingFile(true)
    setError('')
    try {
      const attachment = await clinicalRecordsApi.uploadAttachment(
        selectedPatient.id,
        file,
      )
      setAttachments((current) => [
        attachment,
        ...current,
      ].sort((first, second) => (
        new Date(second.created_at).getTime() - new Date(first.created_at).getTime()
      )))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      if (requestError instanceof ApiError && requestError.status === 401) {
        setGate('unlock')
      }
    } finally {
      setUploadingFile(false)
    }
  }

  async function downloadAttachment(attachment: ClinicalAttachment) {
    if (!selectedPatient) return
    setError('')
    try {
      const blob = await clinicalRecordsApi.downloadAttachment(
        selectedPatient.id,
        attachment.id,
      )
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = attachment.original_filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      if (requestError instanceof ApiError && requestError.status === 401) {
        setGate('unlock')
      }
    }
  }

  function editEvolution(evolution: ClinicalEvolution) {
    setEditingEvolution(evolution.id)
    setEvolutionForm({
      description: evolution.description,
      procedure_performed: evolution.procedure_performed ?? '',
      notes: evolution.notes ?? '',
      duration_minutes: evolution.duration_minutes === null ? '' : String(evolution.duration_minutes),
    })
  }

  async function saveEvolution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedPatient || !evolutionForm.description.trim()) {
      setError('Informe a descrição da evolução.')
      return
    }

    const durationMinutes = evolutionForm.duration_minutes.trim() === ''
      ? null
      : Number(evolutionForm.duration_minutes)
    if (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes <= 0)) {
      setError('Informe a duração real em minutos como um número inteiro positivo.')
      return
    }

    setSubmitting(true)
    setError('')
    try {
      const payload = {
        description: evolutionForm.description.trim(),
        procedure_performed: evolutionForm.procedure_performed.trim() || null,
        notes: evolutionForm.notes.trim() || null,
        duration_minutes: durationMinutes,
      }
      if (editingEvolution === null) {
        await clinicalRecordsApi.createEvolution({
          patient_id: selectedPatient.id,
          ...payload,
        })
      } else {
        await clinicalRecordsApi.updateDraft(editingEvolution, payload)
      }
      setEditingEvolution(null)
      setEvolutionForm(EMPTY_FORM)
      const [updatedRecord, updatedEvolutions] = await Promise.all([
        clinicalRecordsApi.getRecord(selectedPatient.id),
        clinicalRecordsApi.listEvolutions(selectedPatient.id),
      ])
      setRecord(updatedRecord)
      setEvolutions(updatedEvolutions)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSubmitting(false)
    }
  }

  async function finalizeEvolution(evolutionId: number) {
    if (!window.confirm('Finalizar esta evolução? Depois de finalizada, ela não poderá ser editada.')) {
      return
    }
    setError('')
    try {
      await clinicalRecordsApi.finalizeEvolution(evolutionId)
      if (selectedPatient) {
        setEvolutions(await clinicalRecordsApi.listEvolutions(selectedPatient.id))
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    }
  }

  if (gate === 'checking') {
    return <section className="panel clinical-access"><p>Verificando acesso clínico…</p></section>
  }

  if (gate === 'setup' || gate === 'unlock' || gate === 'reset') {
    const isSetup = gate === 'setup' || gate === 'reset'
    return (
      <>
        <PageHeader
          title={gate === 'reset' ? 'Redefinir senha clínica' : 'Acesso aos prontuários'}
          subtitle="A senha clínica é individual e exigida uma vez por sessão."
        />
        <section className="panel clinical-access">
          <h2>{isSetup ? 'Configure sua senha clínica' : 'Desbloqueie seus prontuários'}</h2>
          <p>
            {isSetup
              ? 'Confirme sua senha da conta e crie uma senha clínica diferente, com pelo menos 12 caracteres.'
              : 'Digite sua senha clínica para liberar o acesso durante esta sessão do navegador.'}
          </p>
          <form onSubmit={submitAccessForm} className="clinical-access-form">
            {isSetup && (
              <>
                <label>
                  Senha da conta
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={accountPassword}
                    onChange={(event) => setAccountPassword(event.target.value)}
                    required
                  />
                </label>
                <label>
                  Nova senha clínica
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={clinicalPassword}
                    onChange={(event) => setClinicalPassword(event.target.value)}
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </label>
                <label>
                  Confirme a senha clínica
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passwordConfirmation}
                    onChange={(event) => setPasswordConfirmation(event.target.value)}
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </label>
              </>
            )}
            {!isSetup && (
              <label>
                Senha clínica
                <input
                  type="password"
                  autoComplete="current-password"
                  value={clinicalPassword}
                  onChange={(event) => setClinicalPassword(event.target.value)}
                  maxLength={128}
                  required
                  autoFocus
                />
              </label>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button primary" type="submit" disabled={submitting}>
              {submitting ? 'Validando…' : isSetup ? 'Salvar e acessar prontuários' : 'Desbloquear'}
            </button>
          </form>
          {gate === 'unlock' && (
            <button
              className="clinical-text-button"
              onClick={() => {
                setError('')
                setGate('reset')
              }}
            >
              Esqueci ou quero trocar minha senha clínica
            </button>
          )}
          {gate === 'reset' && (
            <button
              className="clinical-text-button"
              onClick={() => {
                setError('')
                setAccountPassword('')
                setClinicalPassword('')
                setPasswordConfirmation('')
                setGate('unlock')
              }}
            >
              Voltar para desbloquear
            </button>
          )}
        </section>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Prontuários"
        subtitle="Acesso clínico restrito aos pacientes vinculados ao seu atendimento."
      />
      {error && <p className="form-error clinical-feedback" role="alert">{error}</p>}
      <div className="clinical-record-layout">
        <section className="panel clinical-patient-list">
          <div className="panel-heading">
            <div><span className="eyebrow">SEUS ATENDIMENTOS</span><h2>Pacientes</h2></div>
            <span className="clinical-count">{patients.length}</span>
          </div>
          {patients.length === 0 && (
            <p className="empty-state">
              Nenhum paciente vinculado. O vínculo clínico é criado por uma consulta associada ao seu perfil.
            </p>
          )}
          {patients.map((patient) => (
            <button
              className={`clinical-patient-option ${selectedPatient?.id === patient.id ? 'selected' : ''}`}
              key={patient.id}
              onClick={() => void openPatient(patient)}
            >
              <span className="clinical-patient-avatar">
                {patient.full_name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase()}
              </span>
              <span><b>{patient.full_name}</b><small>Prontuário nº {patient.medical_record_number}</small></span>
            </button>
          ))}
        </section>

        <section className="clinical-record-content">
          {!selectedPatient && (
            <div className="panel clinical-empty-selection">
              <h2>Selecione um paciente</h2>
              <p>O prontuário e as evoluções clínicas serão exibidos aqui.</p>
            </div>
          )}
          {selectedPatient && (
            <>
              <section className="patient-hero panel clinical-patient-hero">
                <div>
                  <span className="eyebrow">PRONTUÁRIO Nº {selectedPatient.medical_record_number}</span>
                  <h1>{selectedPatient.full_name}</h1>
                  <p>{selectedPatient.phone ?? 'Sem telefone'} · {selectedPatient.email ?? 'Sem e-mail'}</p>
                </div>
                {record && <span className="role-pill green">Prontuário ativo</span>}
              </section>
              {loadingRecord && <section className="panel"><p>Carregando prontuário…</p></section>}
              {record && (
                <>
                  {record.general_notes && (
                    <section className="panel clinical-general-notes">
                      <span className="eyebrow">OBSERVAÇÕES GERAIS</span>
                      <p>{record.general_notes}</p>
                    </section>
                  )}
                  <section className="panel clinical-attachments">
                    <div className="panel-heading">
                      <div>
                        <span className="eyebrow">ARQUIVOS DO PACIENTE</span>
                        <h2>Anexos do prontuário</h2>
                      </div>
                      <label className="button secondary attachment-upload">
                        {uploadingFile ? 'Enviando…' : 'Enviar arquivo'}
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.docx,.dcm"
                          disabled={uploadingFile}
                          onChange={(event) => {
                            const file = event.target.files?.[0]
                            event.target.value = ''
                            if (file) void uploadAttachment(file)
                          }}
                        />
                      </label>
                    </div>
                    <p className="attachment-help">
                      PDF, JPG/JPEG, DOCX ou DICOM · máximo 10 MB por arquivo.
                    </p>
                    {attachments.length === 0 && (
                      <p className="empty-state">Nenhum arquivo anexado a este prontuário.</p>
                    )}
                    {attachments.length > 0 && (
                      <ul className="clinical-attachment-list">
                        {attachments.map((attachment) => (
                          <li key={attachment.id}>
                            <span className="clinical-attachment-icon">ARQ</span>
                            <span className="clinical-attachment-info">
                              <b>{attachment.original_filename}</b>
                              <small>{formatFileSize(attachment.size_bytes)} · {formatDate(attachment.created_at)}</small>
                            </span>
                            <button
                              className="clinical-attachment-download"
                              onClick={() => void downloadAttachment(attachment)}
                              aria-label={`Baixar ${attachment.original_filename}`}
                            >
                              Baixar
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  <div className="clinical-record-columns">
                    <section className="panel clinical-evolutions">
                      <div className="panel-heading">
                        <div><span className="eyebrow">HISTÓRICO</span><h2>Evoluções clínicas</h2></div>
                      </div>
                      {evolutions.length === 0 && (
                        <p className="empty-state">Ainda não há evoluções para este paciente.</p>
                      )}
                      <div className="clinical-timeline">
                        {evolutions.map((evolution) => (
                          <article className="clinical-evolution" key={evolution.id}>
                            <div className="clinical-evolution-heading">
                              <div>
                                <span className={`role-pill ${evolution.status === 'FINALIZED' ? 'green' : 'amber'}`}>
                                  {evolution.status === 'FINALIZED' ? 'Finalizada' : 'Rascunho'}
                                </span>
                                <small>{formatDate(evolution.recorded_at)}</small>
                              </div>
                              <small>{evolution.dentist.full_name}</small>
                            </div>
                            <h3>{evolution.description}</h3>
                            {evolution.procedure_performed && <p><b>Procedimento:</b> {evolution.procedure_performed}</p>}
                            {evolution.notes && <p><b>Observações:</b> {evolution.notes}</p>}
                            {evolution.duration_minutes !== null && (
                              <p><b>Tempo real da consulta:</b> {evolution.duration_minutes} minutos</p>
                            )}
                            {evolution.status === 'DRAFT' && (
                              <div className="clinical-evolution-actions">
                                <button onClick={() => editEvolution(evolution)}>Editar rascunho</button>
                                <button onClick={() => void finalizeEvolution(evolution.id)}>Finalizar</button>
                              </div>
                            )}
                          </article>
                        ))}
                      </div>
                    </section>

                    <section className="panel clinical-evolution-form-panel">
                      <span className="eyebrow">{editingEvolution ? 'EDITAR RASCUNHO' : 'NOVO REGISTRO'}</span>
                      <h2>{editingEvolution ? 'Atualizar evolução' : 'Nova evolução'}</h2>
                      <form className="clinical-evolution-form" onSubmit={saveEvolution}>
                        <label>
                          Descrição clínica
                          <textarea
                            value={evolutionForm.description}
                            onChange={(event) => setEvolutionForm((form) => ({ ...form, description: event.target.value }))}
                            rows={5}
                            maxLength={10000}
                            required
                          />
                        </label>
                        <label>
                          Procedimento realizado
                          <textarea
                            value={evolutionForm.procedure_performed}
                            onChange={(event) => setEvolutionForm((form) => ({ ...form, procedure_performed: event.target.value }))}
                            rows={3}
                            maxLength={10000}
                          />
                        </label>
                        <label>
                          Tempo real da consulta (minutos)
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={evolutionForm.duration_minutes}
                            onChange={(event) => setEvolutionForm((form) => ({ ...form, duration_minutes: event.target.value }))}
                          />
                        </label>
                        <label>
                          Observações
                          <textarea
                            value={evolutionForm.notes}
                            onChange={(event) => setEvolutionForm((form) => ({ ...form, notes: event.target.value }))}
                            rows={3}
                            maxLength={10000}
                          />
                        </label>
                        <button className="button primary" type="submit" disabled={submitting}>
                          {submitting ? 'Salvando…' : editingEvolution ? 'Salvar rascunho' : 'Salvar como rascunho'}
                        </button>
                        {editingEvolution !== null && (
                          <button
                            className="button secondary"
                            type="button"
                            onClick={() => {
                              setEditingEvolution(null)
                              setEvolutionForm(EMPTY_FORM)
                            }}
                          >
                            Cancelar edição
                          </button>
                        )}
                      </form>
                    </section>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </>
  )
}

function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </header>
  )
}
