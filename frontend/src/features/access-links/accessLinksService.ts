import { clinicalApiBaseUrl, getClinicalApiSession } from '../../clinicalApi/clinicalApi'
import { resolveAccessLinksMode } from './adapter'
import type { AccessLinksAdapter, AccessLinksMode } from './adapter'
import { createHttpAccessLinksAdapter } from './httpAdapter'
import type { AccessLinksHttpConfig } from './httpAdapter'
import { createMockAccessLinksAdapter } from './mockAdapter'
import type { MockAccessLinksAdapter } from './mockAdapter'

// Decisão do time (lumina_odonto/docs/frontend/shared-session.md): o painel usa a segunda sessão, da API de
// prontuário, compartilhada com o módulo de Prontuários. A Agenda continua com a sessão legada.
// A configuração fica amarrada a uma geração da sessão: depois de sair, expirar ou trocar de conta, o token
// some para este adaptador e um 401 atrasado dele não encerra a sessão nova.
export function accessLinksHttpConfig(generation: number): AccessLinksHttpConfig {
  const session = getClinicalApiSession()
  return {
    baseUrl: clinicalApiBaseUrl(),
    getAccessToken: () => session.accessTokenFor(generation),
    onUnauthorized: () => session.expire(generation),
    onForbidden: () => {
      void session.recheck()
    },
  }
}

export function getAccessLinksMode(): AccessLinksMode {
  return resolveAccessLinksMode(import.meta.env.VITE_ACCESS_LINKS_MODE, import.meta.env.DEV)
}

let mockAdapter: MockAccessLinksAdapter | null = null
let httpAdapter: { generation: number; adapter: AccessLinksAdapter } | null = null

// Modo demonstrativo: instância única por aba, para as alterações persistirem enquanto a página não recarregar.
export function getMockAccessLinksAdapter(): MockAccessLinksAdapter {
  if (!mockAdapter) mockAdapter = createMockAccessLinksAdapter()
  return mockAdapter
}

// Modo API: um adaptador por sessão, para o cache de leituras nunca passar de uma conta para outra.
export function getHttpAccessLinksAdapter(generation: number): AccessLinksAdapter {
  if (!httpAdapter || httpAdapter.generation !== generation) {
    httpAdapter = { generation, adapter: createHttpAccessLinksAdapter(accessLinksHttpConfig(generation)) }
  }
  return httpAdapter.adapter
}

export function isMockAdapter(value: AccessLinksAdapter): value is MockAccessLinksAdapter {
  return value.mode === 'mock'
}
