import { describe, expect, it } from 'vitest'
import { CLINICAL_API_STORAGE_KEYS, ClinicalApiError, createClinicalApiSession } from './clinicalApiSession'
import type { SessionStorageLike } from './clinicalApiSession'

// API falsa que reproduz o contrato de sessão de lumina_odonto (shared-session.md, commit 4fda691):
// login JSON com expires_in, /auth/me, logout por versão de sessão da conta (204), desbloqueio/bloqueio clínico.

const BASE = 'http://api.test/api/v1'

type FakeUser = {
  id: number
  role: 'ADMINISTRATOR' | 'DENTIST'
  email: string
  password: string
  clinicalPassword: string | null
  sessionVersion: number
  clinicalVersion: number
}
type Call = { method: string; path: string; headers: Record<string, string>; body: unknown }

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function createFakeAuthApi() {
  const users: FakeUser[] = [
    { id: 1, role: 'ADMINISTRATOR', email: 'admin@example.com', password: 'admin-pass', clinicalPassword: null, sessionVersion: 0, clinicalVersion: 0 },
    { id: 2, role: 'DENTIST', email: 'dentista@example.com', password: 'dent-pass', clinicalPassword: 'clin-pass', sessionVersion: 0, clinicalVersion: 0 },
  ]
  const calls: Call[] = []
  let issued = 0
  let jsonReadsOn204 = 0
  let override: ((call: Call) => Response | Promise<Response> | null) | null = null

  // Token legível só pelo teste: tipo, usuário e versões, como as claims do JWT real.
  function parse(header: string | undefined) {
    const match = header?.match(/^Bearer (access|clinical):(\d+):(\d+):(\d+):\d+$/)
    if (!match) return null
    const user = users.find((item) => item.id === Number(match[2]))
    if (!user) return null
    return { kind: match[1], user, sessionVersion: Number(match[3]), clinicalVersion: Number(match[4]) }
  }

  function accessUser(call: Call): FakeUser | null {
    const token = parse(call.headers.Authorization)
    if (!token || token.kind !== 'access' || token.sessionVersion !== token.user.sessionVersion) return null
    return token.user
  }

  function noContent(): Response {
    const response = new Response(null, { status: 204 })
    response.json = () => {
      jsonReadsOn204 += 1
      return Promise.reject(new SyntaxError('Unexpected end of JSON input'))
    }
    return response
  }

  async function route(call: Call): Promise<Response> {
    if (override) {
      const response = await override(call)
      if (response) return response
    }
    const body = call.body as Record<string, string> | undefined
    if (call.method === 'POST' && call.path === '/auth/login') {
      if (call.headers['Content-Type'] !== 'application/json') return json(422, { detail: 'JSON esperado' })
      const user = users.find((item) => item.email === body?.email && item.password === body?.password)
      if (!user) return json(401, { detail: 'Credenciais inválidas' })
      issued += 1
      return json(200, {
        access_token: `access:${user.id}:${user.sessionVersion}:${user.clinicalVersion}:${issued}`,
        token_type: 'bearer',
        expires_in: 1800,
      })
    }
    const user = accessUser(call)
    if (!user) return json(401, { detail: 'Sessão inválida' })
    if (call.method === 'GET' && call.path === '/auth/me') {
      return json(200, { id: user.id, clinic_id: 1, full_name: `Usuário ${user.id}`, email: user.email, role: user.role, is_active: true })
    }
    if (call.method === 'POST' && call.path === '/auth/logout') {
      user.sessionVersion += 1
      return noContent()
    }
    if (call.method === 'POST' && call.path === '/auth/clinical-unlock') {
      if (user.role !== 'DENTIST') return json(403, { detail: 'Apenas dentistas' })
      if (body?.password !== user.clinicalPassword) return json(401, { detail: 'Senha clínica inválida' })
      issued += 1
      return json(200, {
        clinical_token: `clinical:${user.id}:${user.sessionVersion}:${user.clinicalVersion}:${issued}`,
        token_type: 'bearer',
        expires_in: 900,
      })
    }
    if (call.method === 'POST' && call.path === '/auth/clinical-lock') {
      if (user.role !== 'DENTIST') return json(403, { detail: 'Apenas dentistas' })
      user.clinicalVersion += 1
      return noContent()
    }
    return json(404, { detail: 'Not Found' })
  }

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      headers: { ...(init?.headers as Record<string, string>) },
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    return route(call)
  }

  return {
    users,
    calls,
    fetchImpl,
    jsonReadsOn204: () => jsonReadsOn204,
    setOverride(next: typeof override) {
      override = next
    },
  }
}

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  const storage: SessionStorageLike = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    removeItem: (key) => {
      values.delete(key)
    },
  }
  return { storage, values }
}

function setup(initial: Record<string, string> = {}) {
  const api = createFakeAuthApi()
  const { storage, values } = memoryStorage(initial)
  const clock = { value: 1_000_000 }
  const session = createClinicalApiSession({ baseUrl: `${BASE}/`, storage, fetchImpl: api.fetchImpl, now: () => clock.value })
  return { api, session, values, clock }
}

function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('sessão da API de prontuário: login e restauração', () => {
  it('começa desconhecida só quando já existe token desta API', () => {
    expect(setup().session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: null })
    const restored = setup({ [CLINICAL_API_STORAGE_KEYS.accessToken]: 'access:1:0:0:9' })
    expect(restored.session.getSnapshot().status).toBe('unknown')
  })

  it('entra com JSON, confere /auth/me e grava só as chaves próprias', async () => {
    const { api, session, values } = setup({ 'lumina.access_token': 'token-legado' })
    let notified = 0
    session.subscribe(() => {
      notified += 1
    })
    const user = await session.login('admin@example.com', 'admin-pass')

    expect(user).toMatchObject({ id: 1, role: 'ADMINISTRATOR', email: 'admin@example.com', clinicId: 1 })
    expect(api.calls[0]).toMatchObject({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'admin@example.com', password: 'admin-pass' },
    })
    expect(api.calls[0].headers.Authorization).toBeUndefined()
    expect(api.calls[1].headers.Authorization).toMatch(/^Bearer access:1:/)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_in', generation: 1, accessExpiresAt: 1_000_000 + 1_800_000 })
    expect(values.get(CLINICAL_API_STORAGE_KEYS.accessToken)).toMatch(/^access:1:/)
    expect(values.get('lumina.access_token')).toBe('token-legado')
    expect([...values.values()].join(' ')).not.toContain('admin-pass')
    expect(notified).toBe(1)
  })

  it('credenciais inválidas e falha do /auth/me não gravam nada', async () => {
    const { api, session, values } = setup()
    await expect(session.login('admin@example.com', 'errada')).rejects.toMatchObject({
      message: 'E-mail ou senha inválidos para a API de prontuário.',
    })
    api.setOverride((call) => (call.path === '/auth/me' ? json(500, { detail: 'erro' }) : null))
    await expect(session.login('admin@example.com', 'admin-pass')).rejects.toBeInstanceOf(ClinicalApiError)
    expect(values.size).toBe(0)
    expect(session.getSnapshot().status).toBe('signed_out')
  })

  it('recusa resposta de login fora do contrato (expires_in inválido)', async () => {
    const { api, session, values } = setup()
    api.setOverride((call) => (call.path === '/auth/login' ? json(200, { access_token: 'x', token_type: 'bearer', expires_in: 0 }) : null))
    await expect(session.login('admin@example.com', 'admin-pass')).rejects.toMatchObject({ failure: { type: 'invalid_body' } })
    expect(values.size).toBe(0)
  })

  it('restaura com /auth/me, uma única chamada mesmo com pedidos simultâneos', async () => {
    const first = setup()
    await first.session.login('admin@example.com', 'admin-pass')
    const token = first.values.get(CLINICAL_API_STORAGE_KEYS.accessToken)!

    const { api, session } = setup({ [CLINICAL_API_STORAGE_KEYS.accessToken]: token })
    api.users.splice(0, api.users.length, ...first.api.users)
    const [a, b] = await Promise.all([session.restore(), session.restore()])
    expect(a).toMatchObject({ id: 1 })
    expect(b).toBe(a)
    expect(api.calls.filter((call) => call.path === '/auth/me')).toHaveLength(1)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_in', generation: 0 })
  })

  it('restauração com 401 limpa como expirada; falha de rede mantém para nova tentativa', async () => {
    const expired = setup({ [CLINICAL_API_STORAGE_KEYS.accessToken]: 'access:1:5:0:1' })
    await expect(expired.session.restore()).resolves.toBeNull()
    expect(expired.session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'expired', generation: 1 })
    expect(expired.values.size).toBe(0)

    const offline = setup({ [CLINICAL_API_STORAGE_KEYS.accessToken]: 'access:1:0:0:1' })
    offline.api.setOverride(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(offline.session.restore()).rejects.toMatchObject({ failure: { type: 'network' } })
    expect(offline.session.getSnapshot().status).toBe('unknown')
    expect(offline.values.get(CLINICAL_API_STORAGE_KEYS.accessToken)).toBe('access:1:0:0:1')
  })

  it('descarta a restauração que chega depois de uma saída', async () => {
    const { api, session } = setup({ [CLINICAL_API_STORAGE_KEYS.accessToken]: 'access:1:0:0:1' })
    const pending = deferred()
    api.setOverride((call) => (call.path === '/auth/me' ? pending.promise : null))
    const restoring = session.restore()
    await session.logout()
    pending.resolve(json(200, { id: 1, clinic_id: 1, full_name: 'Usuário 1', email: 'admin@example.com', role: 'ADMINISTRATOR', is_active: true }))
    await expect(restoring).resolves.toBeNull()
    expect(session.getSnapshot().status).toBe('signed_out')
  })
})

describe('sessão da API de prontuário: saída e expiração', () => {
  it('logout 204 revoga no servidor, limpa tudo e não lê corpo', async () => {
    const { api, session, values } = setup()
    await session.login('admin@example.com', 'admin-pass')
    const oldToken = values.get(CLINICAL_API_STORAGE_KEYS.accessToken)!

    await expect(session.logout()).resolves.toBe('confirmed')
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'logged_out', generation: 2 })
    expect(values.size).toBe(0)
    expect(api.jsonReadsOn204()).toBe(0)
    const logoutCall = api.calls.find((call) => call.path === '/auth/logout')!
    expect(logoutCall.body).toBeUndefined()
    expect(logoutCall.headers.Authorization).toBe(`Bearer ${oldToken}`)
    // O token antigo deixa de valer no servidor (inclusive para outras abas).
    expect(api.users[0].sessionVersion).toBe(1)
  })

  it('logout com token já revogado termina como encerrado; sem sessão não chama a API', async () => {
    const { api, session } = setup()
    await session.login('admin@example.com', 'admin-pass')
    api.users[0].sessionVersion += 1
    await expect(session.logout()).resolves.toBe('already_ended')
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'logged_out' })

    const callsBefore = api.calls.length
    await expect(session.logout()).resolves.toBe('no_session')
    expect(api.calls.length).toBe(callsBefore)
  })

  it('falha de rede ou 500 no logout limpa o local e avisa que não foi confirmado', async () => {
    const { api, session, values } = setup()
    await session.login('admin@example.com', 'admin-pass')
    api.setOverride((call) => (call.path === '/auth/logout' ? Promise.reject(new TypeError('Failed to fetch')) : null))
    await expect(session.logout()).resolves.toBe('unconfirmed')
    expect(values.size).toBe(0)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'logout_unconfirmed' })

    await session.login('admin@example.com', 'admin-pass')
    api.setOverride((call) => (call.path === '/auth/logout' ? new Response('erro', { status: 500 }) : null))
    await expect(session.logout()).resolves.toBe('unconfirmed')
  })

  it('401 atrasado de uma sessão anterior não encerra a sessão nova', async () => {
    const { session } = setup()
    await session.login('admin@example.com', 'admin-pass')
    const oldGeneration = session.getSnapshot().generation
    await session.logout()
    await session.login('dentista@example.com', 'dent-pass')
    const current = session.getSnapshot().generation

    expect(session.accessTokenFor(oldGeneration)).toBeNull()
    expect(session.accessTokenFor(current)).toMatch(/^access:2:/)
    session.expire(oldGeneration)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_in', generation: current })

    session.expire(current)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'expired', generation: current + 1 })
  })

  it('recheck atualiza o perfil e encerra quando o servidor recusa a sessão', async () => {
    const { api, session } = setup()
    await session.login('admin@example.com', 'admin-pass')
    api.users[0].role = 'DENTIST'
    await session.recheck()
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_in', user: { role: 'DENTIST' } })

    api.users[0].sessionVersion += 1
    await session.recheck()
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'expired' })
  })
})

describe('sessão da API de prontuário: liberação clínica (uso do módulo de Prontuários)', () => {
  it('administrador não libera prontuários', async () => {
    const { session } = setup()
    await session.login('admin@example.com', 'admin-pass')
    await expect(session.unlockClinical('qualquer')).rejects.toMatchObject({ message: expect.stringContaining('Somente dentistas') })
  })

  it('senha clínica errada mantém o login; correta grava o token clínico próprio', async () => {
    const { session, values } = setup()
    await session.login('dentista@example.com', 'dent-pass')
    const { generation } = session.getSnapshot()

    await expect(session.unlockClinical('errada')).rejects.toMatchObject({ message: 'Senha clínica inválida.' })
    expect(session.getSnapshot().status).toBe('signed_in')

    await session.unlockClinical('clin-pass')
    expect(session.clinicalTokenFor(generation)).toMatch(/^clinical:2:/)
    expect(values.get(CLINICAL_API_STORAGE_KEYS.clinicalToken)).toMatch(/^clinical:2:/)
    expect(session.getSnapshot()).toMatchObject({ clinicalExpiresAt: 1_000_000 + 900_000 })
    expect([...values.values()].join(' ')).not.toContain('clin-pass')
  })

  it('401 no desbloqueio com a sessão revogada em outro lugar pede novo login', async () => {
    const { api, session } = setup()
    await session.login('dentista@example.com', 'dent-pass')
    api.users[1].sessionVersion += 1
    await expect(session.unlockClinical('clin-pass')).rejects.toMatchObject({ message: expect.stringContaining('Entre novamente') })
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_out', endReason: 'expired' })
  })

  it('bloquear remove a liberação na hora, preserva o login e invalida no servidor', async () => {
    const { api, session, values } = setup()
    await session.login('dentista@example.com', 'dent-pass')
    await session.unlockClinical('clin-pass')

    await expect(session.lockClinical()).resolves.toBe('confirmed')
    expect(values.has(CLINICAL_API_STORAGE_KEYS.clinicalToken)).toBe(false)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_in', clinicalExpiresAt: null })
    expect(api.users[1].clinicalVersion).toBe(1)
    expect(api.jsonReadsOn204()).toBe(0)
  })

  it('401 em rota clínica descarta só a liberação e confere a sessão de acesso', async () => {
    const { session, values } = setup()
    await session.login('dentista@example.com', 'dent-pass')
    await session.unlockClinical('clin-pass')
    const { generation } = session.getSnapshot()

    await session.clinicalUnauthorized(generation)
    expect(values.has(CLINICAL_API_STORAGE_KEYS.clinicalToken)).toBe(false)
    expect(session.getSnapshot()).toMatchObject({ status: 'signed_in', generation })
  })

  it('logout também remove a liberação clínica', async () => {
    const { session, values } = setup()
    await session.login('dentista@example.com', 'dent-pass')
    await session.unlockClinical('clin-pass')
    await session.logout()
    expect(values.size).toBe(0)
  })
})
