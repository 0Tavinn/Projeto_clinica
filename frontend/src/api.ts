const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1').replace(/\/$/, '')

const ACCESS_TOKEN_KEY = 'lumina.access_token'
const REFRESH_TOKEN_KEY = 'lumina.refresh_token'
const CLINICAL_ACCESS_TOKEN_KEY = 'lumina.clinical_access_token'

export type UserRole = 'ADMINISTRATOR' | 'RECEPTIONIST' | 'DENTIST'

export type AuthUser = {
  id: number
  clinic_id: number
  full_name: string
  email: string
  cpf: string
  phone: string | null
  role: UserRole
  is_active: boolean
}

export type UserRead = AuthUser

export type UserCreatePayload = {
  full_name: string
  email: string
  password: string
  cpf: string
  phone: string | null
  role: UserRole
  cro_number?: string
  cro_state?: string
  specialty?: string | null
}

export type Dentist = {
  id: number
  user_id: number
  full_name: string
  cro_number: string
  cro_state: string
  specialty: string | null
  is_active: boolean
}

export type AppointmentStatus = 'SCHEDULED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELED' | 'NO_SHOW'

export type AppointmentStatusChange = Exclude<AppointmentStatus, 'SCHEDULED'>

export type Appointment = {
  id: number
  clinic_id: number
  patient_id: number
  patient_name: string
  dentist_id: number
  dentist_name: string
  scheduled_at: string
  duration_minutes: number
  status: AppointmentStatus
  notes: string | null
  created_at: string
  updated_at: string
}

export type AppointmentPayload = {
  patient_id: number
  dentist_id: number
  scheduled_at: string
  duration_minutes: number
  notes: string | null
}

// Datas no formato YYYY-MM-DD (fuso local); convertidas para instantes antes da requisição.
export type AppointmentFilters = {
  start_date?: string
  end_date?: string
  dentist_id?: number
  patient_id?: number
  status?: AppointmentStatus
}

export type Patient = {
  id: number
  clinic_id: number
  full_name: string
  cpf: string
  medical_record_number: string
  birth_date: string
  phone: string | null
  email: string | null
  address: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type PatientPayload = {
  full_name: string
  cpf: string
  medical_record_number: string
  birth_date: string
  phone: string | null
  email: string | null
  address: string | null
}

export type MedicalRecord = {
  id: number
  patient_id: number
  general_notes: string | null
  opened_at: string
  updated_at: string
}

export type ClinicalEvolution = {
  id: number
  medical_record_id: number
  description: string
  procedure_performed: string | null
  notes: string | null
  appointment_id: number | null
  duration_minutes: number | null
  status: 'DRAFT' | 'FINALIZED'
  recorded_at: string
  finalized_at: string | null
  created_at: string
  dentist: {
    id: number
    full_name: string
    cro_number: string
    cro_state: string
  }
}

export type ClinicalAttachment = {
  id: string
  original_filename: string
  content_type: string
  size_bytes: number
  created_at: string
}

type TokenPair = {
  access_token: string
  refresh_token: string
  token_type: 'bearer'
}

type ValidationIssue = {
  loc?: Array<string | number>
  msg?: string
  type?: string
}

type ErrorEnvelope = {
  error?: {
    code?: string
    message?: string
    details?: ValidationIssue[] | null
  }
  detail?: string | ValidationIssue[]
}

const STATUS_MESSAGES: Record<number, string> = {
  401: 'Sessão expirada ou credenciais inválidas.',
  403: 'Você não tem permissão para realizar esta ação.',
  404: 'Registro não encontrado.',
  409: 'Já existe um registro com estes dados.',
  422: 'Revise os campos obrigatórios e tente novamente.',
  429: 'Muitas tentativas. Aguarde alguns instantes e tente novamente.',
  500: 'Erro interno. Tente novamente mais tarde.',
}

export class ApiError extends Error {
  readonly status: number | null
  readonly code: string | null
  readonly details: ValidationIssue[]

  constructor(
    message: string,
    status: number | null,
    code: string | null = null,
    details: ValidationIssue[] = [],
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Não foi possível concluir a operação.'
}

export const sessionStorageService = {
  getAccessToken: () => sessionStorage.getItem(ACCESS_TOKEN_KEY),
  getRefreshToken: () => sessionStorage.getItem(REFRESH_TOKEN_KEY),
  setTokens(tokens: TokenPair) {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token)
    sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token)
  },
  clear() {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY)
    sessionStorage.removeItem(REFRESH_TOKEN_KEY)
    clinicalAccessStorageService.clear()
  },
}

export const clinicalAccessStorageService = {
  getToken: () => sessionStorage.getItem(CLINICAL_ACCESS_TOKEN_KEY),
  setToken: (token: string) => sessionStorage.setItem(CLINICAL_ACCESS_TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(CLINICAL_ACCESS_TOKEN_KEY),
}

async function toApiError(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => ({})) as ErrorEnvelope
  const details = body.error?.details ?? (Array.isArray(body.detail) ? body.detail : [])
  const detailMessage = typeof body.detail === 'string' ? body.detail : null
  const message = body.error?.message ?? detailMessage ?? STATUS_MESSAGES[response.status]
    ?? 'Não foi possível concluir a operação.'

  return new ApiError(message, response.status, body.error?.code ?? null, details)
}

async function fetchApi(path: string, options: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, options)
  } catch {
    throw new ApiError(
      'Não foi possível conectar à API. Verifique se o serviço está disponível.',
      null,
      'NETWORK_ERROR',
    )
  }
}

function requestHeaders(
  options: RequestInit,
  accessToken: string | null = sessionStorageService.getAccessToken(),
): Headers {
  const headers = new Headers(options.headers)

  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }
  return headers
}

async function refreshSession(): Promise<void> {
  const refreshToken = sessionStorageService.getRefreshToken()
  if (!refreshToken) {
    sessionStorageService.clear()
    throw new ApiError('Sua sessão expirou. Entre novamente.', 401)
  }

  const response = await fetchApi('/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  })

  if (!response.ok) {
    sessionStorageService.clear()
    throw await toApiError(response)
  }

  sessionStorageService.setTokens(await response.json() as TokenPair)
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryAfterRefresh = true,
): Promise<T> {
  let response = await fetchApi(path, { ...options, headers: requestHeaders(options) })

  if (response.status === 401 && retryAfterRefresh && !path.startsWith('/auth/')) {
    try {
      await refreshSession()
      response = await fetchApi(path, { ...options, headers: requestHeaders(options) })
    } catch (error) {
      sessionStorageService.clear()
      throw error
    }
  }

  if (!response.ok) {
    if (response.status === 401) sessionStorageService.clear()
    throw await toApiError(response)
  }

  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function clinicalApiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = clinicalAccessStorageService.getToken()
  if (!token) {
    throw new ApiError('Confirme sua senha clínica para acessar prontuários.', 401)
  }

  const response = await fetchApi(path, {
    ...options,
    headers: requestHeaders(options, token),
  })
  if (!response.ok) {
    if (response.status === 401) clinicalAccessStorageService.clear()
    throw await toApiError(response)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function clinicalApiDownload(path: string): Promise<Blob> {
  const token = clinicalAccessStorageService.getToken()
  if (!token) {
    throw new ApiError('Confirme sua senha clínica para acessar prontuários.', 401)
  }

  const response = await fetchApi(path, {
    headers: requestHeaders({}, token),
  })
  if (!response.ok) {
    if (response.status === 401) clinicalAccessStorageService.clear()
    throw await toApiError(response)
  }
  return response.blob()
}

async function login(email: string, password: string): Promise<TokenPair> {
  const body = new URLSearchParams({ username: email, password })
  const response = await fetchApi('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  if (!response.ok) throw await toApiError(response)

  const tokens = await response.json() as TokenPair
  sessionStorageService.setTokens(tokens)
  return tokens
}

export const authApi = {
  async signIn(email: string, password: string): Promise<AuthUser> {
    await login(email, password)
    try {
      return await apiRequest<AuthUser>('/auth/me')
    } catch (error) {
      sessionStorageService.clear()
      throw error
    }
  },
  getMe: () => apiRequest<AuthUser>('/auth/me'),
  clinicalAccessStatus: () => apiRequest<{ password_configured: boolean }>(
    '/auth/clinical-access',
  ),
  setClinicalAccessPassword: (payload: {
    account_password: string
    clinical_password: string
  }) => apiRequest<void>('/auth/clinical-access/password', {
    method: 'PUT',
    body: JSON.stringify(payload),
  }),
  async unlockClinicalRecords(clinical_password: string) {
    const result = await apiRequest<{ access_token: string }>('/auth/clinical-access/unlock', {
      method: 'POST',
      body: JSON.stringify({ clinical_password }),
    })
    clinicalAccessStorageService.setToken(result.access_token)
  },
  async restoreSession(): Promise<AuthUser | null> {
    if (!sessionStorageService.getAccessToken() && !sessionStorageService.getRefreshToken()) {
      return null
    }
    try {
      return await apiRequest<AuthUser>('/auth/me')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
  logout() {
    sessionStorageService.clear()
  },
}

export const usersApi = {
  list: () => apiRequest<UserRead[]>('/users'),
  create: (payload: UserCreatePayload) => apiRequest<UserRead>('/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
}

export const patientsApi = {
  list: () => apiRequest<Patient[]>('/patients'),
  get: (id: number) => apiRequest<Patient>(`/patients/${id}`),
  create: (payload: PatientPayload) => apiRequest<Patient>('/patients', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  update: (id: number, payload: PatientPayload) => apiRequest<Patient>(`/patients/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }),
  deactivate: (id: number) => apiRequest<void>(`/patients/${id}`, {
    method: 'DELETE',
  }),
}

export const clinicalRecordsApi = {
  accessiblePatients: () => clinicalApiRequest<Patient[]>('/patients/records/accessible'),
  getRecord: (patientId: number) => clinicalApiRequest<MedicalRecord>(
    `/patients/${patientId}/record`,
  ),
  listEvolutions: (patientId: number) => clinicalApiRequest<ClinicalEvolution[]>(
    `/patients/${patientId}/evolutions`,
  ),
  listAttachments: (patientId: number) => clinicalApiRequest<ClinicalAttachment[]>(
    `/patients/${patientId}/attachments`,
  ),
  uploadAttachment: (patientId: number, file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    return clinicalApiRequest<ClinicalAttachment>(
      `/patients/${patientId}/attachments`,
      { method: 'POST', body: formData },
    )
  },
  downloadAttachment: (patientId: number, attachmentId: string) => clinicalApiDownload(
    `/patients/${patientId}/attachments/${encodeURIComponent(attachmentId)}`,
  ),
  createEvolution: (payload: {
    patient_id: number
    description: string
    procedure_performed: string | null
    notes: string | null
    duration_minutes: number | null
  }) => clinicalApiRequest<ClinicalEvolution>('/patients/evolutions', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updateDraft: (
    evolutionId: number,
    payload: {
      description?: string
      procedure_performed?: string | null
      notes?: string | null
      duration_minutes?: number | null
    },
  ) => clinicalApiRequest<ClinicalEvolution>(
    `/patients/evolutions/${evolutionId}/draft`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  ),
  finalizeEvolution: (evolutionId: number) => clinicalApiRequest<ClinicalEvolution>(
    `/patients/evolutions/${evolutionId}/finalize`,
    { method: 'POST' },
  ),
}

function toQueryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value))
  })
  const serialized = query.toString()
  return serialized ? `?${serialized}` : ''
}

function startOfLocalDay(date: string, offsetDays = 0): string {
  const day = new Date(`${date}T00:00:00`)
  day.setDate(day.getDate() + offsetDays)
  return day.toISOString()
}

// A API filtra scheduled_at em [start_date, end_date), então o fim vira o início do dia seguinte.
function toAppointmentQuery({ start_date, end_date, ...filters }: AppointmentFilters): string {
  return toQueryString({
    ...filters,
    start_date: start_date ? startOfLocalDay(start_date) : undefined,
    end_date: end_date ? startOfLocalDay(end_date, 1) : undefined,
  })
}

export const dentistsApi = {
  list: () => apiRequest<Dentist[]>('/dentists'),
}

export const appointmentsApi = {
  list: (filters: AppointmentFilters = {}) => apiRequest<Appointment[]>(
    `/appointments${toAppointmentQuery(filters)}`,
  ),
  get: (id: number) => apiRequest<Appointment>(`/appointments/${id}`),
  create: (payload: AppointmentPayload) => apiRequest<Appointment>('/appointments', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  update: (id: number, payload: AppointmentPayload) => apiRequest<Appointment>(`/appointments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }),
  updateStatus: (id: number, status: AppointmentStatusChange) => apiRequest<Appointment>(
    `/appointments/${id}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  ),
}
