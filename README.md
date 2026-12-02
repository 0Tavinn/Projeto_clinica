# Lumina Odonto

Sistema de gestão para clínica odontológica desenvolvido no contexto das
disciplinas de Fábrica de Software e Extensão. O objetivo é formar uma base
segura e organizada para a equipe administrar o acesso ao sistema e os
cadastros de pacientes.

Este README descreve somente o que está disponível no repositório nesta etapa.
Funcionalidades planejadas não devem ser tratadas como concluídas.

## Estado atual

O projeto contém uma API FastAPI, uma interface React/TypeScript e um schema
PostgreSQL. Os fluxos existentes incluem autenticação, equipe, pacientes,
dentistas, agenda e prontuários/evoluções.

## Funcionalidades implementadas

- Health check público em `GET /health`.
- Login OAuth2 Password com JWT de acesso e renovação de sessão.
- Consulta do usuário autenticado.
- Perfis `ADMINISTRATOR`, `RECEPTIONIST` e `DENTIST`.
- Cadastro de usuários, restrito a administradores.
- Listagem de usuários por clínica e consulta dos dentistas.
- Cadastro, listagem, consulta, edição e inativação lógica de pacientes.
- Agenda de consultas com filtros e controle de status.
- Prontuários e rascunhos de evolução clínica com finalização.
- Interface web para os fluxos de gestão disponíveis.
- Isolamento por clínica e validação dos dados de entrada.
- Documentação interativa da API via Swagger/OpenAPI.
- Testes automatizados da API com SQLite em memória.

## Permissões confirmadas

| Ação | Administrador | Recepcionista | Dentista |
|---|:---:|:---:|:---:|
| Login, refresh e consulta do próprio usuário | Sim | Sim | Sim |
| Listar e cadastrar usuários | Sim | Não | Não |
| Consultar dentistas da clínica | Sim | Sim | Não |
| Listar e consultar pacientes | Sim | Sim | Sim |
| Cadastrar e editar pacientes | Sim | Sim | Sim |
| Inativar pacientes | Sim | Sim | Não |
| Consultar agenda | Sim | Sim | Sim |
| Criar, remarcar e cancelar consultas | Sim | Sim | Não |
| Acessar prontuários e evoluções clínicas | Não | Não | Sim |

O acesso clínico do dentista é limitado a pacientes com consulta associada ao
seu perfil (em qualquer situação) ou com evolução anteriormente registrada por
ele. Criar uma evolução também exige um desses vínculos.

O paciente não possui acesso ao sistema. A exclusão pela API é lógica: o
registro recebe `is_active = false` e não é apagado fisicamente.

Dentistas podem atualizar a situação das próprias consultas conforme as
transições permitidas pela API. As demais ações da agenda e as permissões
detalhadas estão descritas no [contrato da API](docs/api-integration.md).

## Pontos ainda não implementados

IA e métricas financeiras não têm implementação disponível. O schema PostgreSQL
é provisionado pelo `database/schema.sql`; as migrations Alembic antigas ainda
não foram alinhadas e não devem ser executadas.

## Início rápido

Requisitos: Docker Compose, Node.js e npm. Em um terminal, a partir da raiz do
repositório, crie a configuração local e defina uma senha de banco e uma chave
JWT fortes no arquivo `backend/.env`:

```bash
cp backend/.env.example backend/.env
python -c "import secrets; print(secrets.token_urlsafe(64))"
```

Use um valor gerado para `SECRET_KEY` e outro para `POSTGRES_PASSWORD`. Depois,
inicie o PostgreSQL e a API:

```bash
cd backend
docker compose up --build
```

Em outro terminal, crie os dados locais de demonstração:

```bash
cd backend
docker compose exec api python -m scripts.seed
```

O seed cria dados de demonstração para a clínica, equipe, dentistas, pacientes
e agenda. As credenciais do administrador são `admin@clinica.demo` /
`Admin@123`; use-as somente em ambiente local e troque-as antes de qualquer
uso real.

Em um terceiro terminal, inicie a interface:

```bash
cd frontend
npm ci
npm run dev
```

A interface usa `http://localhost:8000/api/v1` por padrão. O endereço da
interface e a URL da API podem variar conforme a configuração local.
O Compose aplica `backend/database/schema.sql` somente quando inicializa um
volume PostgreSQL vazio; alterações posteriores no banco exigem uma estratégia
de migração. As portas dos containers ficam limitadas a `localhost`. Não
execute `alembic upgrade head` com as migrations atuais.

## Tecnologias utilizadas

- Python 3.11 ou 3.12 e FastAPI;
- React, TypeScript e Vite;
- SQLAlchemy e Psycopg para acesso ao PostgreSQL;
- Pydantic para validação de dados;
- JWT, OAuth2 Password Bearer e Argon2 para autenticação e senhas;
- Pytest e HTTPX nos testes;
- Swagger/OpenAPI disponibilizado pelo FastAPI;
- Git e GitHub para versionamento.

## Estrutura atual do repositório

```text
backend/                    # API FastAPI, schema PostgreSQL, testes e scripts
  app/                       # Rotas, regras de negócio, modelos e segurança
  database/schema.sql        # Estrutura de referência do PostgreSQL
  tests/                     # Testes automatizados
frontend/                    # Interface React/TypeScript
docs/                        # Documentação técnica e materiais da Sprint 4
README.md                    # Visão geral do projeto
```

## Documentação técnica

- [Contrato de integração da API](docs/api-integration.md)
- [Guia de desenvolvimento local](docs/development.md)
- [Arquitetura](docs/architecture.md)
- [Banco de dados](docs/database.md)
- [Planejamento da Sprint 4](docs/sprint/sprint-04.md)

## Swagger da API

Com a API local em execução, acesse:

- Swagger: <http://localhost:8000/docs>
- OpenAPI JSON: <http://localhost:8000/openapi.json>
- Health check: <http://localhost:8000/health>

As instruções de ambiente e inicialização da API e da interface estão no
[guia de desenvolvimento](docs/development.md).

Para validar as alterações, execute `python -m pytest -q` em `backend/` e
`npm run build` em `frontend/`.

## Equipe

- Caio Cesar
- Cassiano Augusto Brito de Souza
- João Vitor Lima Rocha
- Luiz Otávio de Souza Azevedo
- Paulo Sérgio Barros de Souza
- Tarcísio Alves Viana Costa Filho

## Aviso

Este é um projeto acadêmico. Antes de qualquer uso com dados reais de
pacientes, são indispensáveis avaliação de segurança, adequação à LGPD e
validação jurídica.
