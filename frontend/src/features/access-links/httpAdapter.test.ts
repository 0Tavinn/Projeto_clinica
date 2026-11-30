import { describe, expect, it } from 'vitest'
import { createHttpAccessLinksAdapter } from './httpAdapter'
import type { AccessLinksHttpConfig } from './httpAdapter'

// API falsa em memória que reproduz o contrato de lumina_odonto (app/crud.py + change_link de app/main.py):
// listas em array com limit/offset, /patients só com ativos (e com CPF/contatos, para conferir que o painel
// descarta), /access-links enriquecido e POST /admin/access com as mesmas recusas 404/409/422.

const BASE = 'http://api.test/api/v1'
const TOKEN = 'admin-token'

type FakeDentist = { id: number; user_id: number; full_name: string; cro_number: string; cro_state: string; is_active: boolean }
type FakePatient = { id: number; full_name: string; medical_record_number: string; is_active: boolean }
type FakeLink = { id: number; patient_id: number; dentist_id: number; status: 'ACTIVE' | 'REVOKED'; version: number }
type Call = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown }

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function createFakeApi() {
  const dentists: FakeDentist[] = [
    { id: 4, user_id: 9, full_name: 'Helena Duarte', cro_number: '12345', cro_state: 'PE', is_active: true },
    { id: 5, user_id: 10, full_name: 'Rafael Nunes', cro_number: '54321', cro_state: 'PE', is_active: true },
    { id: 6, user_id: 11, full_name: 'Márcia Alves', cro_number: '67890', cro_state: 'PE', is_active: false },
  ]
  const patients: FakePatient[] = [
    { id: 7, full_name: 'Ana Costa', medical_record_number: 'PRT-001', is_active: true },
    { id: 8, full_name: 'Bruno Ninho', medical_record_number: 'PRT-002', is_active: false },
    { id: 9, full_name: 'Camila Rocha', medical_record_number: 'PRT-003', is_active: true },
    { id: 10, full_name: 'Diego Martins', medical_record_number: 'PRT-004', is_active: true },
  ]
  const links: FakeLink[] = [
    { id: 11, patient_id: 7, dentist_id: 4, status: 'ACTIVE', version: 1 },
    { id: 12, patient_id: 8, dentist_id: 4, status: 'ACTIVE', version: 1 },
    { id: 13, patient_id: 9, dentist_id: 4, status: 'REVOKED', version: 2 },
    { id: 14, patient_id: 7, dentist_id: 5, status: 'ACTIVE', version: 1 },
    { id: 15, patient_id: 8, dentist_id: 6, status: 'ACTIVE', version: 1 },
  ]
  const calls: Call[] = []
  let override: ((call: Call) => Response | Promise<Response> | null) | null = null

  function page<T>(rows: T[], query: URLSearchParams): T[] {
    const limit = Number(query.get('limit') ?? 50)
    const offset = Number(query.get('offset') ?? 0)
    if (limit < 1 || limit > 100 || offset < 0) throw new Error('paginação fora do contrato')
    return rows.slice(offset, offset + limit)
  }

  function enrich(link: FakeLink) {
    const patient = patients.find((item) => item.id === link.patient_id)!
    const dentist = dentists.find((item) => item.id === link.dentist_id)!
    return {
      ...link,
      clinic_id: 1,
      created_at: '2026-11-26T10:00:00+00:00',
      updated_at: '2026-11-26T11:00:00+00:00',
      patient_full_name: patient.full_name,
      patient_medical_record_number: patient.medical_record_number,
      patient_is_active: patient.is_active,
      dentist_full_name: dentist.full_name,
      dentist_is_active: dentist.is_active,
      dentist_user_id: dentist.user_id,
      dentist_cro_number: dentist.cro_number,
      dentist_cro_state: dentist.cro_state,
    }
  }

  function changeLink(body: { patient_id: number; dentist_id: number; action: string }): Response {
    const revoking = body.action === 'REVOKED'
    const patient = patients.find((item) => item.id === body.patient_id && (revoking || item.is_active))
    if (!patient) return json(404, { detail: 'Paciente não encontrado' })
    const dentist = dentists.find((item) => item.id === body.dentist_id && (revoking || item.is_active))
    if (!dentist) return json(422, { detail: 'Dentista incompatível com a clínica' })
    if (!['GRANTED', 'REVOKED', 'REACTIVATED'].includes(body.action)) return json(422, { detail: 'Ação inválida' })
    const link = links.find((item) => item.patient_id === body.patient_id && item.dentist_id === body.dentist_id)
    if (body.action === 'REVOKED' && link?.status !== 'ACTIVE') return json(409, { detail: 'Vínculo não está ativo' })
    if (body.action === 'GRANTED' && link) return json(409, { detail: 'Vínculo já existe' })
    if (body.action === 'REACTIVATED' && link?.status !== 'REVOKED') return json(409, { detail: 'Vínculo não está revogado' })
    const status = revoking ? 'REVOKED' : 'ACTIVE'
    let linkId: number
    if (link) {
      link.status = status
      link.version += 1
      linkId = link.id
    } else {
      linkId = Math.max(...links.map((item) => item.id)) + 1
      links.push({ id: linkId, patient_id: body.patient_id, dentist_id: body.dentist_id, status, version: 1 })
    }
    return json(200, { link_id: linkId, action: body.action })
  }

  async function route(call: Call): Promise<Response> {
    if (override) {
      const response = await override(call)
      if (response) return response
    }
    if (call.headers.Authorization !== `Bearer ${TOKEN}`) return json(401, { detail: 'Token necessário' })
    const { method, path, query } = call
    if (method === 'GET' && path === '/dentists') return json(200, page(dentists, query))
    const dentistMatch = path.match(/^\/dentists\/(\d+)$/)
    if (method === 'GET' && dentistMatch) {
      const dentist = dentists.find((item) => item.id === Number(dentistMatch[1]))
      return dentist ? json(200, dentist) : json(404, { detail: 'Dentista não encontrado' })
    }
    if (method === 'GET' && path === '/patients') {
      const active = patients.filter((item) => item.is_active).map((item) => ({
        ...item,
        clinic_id: 1,
        cpf: '00000000011',
        phone: '81999990000',
        email: 'paciente@example.com',
        address: 'Rua Fictícia, 1',
        birth_date: '1990-02-10',
        medical_record_id: item.id + 100,
      }))
      return json(200, page(active, query))
    }
    if (method === 'GET' && path === '/access-links') {
      const dentistId = query.get('dentist_id')
      const rows = links.filter((item) => dentistId === null || item.dentist_id === Number(dentistId)).map(enrich)
      return json(200, page(rows, query))
    }
    if (method === 'POST' && path === '/admin/access') return changeLink(call.body as { patient_id: number; dentist_id: number; action: string })
    return json(404, { detail: 'Not Found' })
  }

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      query: url.searchParams,
      headers: { ...(init?.headers as Record<string, string>) },
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    return route(call)
  }

  return {
    dentists,
    patients,
    links,
    calls,
    fetchImpl,
    setOverride(next: typeof override) {
      override = next
    },
  }
}

function lastCall(api: ReturnType<typeof createFakeApi>): Call | undefined {
  return api.calls[api.calls.length - 1]
}

function setup(overrides: Partial<AccessLinksHttpConfig> = {}) {
  const api = createFakeApi()
  let clock = 0
  const adapter = createHttpAccessLinksAdapter({
    baseUrl: `${BASE}/`,
    getAccessToken: () => TOKEN,
    fetchImpl: api.fetchImpl,
    now: () => clock,
    ...overrides,
  })
  return { api, adapter, advance: (ms: number) => { clock += ms } }
}

describe('adaptador HTTP: leituras', () => {
  it('lista dentistas, inclusive inativos, com contagem ACTIVE calculada e ID profissional', async () => {
    const { api, adapter } = setup()
    const dentists = await adapter.listDentists({ search: '' })
    expect(dentists.map((dentist) => [dentist.fullName, dentist.activeLinkCount, dentist.canReceiveLinks])).toEqual([
      ['Helena Duarte', 2, true],
      ['Márcia Alves', 1, false],
      ['Rafael Nunes', 1, true],
    ])
    expect(dentists[0]).toMatchObject({ id: 4, userId: 9, croNumber: '12345', croState: 'PE', isActive: true })

    const first = api.calls[0]
    expect(first.headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(first.query.get('limit')).toBe('100')
    expect(first.query.get('offset')).toBe('0')
    expect(first.query.has('q')).toBe(false)
  })

  it('pesquisa localmente por nome sem acento e por CRO', async () => {
    const { adapter } = setup()
    expect((await adapter.listDentists({ search: 'marcia' })).map((d) => d.id)).toEqual([6])
    expect((await adapter.listDentists({ search: 'PE 54321' })).map((d) => d.id)).toEqual([5])
    expect(await adapter.listDentists({ search: 'XYZ' })).toEqual([])
  })

  it('mostra só vínculos ACTIVE, com total separado das linhas filtradas', async () => {
    const { api, adapter } = setup()
    const all = await adapter.listActiveLinks(4, { search: '' })
    expect(all.totalActive).toBe(2)
    expect(all.items).toEqual([
      { linkId: 11, patientId: 7, fullName: 'Ana Costa', medicalRecordNumber: 'PRT-001', patientActive: true },
      { linkId: 12, patientId: 8, fullName: 'Bruno Ninho', medicalRecordNumber: 'PRT-002', patientActive: false },
    ])
    expect(await adapter.listActiveLinks(4, { search: 'XYZ' })).toEqual({ items: [], totalActive: 2 })
    expect(api.calls.find((call) => call.path === '/access-links')?.query.get('dentist_id')).toBe('4')
  })

  it('percorre todas as páginas (limit 100) até uma página incompleta', async () => {
    const { api, adapter } = setup()
    for (let index = 0; index < 230; index += 1) {
      const patientId = 1000 + index
      api.patients.push({ id: patientId, full_name: `Paciente ${index}`, medical_record_number: `P-${index}`, is_active: true })
      api.links.push({ id: 5000 + index, patient_id: patientId, dentist_id: 5, status: index % 2 ? 'REVOKED' : 'ACTIVE', version: 1 })
    }
    const page = await adapter.listActiveLinks(5, { search: '' })
    expect(page.totalActive).toBe(1 + 115)
    const offsets = api.calls.filter((call) => call.path === '/access-links').map((call) => call.query.get('offset'))
    expect(offsets).toEqual(['0', '100', '200'])
  })

  it('classifica opções de concessão e descarta CPF e contatos de /patients', async () => {
    const { adapter } = setup()
    const options = await adapter.searchPatientOptions(4, { search: '' })
    expect(options.map((option) => [option.fullName, option.eligibility, option.patientActive])).toEqual([
      ['Ana Costa', 'already_linked', true],
      ['Bruno Ninho', 'already_linked', false],
      ['Camila Rocha', 'reactivatable', true],
      ['Diego Martins', 'eligible', true],
    ])
    options.forEach((option) => {
      expect(Object.keys(option).sort()).toEqual(['eligibility', 'fullName', 'medicalRecordNumber', 'patientActive', 'patientId'])
    })
    expect(JSON.stringify(options)).not.toMatch(/00000000011|81999990000|example\.com|Rua/)
  })

  it('dentista inativo não recebe concessão, mas seus vínculos continuam visíveis', async () => {
    const { adapter } = setup()
    const options = await adapter.searchPatientOptions(6, { search: '' })
    expect(Object.fromEntries(options.map((option) => [option.fullName, option.eligibility]))).toEqual({
      'Ana Costa': 'unavailable',
      'Bruno Ninho': 'already_linked',
      'Camila Rocha': 'unavailable',
      'Diego Martins': 'unavailable',
    })
  })

  it('paciente inativo com vínculo revogado aparece como indisponível', async () => {
    const { api, adapter } = setup()
    api.links.find((link) => link.id === 15)!.status = 'REVOKED'
    const options = await adapter.searchPatientOptions(6, { search: 'Bruno' })
    expect(options).toEqual([
      { patientId: 8, fullName: 'Bruno Ninho', medicalRecordNumber: 'PRT-002', patientActive: false, eligibility: 'unavailable' },
    ])
  })
})

describe('adaptador HTTP: escritas', () => {
  it('concessão nova envia GRANTED com JSON e reconsulta sem cache', async () => {
    const { api, adapter } = setup()
    expect((await adapter.listActiveLinks(4, { search: '' })).totalActive).toBe(2)
    expect(await adapter.grantLink({ dentistId: 4, patientId: 10, mode: 'grant' })).toEqual({ outcome: 'granted' })
    const post = api.calls.find((call) => call.method === 'POST')!
    expect(post.path).toBe('/admin/access')
    expect(post.headers['Content-Type']).toBe('application/json')
    expect(post.body).toEqual({ patient_id: 10, dentist_id: 4, action: 'GRANTED' })
    expect((await adapter.listActiveLinks(4, { search: '' })).totalActive).toBe(3)
  })

  it('reativação envia REACTIVATED para o vínculo revogado', async () => {
    const { api, adapter } = setup()
    expect(await adapter.grantLink({ dentistId: 4, patientId: 9, mode: 'reactivate' })).toEqual({ outcome: 'reactivated' })
    expect(lastCall(api)?.body).toEqual({ patient_id: 9, dentist_id: 4, action: 'REACTIVATED' })
    expect(api.links.find((link) => link.id === 13)?.status).toBe('ACTIVE')
  })

  it('desvincular usa o par paciente + dentista (sem link_id) e preserva o outro dentista', async () => {
    const { api, adapter } = setup()
    expect(await adapter.revokeLink({ dentistId: 4, patientId: 7, linkId: 11 })).toEqual({ linkId: 11 })
    expect(lastCall(api)?.body).toEqual({ patient_id: 7, dentist_id: 4, action: 'REVOKED' })
    expect((await adapter.listActiveLinks(5, { search: '' })).items.map((item) => item.patientId)).toEqual([7])
  })

  it('permite desvincular paciente e dentista inativos', async () => {
    const { adapter } = setup()
    await expect(adapter.revokeLink({ dentistId: 6, patientId: 8, linkId: 15 })).resolves.toEqual({ linkId: 15 })
  })

  it('409, 404 e 422 viram conflito: nada mudou e não se troca a ação sozinho', async () => {
    const { api, adapter } = setup()
    await expect(adapter.grantLink({ dentistId: 4, patientId: 9, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.grantLink({ dentistId: 4, patientId: 10, mode: 'reactivate' })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.revokeLink({ dentistId: 4, patientId: 9, linkId: 13 })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.grantLink({ dentistId: 5, patientId: 8, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    await expect(adapter.grantLink({ dentistId: 6, patientId: 10, mode: 'grant' })).rejects.toMatchObject({ kind: 'conflict' })
    expect(api.calls.filter((call) => call.method === 'POST')).toHaveLength(5)
    expect(api.links.find((link) => link.id === 13)?.status).toBe('REVOKED')
  })

  it('sem sessão não envia nada: falha confirmada e aviso de sessão encerrada', async () => {
    let unauthorized = 0
    const { api, adapter } = setup({ getAccessToken: () => null, onUnauthorized: () => { unauthorized += 1 } })
    await expect(adapter.grantLink({ dentistId: 4, patientId: 10, mode: 'grant' })).rejects.toMatchObject({ kind: 'confirmed_failure' })
    await expect(adapter.listDentists({ search: '' })).rejects.toMatchObject({ kind: 'confirmed_failure' })
    expect(api.calls).toHaveLength(0)
    expect(unauthorized).toBe(2)
  })

  it('401 na escrita: falha confirmada e sessão encerrada', async () => {
    let unauthorized = 0
    const { api, adapter } = setup({ onUnauthorized: () => { unauthorized += 1 } })
    api.setOverride(() => json(401, { detail: 'Sessão inválida' }))
    await expect(adapter.revokeLink({ dentistId: 4, patientId: 7, linkId: 11 })).rejects.toMatchObject({
      kind: 'confirmed_failure',
      message: expect.stringContaining('Nada foi alterado'),
    })
    expect(unauthorized).toBe(1)
  })

  it('403 na escrita não oferece repetir e pede nova conferência do perfil', async () => {
    let forbidden = 0
    const { api, adapter } = setup({ onForbidden: () => { forbidden += 1 } })
    api.setOverride(() => json(403, { detail: 'Perfil sem permissão' }))
    await expect(adapter.revokeLink({ dentistId: 4, patientId: 7, linkId: 11 })).rejects.toMatchObject({
      kind: 'conflict',
      message: expect.stringContaining('não tem permissão'),
    })
    await expect(adapter.listDentists({ search: '' })).rejects.toMatchObject({ kind: 'confirmed_failure' })
    expect(forbidden).toBe(2)
    expect(api.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('5xx, rede e tempo esgotado viram resultado desconhecido', async () => {
    const { api, adapter } = setup()
    api.setOverride(() => new Response('Internal Server Error', { status: 500 }))
    await expect(adapter.grantLink({ dentistId: 4, patientId: 10, mode: 'grant' })).rejects.toMatchObject({ kind: 'unknown_outcome' })

    const offline = createHttpAccessLinksAdapter({
      baseUrl: BASE,
      getAccessToken: () => TOKEN,
      fetchImpl: () => Promise.reject(new TypeError('Failed to fetch')),
    })
    await expect(offline.revokeLink({ dentistId: 4, patientId: 7, linkId: 11 })).rejects.toMatchObject({ kind: 'unknown_outcome' })

    const hanging = createHttpAccessLinksAdapter({
      baseUrl: BASE,
      getAccessToken: () => TOKEN,
      timeoutMs: 5,
      fetchImpl: (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      }),
    })
    await expect(hanging.grantLink({ dentistId: 4, patientId: 10, mode: 'grant' })).rejects.toMatchObject({ kind: 'unknown_outcome' })
  })
})

describe('adaptador HTTP: erros de leitura e cache', () => {
  it('traduz 401, 5xx sem JSON e corpo fora do contrato sem mostrar o corpo bruto', async () => {
    let expired = 0
    const unauthorized = setup({ getAccessToken: () => 'token-de-outra-api', onUnauthorized: () => { expired += 1 } })
    await expect(unauthorized.adapter.listDentists({ search: '' })).rejects.toMatchObject({
      kind: 'confirmed_failure',
      message: expect.stringContaining('sessão na API de prontuário terminou'),
    })
    expect(expired).toBeGreaterThan(0)

    const { api, adapter } = setup()
    api.setOverride(() => new Response('<html>Traceback</html>', { status: 500 }))
    await expect(adapter.listActiveLinks(4, { search: '' })).rejects.toMatchObject({ message: 'Não foi possível carregar os vínculos.' })

    api.setOverride(() => json(200, { items: [], total: 0 }))
    await expect(adapter.listActiveLinks(4, { search: '' })).rejects.toMatchObject({ message: expect.stringContaining('formato inesperado') })
  })

  it('recusa ler listas maiores que o teto em vez de mostrar dados parciais', async () => {
    const { api, adapter } = setup()
    const full = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1, user_id: index + 1000, full_name: `D${index}`, cro_number: '1', cro_state: 'PE', is_active: true,
    }))
    api.setOverride((call) => (call.path === '/dentists' ? json(200, full) : null))
    await expect(adapter.listDentists({ search: '' })).rejects.toMatchObject({ message: expect.stringContaining('5000 registros') })
  })

  it('reaproveita leituras recentes na pesquisa, expira pelo tempo e não guarda falhas', async () => {
    const { api, adapter, advance } = setup()
    await adapter.listDentists({ search: '' })
    const afterFirst = api.calls.length
    await adapter.listDentists({ search: 'helena' })
    expect(api.calls.length).toBe(afterFirst)

    advance(10_001)
    await adapter.listDentists({ search: '' })
    expect(api.calls.length).toBe(afterFirst * 2)

    advance(10_001)
    api.setOverride(() => json(503, { detail: 'indisponível' }))
    await expect(adapter.listDentists({ search: '' })).rejects.toBeDefined()
    api.setOverride(null)
    await expect(adapter.listDentists({ search: '' })).resolves.toHaveLength(3)
  })
})
