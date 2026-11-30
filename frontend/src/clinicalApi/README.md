# Cliente da API de prontuário (sessão compartilhada)

Segunda sessão do app, na API `lumina_odonto` (porta 18100), usada por **Vínculos** (Caio) e **Prontuários** (Otávio).
A Agenda continua com a sessão da API legada (`backend/`, porta 8000): os logins, os tokens e as chaves são separados.
Contrato: `lumina_odonto/docs/frontend/shared-session.md` (branch `fix/prontuario-correcoes-qa`, commit `4fda691`).

## Arquivos

| Arquivo | O que tem |
| --- | --- |
| `clinicalApiSession.ts` | `createClinicalApiSession()`: estado, login, `restore`, logout, `unlock`/`lock` clínico. Sem React; `fetch` e `Storage` são injetáveis. |
| `clinicalApi.ts` | Instância única por aba (`getClinicalApiSession()`), `clinicalApiBaseUrl()` e o hook `useClinicalApiSession()`. |
| `ClinicalApiGate.tsx` | Portão reaproveitável: conferência de sessão, formulário do segundo login, recusa por perfil e barra "Sair". |
| `clinicalApiSession.test.ts` | Testes do cliente (`npm test`). |

## Como usar num módulo

```tsx
<ClinicalApiGate requiredRole="DENTIST" moduleName="Prontuários">
  <MeuModulo />
</ClinicalApiGate>
```

O portão remonta os filhos a cada troca de sessão (`key = generation`), então os dados e as respostas da sessão
anterior são descartados sozinhos. A conferência do perfil é só para a interface: quem decide a permissão é o servidor.

Dentro do módulo, amarre as requisições à geração que estava ativa quando a tela abriu:

```ts
const session = getClinicalApiSession()
const state = useClinicalApiSession()
const generation = state.generation

const accessToken = session.accessTokenFor(generation)   // rotas de acesso
const clinicalToken = session.clinicalTokenFor(generation) // rotas clínicas (null = precisa desbloquear)
// Os dois devolvem null se a sessão já mudou: nesse caso, não envie a requisição.
```

| Situação | Chame |
| --- | --- |
| 401 numa rota de acesso | `session.expire(generation)`: limpa tudo e o portão volta ao login. |
| 401 numa rota clínica | `await session.clinicalUnauthorized(generation)`: descarta só a liberação e confere `/auth/me`. |
| 403 | `void session.recheck()`: confere o perfil de novo. Não repita escritas. |
| Desbloquear prontuários | `await session.unlockClinical(senhaClinica)`. A mensagem de erro já vem pronta para a tela. |
| Bloquear prontuários | `await session.lockClinical()`: limpa a liberação local mesmo se o servidor falhar. |

Uma chamada com geração antiga é ignorada. Assim, um 401 atrasado de uma conta anterior não derruba a sessão atual.

## Estados

`getSnapshot()` devolve:

- `unknown`: há token guardado, mas `/auth/me` ainda não confirmou. O portão chama `restore()`.
- `signed_out`, com `endReason`: `expired` (o servidor recusou), `logged_out` (o usuário saiu) ou
  `logout_unconfirmed` (os dados locais foram limpos, mas o servidor não confirmou a revogação).
- `signed_in`, com `user`, `accessExpiresAt` e `clinicalExpiresAt`. Os prazos são estimados a partir de `expires_in`
  e servem só para informar o usuário: quem decide a validade é o servidor.

`generation` aumenta a cada login, saída ou expiração.

## Saída

`logout()` limpa o estado local **antes** de chamar `POST /auth/logout`, para as telas fecharem na hora.
O resultado é `confirmed` (204), `already_ended` (401), `unconfirmed` (rede ou 5xx) ou `no_session`.
O "Sair" do app principal também chama `logout()` (`App.tsx`, `endLocalSession`).

## Chaves no sessionStorage

`lumina.clinical_api.access_token`, `lumina.clinical_api.access_expires_at`,
`lumina.clinical_api.clinical_token` e `lumina.clinical_api.clinical_expires_at`.
O cliente nunca lê nem grava as chaves da sessão legada (`src/api.ts`).

## Configuração e limites

- `VITE_CLINICAL_API_URL`: base com `/api/v1`. Padrão `http://localhost:18100/api/v1`.
- O Vite roda com `strictPort` na 5173, porque a `lumina_odonto` só libera CORS para essa origem.
- Não há refresh: o acesso vale 30 min e a liberação clínica, 15 min. Depois disso, é preciso entrar ou desbloquear de novo.
- Senhas, tokens e respostas nunca vão para o console.
