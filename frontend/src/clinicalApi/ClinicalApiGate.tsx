import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { KeyRound, LogOut, ShieldAlert } from 'lucide-react'
import { Button } from '../components/ui'
import { getClinicalApiSession, useClinicalApiSession } from './clinicalApi'
import type { ClinicalApiRole, SessionEndReason } from './clinicalApiSession'
import './clinical-api.css'

const ROLE_LABELS: Record<ClinicalApiRole, string> = {
  ADMINISTRATOR: 'administrador',
  RECEPTIONIST: 'recepção',
  DENTIST: 'dentista',
}

const END_MESSAGES: Record<SessionEndReason, { tone: 'info' | 'warning'; text: string }> = {
  expired: {
    tone: 'warning',
    text: 'Sua sessão na API de prontuário terminou ou foi encerrada em outro lugar. Entre novamente para continuar.',
  },
  logged_out: { tone: 'info', text: 'Você saiu da API de prontuário.' },
  logout_unconfirmed: {
    tone: 'warning',
    text: 'Seus dados foram removidos deste navegador, mas a API não confirmou o encerramento da sessão no servidor.',
  },
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatTime(instant: number): string {
  return new Date(instant).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function GateState({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <section className="panel clinical-gate-state" role="status">
      <h2>{title}</h2>
      <p>{message}</p>
      {action}
    </section>
  )
}

function ClinicalApiLogin({ moduleName, endReason }: { moduleName: string; endReason: SessionEndReason | null }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const mounted = useRef(true)
  const notice = endReason ? END_MESSAGES[endReason] : null

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError('')
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError('Informe um e-mail válido.')
      return
    }
    if (!password) {
      setError('Informe sua senha.')
      return
    }
    setSubmitting(true)
    try {
      // Em caso de sucesso o portão troca de tela e este formulário desmonta.
      await getClinicalApiSession().login(email.trim(), password)
    } catch (loginError) {
      if (!mounted.current) return
      setError(errorMessage(loginError, 'Não foi possível entrar na API de prontuário.'))
      setPassword('')
      setSubmitting(false)
    }
  }

  return (
    <section className="panel clinical-login" aria-labelledby="clinical-login-title">
      <div className="clinical-login-heading">
        <span className="clinical-login-icon" aria-hidden="true"><KeyRound size={20} /></span>
        <div>
          <h2 id="clinical-login-title">Entrar na API de prontuário</h2>
          <p>
            {moduleName} usa um acesso separado da Agenda. Entre com sua conta da API de prontuário;
            a sessão da Agenda continua como está.
          </p>
        </div>
      </div>
      {notice && <p className={`clinical-notice ${notice.tone}`} role="status">{notice.text}</p>}
      <form className="clinical-login-form" onSubmit={submit} noValidate>
        <label>
          E-mail
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="username"
            disabled={submitting}
            required
          />
        </label>
        <label>
          Senha
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            disabled={submitting}
            required
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" disabled={submitting}>{submitting ? 'Entrando…' : 'Entrar'}</Button>
      </form>
    </section>
  )
}

// Portão dos módulos que usam a API de prontuário. Vínculos usa ADMINISTRATOR; Prontuários (Otávio) usa DENTIST.
// O perfil é conferido aqui só para a interface: a permissão efetiva continua no servidor.
// Os filhos remontam a cada troca de sessão (key = geração), descartando dados e respostas da sessão anterior.
export function ClinicalApiGate({
  requiredRole,
  moduleName,
  children,
}: {
  requiredRole: ClinicalApiRole
  moduleName: string
  children: ReactNode
}) {
  const session = getClinicalApiSession()
  const state = useClinicalApiSession(session)
  const [restoreError, setRestoreError] = useState('')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (state.status !== 'unknown') return
    let active = true
    setRestoreError('')
    session.restore().catch((error: unknown) => {
      if (active) setRestoreError(errorMessage(error, 'Não foi possível conferir sua sessão na API de prontuário.'))
    })
    return () => {
      active = false
    }
  }, [session, state.status, restoreAttempt])

  async function leave() {
    if (leaving) return
    setLeaving(true)
    try {
      // O estado local é limpo antes da chamada; o resultado (confirmado ou não) aparece na tela de login.
      await session.logout()
    } finally {
      setLeaving(false)
    }
  }

  if (state.status === 'unknown') {
    return restoreError ? (
      <GateState
        title="Não foi possível conferir a sessão"
        message={restoreError}
        action={<Button variant="secondary" onClick={() => setRestoreAttempt((value) => value + 1)}>Tentar novamente</Button>}
      />
    ) : (
      <GateState title="Conferindo sessão" message="Conferindo sua sessão na API de prontuário…" />
    )
  }

  if (state.status === 'signed_out') {
    return <ClinicalApiLogin moduleName={moduleName} endReason={state.endReason} />
  }

  const { user } = state
  if (user.role !== requiredRole) {
    return (
      <section className="panel clinical-gate-state" role="alert">
        <h2><ShieldAlert size={20} aria-hidden="true" /> Esta conta não pode acessar {moduleName}</h2>
        <p>
          Você entrou na API de prontuário como {user.fullName} ({user.email}), com perfil de {ROLE_LABELS[user.role]}.
          {' '}{moduleName} exige perfil de {ROLE_LABELS[requiredRole]}.
        </p>
        <Button variant="secondary" onClick={() => void leave()} disabled={leaving}>
          <LogOut size={17} /> Sair e entrar com outra conta
        </Button>
      </section>
    )
  }

  return (
    <>
      <div className="clinical-session-bar">
        <p>
          API de prontuário: <b>{user.fullName}</b> <span>({user.email})</span>
          {state.accessExpiresAt !== null && (
            <span className="clinical-session-expiry"> · sessão válida até cerca de {formatTime(state.accessExpiresAt)}</span>
          )}
        </p>
        <Button variant="ghost" onClick={() => void leave()} disabled={leaving}>
          <LogOut size={17} /> Sair da API de prontuário
        </Button>
      </div>
      <div key={state.generation} className="clinical-gate-content">{children}</div>
    </>
  )
}
