// Cliente de sessão da API de prontuário (lumina_odonto), compartilhado por Vínculos (Caio) e Prontuários (Otávio).
// Contrato: lumina_odonto/docs/frontend/shared-session.md (branch fix/prontuario-correcoes-qa, commit 4fda691).
//
// - É uma segunda sessão, separada da Agenda/API legada: chaves próprias, nunca reaproveita token ou senha de lá.
// - Não há refresh. A validade é decidida pelo servidor (401); `expires_in` serve só para informar o usuário.
// - `generation` muda a cada troca de token (login, saída, expiração). Quem guarda dados ou faz requisições
//   amarra tudo a uma geração: respostas e 401 de uma geração anterior são descartados.
// - Senhas, tokens e respostas nunca vão para console/log.

export type ClinicalApiRole = 'ADMINISTRATOR' | 'RECEPTIONIST' | 'DENTIST'

export type ClinicalApiUser = {
  id: number
  clinicId: number
  fullName: string
  email: string
  role: ClinicalApiRole
  isActive: boolean
}

// expired: o servidor recusou a sessão (prazo, logout em outra aba, reset) · logged_out: saída pedida aqui ·
// logout_unconfirmed: dados locais removidos, mas o servidor não confirmou a revogação.
export type SessionEndReason = 'expired' | 'logged_out' | 'logout_unconfirmed'

export type ClinicalApiSessionState =
  | { status: 'unknown'; generation: number }
  | { status: 'signed_out'; generation: number; endReason: SessionEndReason | null }
  | {
    status: 'signed_in'
    generation: number
    user: ClinicalApiUser
    // Instantes locais estimados a partir de expires_in (informativos); null quando desconhecido/bloqueado.
    accessExpiresAt: number | null
    clinicalExpiresAt: number | null
  }

export type LogoutResult = 'confirmed' | 'already_ended' | 'unconfirmed' | 'no_session'
export type ClinicalLockResult = 'confirmed' | 'session_ended' | 'forbidden' | 'unconfirmed' | 'no_session'

export type ClinicalApiFailure =
  | { type: 'http'; status: number }
  | { type: 'network' }
  | { type: 'timeout' }
  | { type: 'invalid_body' }

export class ClinicalApiError extends Error {
  readonly failure: ClinicalApiFailure

  constructor(failure: ClinicalApiFailure, message: string) {
    super(message)
    this.name = 'ClinicalApiError'
    this.failure = failure
  }

  get status(): number | null {
    return this.failure.type === 'http' ? this.failure.status : null
  }
}

export type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type ClinicalApiSessionOptions = {
  // Base que já inclui /api/v1, ex.: http://localhost:18100/api/v1
  baseUrl: string
  storage: SessionStorageLike
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

export const CLINICAL_API_STORAGE_KEYS = {
  accessToken: 'lumina.clinical_api.access_token',
  accessExpiresAt: 'lumina.clinical_api.access_expires_at',
  clinicalToken: 'lumina.clinical_api.clinical_token',
  clinicalExpiresAt: 'lumina.clinical_api.clinical_expires_at',
} as const

const DEFAULT_TIMEOUT_MS = 15_000
const ROLES: readonly ClinicalApiRole[] = ['ADMINISTRATOR', 'RECEPTIONIST', 'DENTIST']

const NETWORK_MESSAGE = 'Não foi possível conectar à API de prontuário. Verifique se o serviço está disponível.'
const TIMEOUT_MESSAGE = 'A API de prontuário demorou demais para responder. Tente novamente.'
const INVALID_BODY_MESSAGE = 'A API de prontuário respondeu em um formato inesperado.'
const SESSION_ENDED_MESSAGE = 'Sua sessão na API de prontuário terminou. Entre novamente.'

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidBody(): ClinicalApiError {
  return new ClinicalApiError({ type: 'invalid_body' }, INVALID_BODY_MESSAGE)
}

function toUser(value: unknown): ClinicalApiUser {
  if (!isRecord(value)) throw invalidBody()
  const { id, clinic_id: clinicId, full_name: fullName, email, role, is_active: isActive } = value
  if (typeof id !== 'number' || !Number.isInteger(id)) throw invalidBody()
  if (typeof clinicId !== 'number' || !Number.isInteger(clinicId)) throw invalidBody()
  if (typeof fullName !== 'string' || typeof email !== 'string') throw invalidBody()
  if (typeof role !== 'string' || !ROLES.includes(role as ClinicalApiRole)) throw invalidBody()
  if (typeof isActive !== 'boolean') throw invalidBody()
  return { id, clinicId, fullName, email, role: role as ClinicalApiRole, isActive }
}

// Resposta de login/desbloqueio: o token e um prazo inteiro positivo, em segundos.
function toIssuedToken(value: unknown, key: 'access_token' | 'clinical_token'): { token: string; expiresIn: number } {
  if (!isRecord(value)) throw invalidBody()
  const token = value[key]
  const expiresIn = value.expires_in
  if (typeof token !== 'string' || !token) throw invalidBody()
  if (typeof expiresIn !== 'number' || !Number.isInteger(expiresIn) || expiresIn <= 0) throw invalidBody()
  return { token, expiresIn }
}

function genericMessage(failure: ClinicalApiFailure, httpFallback: string): string {
  if (failure.type === 'network') return NETWORK_MESSAGE
  if (failure.type === 'timeout') return TIMEOUT_MESSAGE
  if (failure.type === 'invalid_body') return INVALID_BODY_MESSAGE
  return httpFallback
}

function loginMessage(failure: ClinicalApiFailure): string {
  if (failure.type !== 'http') return genericMessage(failure, '')
  if (failure.status === 401) return 'E-mail ou senha inválidos para a API de prontuário.'
  if (failure.status === 403) return 'A clínica desta conta está inativa na API de prontuário.'
  if (failure.status === 422) return 'Revise o e-mail e a senha informados.'
  if (failure.status >= 500) return 'A API de prontuário não conseguiu concluir o login. Tente novamente.'
  return 'A API de prontuário recusou o login.'
}

function sessionCheckMessage(failure: ClinicalApiFailure): string {
  if (failure.type === 'http' && failure.status === 401) return SESSION_ENDED_MESSAGE
  return genericMessage(failure, 'Não foi possível conferir sua sessão na API de prontuário. Tente novamente.')
}

export function createClinicalApiSession(options: ClinicalApiSessionOptions) {
  const baseUrl = options.baseUrl.replace(/\/$/, '')
  const { storage } = options
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init))
  const now = options.now ?? (() => Date.now())
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const listeners = new Set<() => void>()

  let state: ClinicalApiSessionState = storage.getItem(CLINICAL_API_STORAGE_KEYS.accessToken)
    ? { status: 'unknown', generation: 0 }
    : { status: 'signed_out', generation: 0, endReason: null }
  let restoring: Promise<ClinicalApiUser | null> | null = null

  function setState(next: ClinicalApiSessionState) {
    state = next
    listeners.forEach((listener) => listener())
  }

  function readInstant(key: string): number | null {
    const raw = storage.getItem(key)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? value : null
  }

  function removeClinical() {
    storage.removeItem(CLINICAL_API_STORAGE_KEYS.clinicalToken)
    storage.removeItem(CLINICAL_API_STORAGE_KEYS.clinicalExpiresAt)
  }

  // Remove tokens e encerra a geração atual: telas amarradas a ela desmontam e ignoram respostas pendentes.
  function clearLocal(endReason: SessionEndReason | null) {
    storage.removeItem(CLINICAL_API_STORAGE_KEYS.accessToken)
    storage.removeItem(CLINICAL_API_STORAGE_KEYS.accessExpiresAt)
    removeClinical()
    restoring = null
    setState({ status: 'signed_out', generation: state.generation + 1, endReason })
  }

  async function call(
    path: string,
    init: { method?: 'GET' | 'POST'; token?: string; json?: unknown; parse?: boolean } = {},
  ): Promise<unknown> {
    const { method = 'GET', token, json, parse = true } = init
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    if (json !== undefined) headers['Content-Type'] = 'application/json'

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
          body: json === undefined ? undefined : JSON.stringify(json),
          signal: controller.signal,
        })
      } catch {
        const failure: ClinicalApiFailure = { type: timedOut ? 'timeout' : 'network' }
        throw new ClinicalApiError(failure, genericMessage(failure, ''))
      }
      // O corpo de erro (`detail`) não é exibido: as mensagens da tela são próprias.
      if (!response.ok) {
        throw new ClinicalApiError({ type: 'http', status: response.status }, 'A API de prontuário recusou a operação.')
      }
      // 204 (logout/bloqueio) não tem corpo: nunca chamar response.json().
      if (!parse || response.status === 204) return null
      try {
        return await response.json()
      } catch {
        if (timedOut) throw new ClinicalApiError({ type: 'timeout' }, TIMEOUT_MESSAGE)
        throw invalidBody()
      }
    } finally {
      clearTimeout(timer)
    }
  }

  function rethrowWith(error: unknown, describe: (failure: ClinicalApiFailure) => string): never {
    if (error instanceof ClinicalApiError) throw new ClinicalApiError(error.failure, describe(error.failure))
    throw error
  }

  function accessTokenFor(generation: number): string | null {
    if (generation !== state.generation || state.status !== 'signed_in') return null
    return storage.getItem(CLINICAL_API_STORAGE_KEYS.accessToken)
  }

  function clinicalTokenFor(generation: number): string | null {
    if (generation !== state.generation || state.status !== 'signed_in') return null
    return storage.getItem(CLINICAL_API_STORAGE_KEYS.clinicalToken)
  }

  // Atualiza só se a sessão ainda for a mesma geração autenticada.
  function updateSignedIn(generation: number, patch: Partial<Extract<ClinicalApiSessionState, { status: 'signed_in' }>>) {
    if (state.status !== 'signed_in' || state.generation !== generation) return
    setState({ ...state, ...patch })
  }

  async function restore(): Promise<ClinicalApiUser | null> {
    if (state.status === 'signed_in') return state.user
    if (restoring) return restoring
    const token = storage.getItem(CLINICAL_API_STORAGE_KEYS.accessToken)
    if (!token) {
      if (state.status === 'unknown') setState({ status: 'signed_out', generation: state.generation, endReason: null })
      return null
    }
    const generation = state.generation
    let attempt: Promise<ClinicalApiUser | null> | null = null
    attempt = (async () => {
      try {
        const user = toUser(await call('/auth/me', { token }))
        if (state.generation !== generation) return null
        setState({
          status: 'signed_in',
          generation,
          user,
          accessExpiresAt: readInstant(CLINICAL_API_STORAGE_KEYS.accessExpiresAt),
          clinicalExpiresAt: storage.getItem(CLINICAL_API_STORAGE_KEYS.clinicalToken)
            ? readInstant(CLINICAL_API_STORAGE_KEYS.clinicalExpiresAt)
            : null,
        })
        return user
      } catch (error) {
        if (state.generation !== generation) return null
        if (error instanceof ClinicalApiError && error.status === 401) {
          clearLocal('expired')
          return null
        }
        // Rede/5xx: a sessão continua desconhecida; a tela oferece nova tentativa.
        return rethrowWith(error, sessionCheckMessage)
      } finally {
        if (restoring === attempt) restoring = null
      }
    })()
    restoring = attempt
    return attempt
  }

  async function login(email: string, password: string): Promise<ClinicalApiUser> {
    const startedAt = now()
    let issued: { token: string; expiresIn: number }
    let user: ClinicalApiUser
    try {
      issued = toIssuedToken(await call('/auth/login', { method: 'POST', json: { email, password } }), 'access_token')
      user = toUser(await call('/auth/me', { token: issued.token }))
    } catch (error) {
      return rethrowWith(error, loginMessage)
    }
    // Só grava depois de conferir o usuário; um novo login substitui qualquer token anterior desta API.
    storage.setItem(CLINICAL_API_STORAGE_KEYS.accessToken, issued.token)
    const accessExpiresAt = startedAt + issued.expiresIn * 1000
    storage.setItem(CLINICAL_API_STORAGE_KEYS.accessExpiresAt, String(accessExpiresAt))
    removeClinical()
    restoring = null
    setState({ status: 'signed_in', generation: state.generation + 1, user, accessExpiresAt, clinicalExpiresAt: null })
    return user
  }

  // Confere de novo o perfil (ex.: após 403). 401 encerra; outras falhas mantêm o estado atual.
  async function recheck(): Promise<void> {
    if (state.status !== 'signed_in') return
    const { generation } = state
    const token = accessTokenFor(generation)
    if (!token) return
    try {
      const user = toUser(await call('/auth/me', { token }))
      updateSignedIn(generation, { user })
    } catch (error) {
      if (error instanceof ClinicalApiError && error.status === 401) expire(generation)
    }
  }

  async function logout(): Promise<LogoutResult> {
    const token = storage.getItem(CLINICAL_API_STORAGE_KEYS.accessToken)
    // Limpa antes de chamar a API: as telas fecham na hora, mesmo se o servidor não responder.
    clearLocal(token ? 'logged_out' : state.status === 'signed_out' ? state.endReason : null)
    if (!token) return 'no_session'
    const { generation } = state
    try {
      await call('/auth/logout', { method: 'POST', token, parse: false })
      return 'confirmed'
    } catch (error) {
      // 401: o token já estava revogado/expirado; o estado local continua encerrado.
      if (error instanceof ClinicalApiError && error.status === 401) return 'already_ended'
      if (state.status === 'signed_out' && state.generation === generation) {
        setState({ ...state, endReason: 'logout_unconfirmed' })
      }
      return 'unconfirmed'
    }
  }

  // 401 numa rota de acesso: encerra a sessão, mas só se ainda for a geração que fez a requisição.
  function expire(generation: number) {
    if (generation !== state.generation || state.status === 'signed_out') return
    clearLocal('expired')
  }

  async function unlockClinical(password: string): Promise<void> {
    if (state.status !== 'signed_in') throw new ClinicalApiError({ type: 'http', status: 401 }, SESSION_ENDED_MESSAGE)
    const { generation } = state
    const token = accessTokenFor(generation)
    if (!token) throw new ClinicalApiError({ type: 'http', status: 401 }, SESSION_ENDED_MESSAGE)
    const startedAt = now()
    let issued: { token: string; expiresIn: number }
    try {
      issued = toIssuedToken(await call('/auth/clinical-unlock', { method: 'POST', token, json: { password } }), 'clinical_token')
    } catch (error) {
      if (error instanceof ClinicalApiError && error.status === 401) {
        // O 401 pode ser senha clínica errada ou sessão de acesso encerrada: /auth/me decide.
        await recheck()
        if (state.generation !== generation || state.status !== 'signed_in') {
          throw new ClinicalApiError(error.failure, SESSION_ENDED_MESSAGE)
        }
        throw new ClinicalApiError(error.failure, 'Senha clínica inválida.')
      }
      return rethrowWith(error, (failure) => (
        failure.type === 'http' && failure.status === 403
          ? 'Somente dentistas com cadastro profissional podem liberar prontuários.'
          : genericMessage(failure, 'Não foi possível liberar os prontuários. Tente novamente.')
      ))
    }
    if (state.generation !== generation || state.status !== 'signed_in') {
      throw new ClinicalApiError({ type: 'http', status: 401 }, SESSION_ENDED_MESSAGE)
    }
    const clinicalExpiresAt = startedAt + issued.expiresIn * 1000
    storage.setItem(CLINICAL_API_STORAGE_KEYS.clinicalToken, issued.token)
    storage.setItem(CLINICAL_API_STORAGE_KEYS.clinicalExpiresAt, String(clinicalExpiresAt))
    updateSignedIn(generation, { clinicalExpiresAt })
  }

  // Bloquear prontuários: remove a liberação local na hora e pede ao servidor que invalide as anteriores.
  async function lockClinical(): Promise<ClinicalLockResult> {
    if (state.status !== 'signed_in') return 'no_session'
    const { generation } = state
    const token = accessTokenFor(generation)
    removeClinical()
    updateSignedIn(generation, { clinicalExpiresAt: null })
    if (!token) return 'no_session'
    try {
      await call('/auth/clinical-lock', { method: 'POST', token, parse: false })
      return 'confirmed'
    } catch (error) {
      if (error instanceof ClinicalApiError && error.status === 401) {
        await recheck()
        return state.generation === generation && state.status === 'signed_in' ? 'confirmed' : 'session_ended'
      }
      if (error instanceof ClinicalApiError && error.status === 403) return 'forbidden'
      return 'unconfirmed'
    }
  }

  // 401 numa rota clínica: descarta só a liberação e confere a sessão de acesso (pode exigir novo login).
  async function clinicalUnauthorized(generation: number): Promise<void> {
    if (generation !== state.generation || state.status !== 'signed_in') return
    removeClinical()
    updateSignedIn(generation, { clinicalExpiresAt: null })
    await recheck()
  }

  return {
    getSnapshot: (): ClinicalApiSessionState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    restore,
    login,
    recheck,
    logout,
    expire,
    accessTokenFor,
    clinicalTokenFor,
    unlockClinical,
    lockClinical,
    clinicalUnauthorized,
  }
}

export type ClinicalApiSession = ReturnType<typeof createClinicalApiSession>
