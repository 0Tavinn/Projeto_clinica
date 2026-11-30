# Painel de vínculos de pacientes (frontend)

Painel exclusivo do administrador da própria clínica para gerenciar o acesso clínico dentista ↔ paciente:
listar dentistas, ver pacientes vinculados, desvincular (revogar) e vincular (conceder ou reativar).
Referência visual: Guia Caio v1.1 (22/11/2026), telas 01 a 23 do Figma "Administrador — Gestão de vínculos".
Contrato da API: `lumina_odonto/docs/frontend/administrative-links.md` na branch `fix/prontuario-correcoes-qa`.

## Modos

| Variável | Valor | Comportamento |
| --- | --- | --- |
| `VITE_ACCESS_LINKS_MODE` | `mock` | Dados fictícios em memória, latência simulada, banner "Modo demonstrativo". |
| | `api` | API `lumina_odonto` real (`httpAdapter.ts`). |
| | não definido | `mock` em `npm run dev`; `api` no build de produção. |
| `VITE_CLINICAL_API_URL` | URL com `/api/v1` | Base da API de prontuário no modo `api` (a mesma do módulo de Prontuários). Padrão `http://localhost:18100/api/v1`. |

A escolha é feita uma vez; um erro HTTP nunca recorre ao mock.

Banner do modo demonstrativo: cenários (padrão, clínica sem dentistas, falha ao carregar dentistas/vínculos uma vez,
nenhum elegível), "Próxima operação" (concluir, falhar sem alterar, conflito, resposta perdida) e "Restaurar dados".

## Sessão

Decisão do time (`lumina_odonto/docs/frontend/shared-session.md`, commit `4fda691`): a Agenda continua na API
legada de `backend/` (`VITE_API_URL`, porta 8000). Vínculos e Prontuários usam uma **segunda sessão**, da
`lumina_odonto` (porta 18100), com login próprio. O cliente dessa sessão fica em `src/clinicalApi/` (ver o README de lá).

- No modo `api`, `AccessLinksPage` envolve o painel em `<ClinicalApiGate requiredRole="ADMINISTRATOR">`. O portão
  pede o segundo login, confere `/auth/me` ao voltar ou recarregar e recusa contas sem perfil de administrador.
  O modo `mock` não usa o portão.
- `accessLinksService.ts` cria um adaptador HTTP **por geração** da sessão. Depois de sair, expirar ou trocar de conta,
  o token some para o adaptador antigo e o cache de leituras (10 s) não passa de uma conta para outra.
- 401 encerra a sessão (só se ainda for a mesma geração), e o portão volta ao login. 403 faz o portão conferir o
  perfil de novo. Os dois avisos saem uma vez por operação, mesmo quando a operação lê várias rotas.
- "Sair" no app principal também encerra esta sessão (`App.tsx`, `endLocalSession`), em segundo plano.
- Sem refresh: 30 min depois do login, a próxima ação leva a um novo login.
- O Vite roda com `strictPort` na 5173, porque a `lumina_odonto` só libera CORS para essa origem.

## Como o contrato foi mapeado

| Operação do painel | Rotas | Observação |
| --- | --- | --- |
| Listar dentistas | `GET /dentists` + `GET /access-links` (todas as páginas) | Contagem ativa calculada no navegador; inclui inativos. |
| Pacientes vinculados | `GET /access-links?dentist_id=` | Filtra `status === 'ACTIVE'`; os `REVOKED` continuam no servidor. |
| Opções de vincular | `GET /patients` + `GET /access-links?dentist_id=` + `GET /dentists/{id}` | Revogado → reativável; inativo → indisponível. CPF/contatos são descartados. |
| Vincular | `POST /admin/access` `GRANTED` ou `REACTIVATED` | A ação vem da opção escolhida; nunca é trocada automaticamente. |
| Desvincular | `POST /admin/access` `REVOKED` | Identifica o vínculo pelo par `patient_id` + `dentist_id`. |

A resposta da escrita (`{link_id, action}`) só confirma: a tela ajusta a linha/contagem e reconsulta em seguida.

Erros (`AccessLinkError.kind`):

| HTTP | Tipo | Tela |
| --- | --- | --- |
| 401 (e sem sessão, sem enviar nada) | `confirmed_failure` | Volta ao login da API de prontuário. |
| 403 em leitura, outros 4xx | `confirmed_failure` | Mensagem e nova tentativa. |
| 403 em escrita, 409, 404, 422 | `conflict` | "Nada foi alterado" e só "Atualizar lista" (repetir daria o mesmo erro). |
| 5xx, rede, tempo esgotado (15 s) | `unknown_outcome` | "Não foi possível confirmar" e só "Atualizar lista". |

O corpo de erro (`detail`) não é exibido; as mensagens são próprias.

## Limitações do contrato atual

- Sem `q`, sem total e sem contagem por dentista: as listas são lidas em páginas de 100 até o fim
  (teto de 5.000 registros por lista) e filtradas no navegador. A contagem por dentista lê todos os vínculos da clínica.
- Leituras ficam em cache por 10 s para não reler tudo a cada tecla; qualquer escrita limpa o cache.
- `/patients` devolve CPF, telefone, e-mail e endereço, embora o seletor só precise de nome e prontuário.
- A API não informa se o dentista tem senha clínica e não usa isso para recusar concessão: `canReceiveLinks = isActive`.
- Histórico do vínculo (`GET /access-events`) existe na API, mas não tem tela.

## Estrutura

- `adapter.ts`: contrato `AccessLinksAdapter` e `AccessLinkError` (`confirmed_failure`, `conflict`, `unknown_outcome`).
- `accessLinksService.ts`: escolha do modo e adaptador HTTP por geração da sessão da API de prontuário.
- `httpAdapter.ts`: API real. `mockAdapter.ts` / `mockData.ts`: modo demonstrativo. `search.ts`: pesquisa local.
- `accessLinksReducer.ts`: estado puro (descarte de respostas antigas, avisos, contagem total × linhas filtradas, fases).
- `useAccessLinks.ts`: carregamentos, debounce de pesquisa e operações sem envio duplicado.
- Telas: `DentistList`, `LinkedPatientList`, `RevokeLinkDialog`, `GrantLinkDialog`, `DemoModeBanner`, `AccessLinksPage`.
- Testes: `httpAdapter.test.ts` (API falsa com o contrato), `mockAdapter.test.ts`, `accessLinksReducer.test.ts`.
