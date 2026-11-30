import { AccessLinkError } from './adapter'
import type { AccessLinksAdapter } from './adapter'
import { byName, matchesSearch } from './search'
import { eligibilityFor } from './types'
import type { DentistSummary, GrantMode, LinkedPatient, PatientOption } from './types'

// Adaptador da API lumina_odonto. Contrato: lumina_odonto/docs/frontend/administrative-links.md
// (branch fix/prontuario-correcoes-qa, conferido em 28/11/2026 contra app/crud.py e app/main.py).
//
// Rotas usadas, todas com access_token de ADMINISTRATOR:
//   GET  /dentists          limit/offset, array, inclui inativos
//   GET  /dentists/{id}     cadastro do dentista
//   GET  /patients          limit/offset, array, só pacientes ativos
//   GET  /access-links      dentist_id, limit/offset, array com ACTIVE e REVOKED + nomes e flags
//   POST /admin/access      {patient_id, dentist_id, action: GRANTED|REVOKED|REACTIVATED} -> {link_id, action}
//
// Limites do contrato atual: sem `q`, sem total e sem contagem por dentista. Por isso as listas são lidas
// página a página até o fim e filtradas aqui. Ver README, "Limitações".

export type AccessLinksHttpConfig = {
  // Base que já inclui /api/v1, ex.: http://localhost:18100/api/v1
  baseUrl: string
  // access_token da sessão da API de prontuário (src/clinicalApi). Nunca o clinical_token nem o token legado.
  // null = sem sessão (ou sessão trocada): nenhuma requisição é enviada.
  getAccessToken: () => string | null
  // 401: a sessão terminou; o portão volta ao login. 403: o perfil mudou; o portão confere /auth/me.
  onUnauthorized?: () => void
  onForbidden?: () => void
  fetchImpl?: typeof fetch
  timeoutMs?: number
  cacheTtlMs?: number
  now?: () => number
}

const PAGE_LIMIT = 100 // máximo aceito pela API
const MAX_PAGES = 50 // teto de 5.000 registros por lista
const DEFAULT_TIMEOUT_MS = 15_000
// Evita reler todas as páginas a cada tecla da pesquisa. Toda escrita limpa o cache.
const DEFAULT_CACHE_TTL_MS = 10_000

const UNKNOWN_OUTCOME_MESSAGE = 'Não foi possível confirmar se a operação foi concluída. Atualize a lista antes de tentar novamente.'

type LinkStatus = 'ACTIVE' | 'REVOKED'

// Projeções mínimas mantidas em memória: CPF, contatos e endereço de /patients são descartados aqui.
type DentistRow = Omit<DentistSummary, 'activeLinkCount' | 'canReceiveLinks'>
type PatientRow = { id: number; fullName: string; medicalRecordNumber: string }
type LinkRow = {
  id: number
  patientId: number
  dentistId: number
  status: LinkStatus
  patientFullName: string
  patientMedicalRecordNumber: string
  patientActive: boolean
}

type Failure =
  | { type: 'http'; status: number }
  | { type: 'network' }
  | { type: 'timeout' }
  | { type: 'invalid_body' }
  | { type: 'too_many_pages' }

class TransportError extends Error {
  readonly failure: Failure

  constructor(failure: Failure) {
    super(failure.type)
    this.name = 'TransportError'
    this.failure = failure
  }
}

type JsonRecord = Record<string, unknown>

function invalidBody(): TransportError {
  return new TransportError({ type: 'invalid_body' })
}

function asRecord(value: unknown): JsonRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalidBody()
  return value as JsonRecord
}

function id(row: JsonRecord, key: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isInteger(value)) throw invalidBody()
  return value
}

function flag(row: JsonRecord, key: string): boolean {
  const value = row[key]
  if (typeof value !== 'boolean') throw invalidBody()
  return value
}

// Texto exibido: null vira vazio; qualquer outro tipo indica contrato diferente do esperado.
function text(row: JsonRecord, key: string): string {
  const value = row[key]
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string') throw invalidBody()
  return value
}

function toDentistRow(row: JsonRecord): DentistRow {
  return {
    id: id(row, 'id'),
    userId: id(row, 'user_id'),
    fullName: text(row, 'full_name'),
    croNumber: text(row, 'cro_number'),
    croState: text(row, 'cro_state'),
    isActive: flag(row, 'is_active'),
  }
}

function toPatientRow(row: JsonRecord): PatientRow {
  return {
    id: id(row, 'id'),
    fullName: text(row, 'full_name'),
    medicalRecordNumber: text(row, 'medical_record_number'),
  }
}

function toLinkRow(row: JsonRecord): LinkRow {
  const status = row.status
  if (status !== 'ACTIVE' && status !== 'REVOKED') throw invalidBody()
  return {
    id: id(row, 'id'),
    patientId: id(row, 'patient_id'),
    dentistId: id(row, 'dentist_id'),
    status,
    patientFullName: text(row, 'patient_full_name'),
    patientMedicalRecordNumber: text(row, 'patient_medical_record_number'),
    patientActive: flag(row, 'patient_is_active'),
  }
}

function toLinkedPatient(link: LinkRow): LinkedPatient {
  return {
    linkId: link.id,
    patientId: link.patientId,
    fullName: link.patientFullName,
    medicalRecordNumber: link.patientMedicalRecordNumber,
    patientActive: link.patientActive,
  }
}

function readError(error: unknown, fallback: string): AccessLinkError {
  if (error instanceof AccessLinkError) return error
  if (!(error instanceof TransportError)) return new AccessLinkError('confirmed_failure', fallback)
  const { failure } = error
  switch (failure.type) {
    case 'network':
      return new AccessLinkError('confirmed_failure', 'Não foi possível conectar à API de vínculos. Verifique se o serviço está disponível.')
    case 'timeout':
      return new AccessLinkError('confirmed_failure', 'A API de vínculos demorou demais para responder. Tente novamente.')
    case 'invalid_body':
      return new AccessLinkError('confirmed_failure', 'A API de vínculos respondeu em um formato inesperado. Nenhum dado foi exibido.')
    case 'too_many_pages':
      return new AccessLinkError(
        'confirmed_failure',
        `A lista passa de ${PAGE_LIMIT * MAX_PAGES} registros e o painel não consegue lê-la por completo sem pesquisa no servidor.`,
      )
    case 'http':
      if (failure.status === 401) {
        return new AccessLinkError('confirmed_failure', 'Sua sessão na API de prontuário terminou. Entre novamente com uma conta de administrador.')
      }
      if (failure.status === 403) {
        return new AccessLinkError('confirmed_failure', 'Seu perfil não tem permissão para gerenciar vínculos de pacientes.')
      }
      return new AccessLinkError('confirmed_failure', fallback)
  }
}

// Escrita: só afirma "nada foi alterado" quando o servidor recusou antes de gravar.
function writeError(error: unknown, operation: 'grant' | 'revoke'): AccessLinkError {
  if (!(error instanceof TransportError) || error.failure.type !== 'http') {
    return new AccessLinkError('unknown_outcome', UNKNOWN_OUTCOME_MESSAGE)
  }
  const { status } = error.failure
  if (status === 401) {
    return new AccessLinkError('confirmed_failure', 'Sua sessão na API de prontuário terminou. Nada foi alterado. Entre novamente e tente outra vez.')
  }
  // Repetir daria o mesmo 403: sem "Tentar novamente", só atualizar (o guia pede para não repetir a escrita).
  if (status === 403) {
    return new AccessLinkError('conflict', 'Seu perfil não tem permissão para alterar vínculos. Nada foi alterado.')
  }
  if (status === 409) {
    return new AccessLinkError('conflict', operation === 'revoke'
      ? 'Este vínculo não está mais ativo. Nada foi alterado. Atualize a lista para ver o estado atual.'
      : 'O vínculo deste paciente mudou desde que a lista foi carregada. Nada foi alterado. Atualize a lista e decida novamente.')
  }
  if (status === 404) {
    return new AccessLinkError('conflict', 'O paciente não está mais disponível como cadastro ativo desta clínica. Nada foi alterado. Atualize a lista.')
  }
  if (status === 422) {
    return new AccessLinkError('conflict', 'A API recusou a operação para este dentista ou paciente (cadastro inativo ou incompatível). Nada foi alterado. Atualize a lista.')
  }
  if (status >= 500) return new AccessLinkError('unknown_outcome', UNKNOWN_OUTCOME_MESSAGE)
  return new AccessLinkError('confirmed_failure', 'A API recusou a operação. Nada foi alterado.')
}

function dedupeById<T extends { id: number }>(rows: T[]): T[] {
  return [...new Map(rows.map((row) => [row.id, row])).values()]
}

export function createHttpAccessLinksAdapter(config: AccessLinksHttpConfig): AccessLinksAdapter {
  const baseUrl = config.baseUrl.replace(/\/$/, '')
  const fetchImpl = config.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init))
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const cacheTtlMs = config.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
  const now = config.now ?? (() => Date.now())
  const cache = new Map<string, { at: number; value: Promise<unknown> }>()

  // Avisa a sessão uma vez por operação, não por requisição: as listas leem várias rotas em paralelo
  // e, sem isso, um único 403 conferiria /auth/me duas ou três vezes.
  function notifySession(error: unknown) {
    if (!(error instanceof TransportError) || error.failure.type !== 'http') return
    if (error.failure.status === 401) config.onUnauthorized?.()
    if (error.failure.status === 403) config.onForbidden?.()
  }

  async function request(path: string, options: { method?: 'GET' | 'POST'; body?: unknown; parse?: boolean } = {}): Promise<unknown> {
    const { method = 'GET', body, parse = true } = options
    const token = config.getAccessToken()
    // Sem sessão (ou de uma sessão já trocada): não envia nada ao servidor.
    if (!token) throw new TransportError({ type: 'http', status: 401 })
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
    try {
      let response: Response
      try {
        response = await fetchImpl(`${baseUrl}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        })
      } catch {
        throw new TransportError({ type: timedOut ? 'timeout' : 'network' })
      }
      // O corpo de erro (`detail` texto ou array) não é exibido: as mensagens da tela são próprias.
      if (!response.ok) throw new TransportError({ type: 'http', status: response.status })
      if (!parse) return null
      try {
        return await response.json()
      } catch {
        throw new TransportError({ type: timedOut ? 'timeout' : 'invalid_body' })
      }
    } finally {
      clearTimeout(timer)
    }
  }

  async function fetchAll<T extends { id: number }>(
    path: string,
    filters: Record<string, number>,
    map: (row: JsonRecord) => T,
  ): Promise<T[]> {
    const rows: T[] = []
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const query = new URLSearchParams()
      Object.entries(filters).forEach(([key, value]) => query.set(key, String(value)))
      query.set('limit', String(PAGE_LIMIT))
      query.set('offset', String(page * PAGE_LIMIT))
      const body = await request(`${path}?${query.toString()}`)
      if (!Array.isArray(body)) throw invalidBody()
      body.forEach((row) => rows.push(map(asRecord(row))))
      // Página menor que o limite indica o fim nesta leitura (sem snapshot estável entre páginas).
      if (body.length < PAGE_LIMIT) return dedupeById(rows)
    }
    throw new TransportError({ type: 'too_many_pages' })
  }

  function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key)
    if (hit && now() - hit.at < cacheTtlMs) return hit.value as Promise<T>
    const value = load()
    cache.set(key, { at: now(), value })
    // Falhas não ficam guardadas: "Tentar novamente" sempre consulta a API.
    value.catch(() => {
      if (cache.get(key)?.value === value) cache.delete(key)
    })
    return value
  }

  const loadDentists = () => cached('dentists', () => fetchAll('/dentists', {}, toDentistRow))
  const loadDentist = (dentistId: number) => cached(`dentist:${dentistId}`, async () => (
    toDentistRow(asRecord(await request(`/dentists/${dentistId}`)))
  ))
  const loadPatients = () => cached('patients', () => fetchAll('/patients', {}, toPatientRow))
  const loadAllLinks = () => cached('links:all', () => fetchAll('/access-links', {}, toLinkRow))
  const loadDentistLinks = (dentistId: number) => cached(`links:${dentistId}`, async () => (
    (await fetchAll('/access-links', { dentist_id: dentistId }, toLinkRow)).filter((link) => link.dentistId === dentistId)
  ))

  async function postAccess(patientId: number, dentistId: number, action: 'GRANTED' | 'REVOKED' | 'REACTIVATED') {
    try {
      // O retorno ({link_id, action}) não traz estado; a tela reconsulta /access-links após o sucesso.
      await request('/admin/access', {
        method: 'POST',
        body: { patient_id: patientId, dentist_id: dentistId, action },
        parse: false,
      })
    } finally {
      // Qualquer tentativa de escrita (inclusive falha ou resultado desconhecido) invalida as leituras.
      cache.clear()
    }
  }

  return {
    mode: 'api',

    async listDentists({ search }) {
      try {
        const [dentists, links] = await Promise.all([loadDentists(), loadAllLinks()])
        // Sem contagem pronta na API: soma os vínculos ACTIVE de toda a clínica por dentista.
        const counts = new Map<number, number>()
        links.forEach((link) => {
          if (link.status === 'ACTIVE') counts.set(link.dentistId, (counts.get(link.dentistId) ?? 0) + 1)
        })
        return dentists
          .filter((dentist) => matchesSearch(search, dentist.fullName, dentist.croNumber, `${dentist.croState} ${dentist.croNumber}`))
          .sort(byName)
          .map((dentist) => ({ ...dentist, canReceiveLinks: dentist.isActive, activeLinkCount: counts.get(dentist.id) ?? 0 }))
      } catch (error) {
        notifySession(error)
        throw readError(error, 'Não foi possível carregar os dentistas.')
      }
    },

    async listActiveLinks(dentistId, { search }) {
      try {
        // A lista traz ACTIVE e REVOKED: só os ativos aparecem; os revogados continuam no servidor.
        const active = (await loadDentistLinks(dentistId)).filter((link) => link.status === 'ACTIVE')
        const items = active
          .map(toLinkedPatient)
          .filter((patient) => matchesSearch(search, patient.fullName, patient.medicalRecordNumber))
          .sort(byName)
        return { items, totalActive: active.length }
      } catch (error) {
        notifySession(error)
        throw readError(error, 'Não foi possível carregar os vínculos.')
      }
    },

    async searchPatientOptions(dentistId, { search }) {
      try {
        const [patients, links, dentist] = await Promise.all([
          loadPatients(),
          loadDentistLinks(dentistId),
          loadDentist(dentistId),
        ])
        const linkByPatient = new Map(links.map((link) => [link.patientId, link]))
        const activePatientIds = new Set(patients.map((patient) => patient.id))
        const options: PatientOption[] = patients.map((patient) => ({
          patientId: patient.id,
          fullName: patient.fullName,
          medicalRecordNumber: patient.medicalRecordNumber,
          patientActive: true,
          eligibility: eligibilityFor(linkByPatient.get(patient.id)?.status ?? null, true, dentist.isActive),
        }))
        // /patients não traz inativos; os que têm vínculo com este dentista aparecem pelos dados do vínculo,
        // sempre sem concessão (o servidor exige participantes ativos).
        linkByPatient.forEach((link) => {
          if (activePatientIds.has(link.patientId)) return
          options.push({
            patientId: link.patientId,
            fullName: link.patientFullName,
            medicalRecordNumber: link.patientMedicalRecordNumber,
            patientActive: link.patientActive,
            eligibility: link.status === 'ACTIVE' ? 'already_linked' : 'unavailable',
          })
        })
        return options
          .filter((option) => matchesSearch(search, option.fullName, option.medicalRecordNumber))
          .sort(byName)
      } catch (error) {
        notifySession(error)
        throw readError(error, 'Não foi possível carregar os pacientes.')
      }
    },

    async grantLink({ dentistId, patientId, mode }) {
      const action: Record<GrantMode, 'GRANTED' | 'REACTIVATED'> = { grant: 'GRANTED', reactivate: 'REACTIVATED' }
      try {
        await postAccess(patientId, dentistId, action[mode])
      } catch (error) {
        notifySession(error)
        throw writeError(error, 'grant')
      }
      return { outcome: mode === 'grant' ? 'granted' : 'reactivated' }
    },

    async revokeLink({ dentistId, patientId, linkId }) {
      try {
        await postAccess(patientId, dentistId, 'REVOKED')
      } catch (error) {
        notifySession(error)
        throw writeError(error, 'revoke')
      }
      return { linkId }
    },
  }
}
