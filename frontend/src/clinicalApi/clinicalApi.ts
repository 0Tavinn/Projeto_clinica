import { useSyncExternalStore } from 'react'
import { createClinicalApiSession } from './clinicalApiSession'
import type { ClinicalApiSession, ClinicalApiSessionState } from './clinicalApiSession'

const DEFAULT_CLINICAL_API_URL = 'http://localhost:18100/api/v1'

// Base da API de prontuário (lumina_odonto), com /api/v1. Usada por Vínculos e Prontuários.
export function clinicalApiBaseUrl(): string {
  return (import.meta.env.VITE_CLINICAL_API_URL ?? DEFAULT_CLINICAL_API_URL).replace(/\/$/, '')
}

let session: ClinicalApiSession | null = null

// Instância única por aba. Criada sob demanda para não tocar no sessionStorage durante a importação.
export function getClinicalApiSession(): ClinicalApiSession {
  if (!session) {
    session = createClinicalApiSession({ baseUrl: clinicalApiBaseUrl(), storage: window.sessionStorage })
  }
  return session
}

export function useClinicalApiSession(target: ClinicalApiSession = getClinicalApiSession()): ClinicalApiSessionState {
  return useSyncExternalStore(target.subscribe, target.getSnapshot)
}
