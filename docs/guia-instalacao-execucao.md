# Lumina Odonto
## Guia de instalação e execução

**Edição:** dezembro de 2026
**Plataforma recomendada neste guia:** Windows 10/11 com Docker Desktop
**Alternativa:** execução local com Python, PostgreSQL e Node.js

Este guia explica como preparar o ambiente, iniciar o sistema, carregar dados de
demonstração e executar as verificações disponíveis. O caminho com Docker
Compose é o recomendado para uma primeira execução.

> **Importante:** este é um projeto acadêmico. Use somente dados fictícios e
> ambientes locais autorizados. Antes de qualquer uso com dados reais de
> pacientes, são necessárias avaliação de segurança, adequação à LGPD e
> validação jurídica. Não use as credenciais de demonstração fora do ambiente
> local.

## 1. O que será iniciado

| Componente | Tecnologia | Endereço local |
|---|---|---|
| Interface web | React, TypeScript e Vite | <http://localhost:5173> |
| API | FastAPI | <http://localhost:8000> |
| Documentação interativa | Swagger / OpenAPI | <http://localhost:8000/docs> |
| Verificação de disponibilidade | Health check | <http://localhost:8000/health> |
| Banco de dados | PostgreSQL 18 | `localhost:5432` |

O Compose publica as portas somente na máquina local. O front-end usa
`http://localhost:8000/api/v1` como URL padrão da API.

## 2. Pré-requisitos

Para a execução recomendada:

- Windows 10 ou 11;
- Git, caso vá clonar o repositório;
- Docker Desktop instalado e iniciado, com suporte a Linux containers e Docker
  Compose;
- conexão à internet na primeira construção das imagens.

Não é necessário instalar Python, Node.js ou PostgreSQL no Windows para usar o
Compose. Para execução local sem Docker, consulte a seção 7.

## 3. Obter o projeto

Se o repositório já estiver aberto no computador, use a pasta existente. Caso
contrário, clone-o e entre na pasta do projeto:

```powershell
git clone https://github.com/0Tavinn/Projeto_clinica.git
Set-Location .\Projeto_clinica
```

Confirme que o Docker Desktop está em execução antes de prosseguir.

## 4. Configurar segredos locais

No PowerShell, a partir da raiz do projeto:

```powershell
Copy-Item .\backend\.env.example .\backend\.env
notepad .\backend\.env
```

No arquivo `backend\.env`, configure pelo menos:

```dotenv
POSTGRES_PASSWORD=SUBSTITUA_POR_UMA_SENHA_FORTE
SECRET_KEY=SUBSTITUA_POR_UMA_CHAVE_ALEATORIA_LONGA
```

Use uma senha de banco longa, composta por letras, números, hífen ou
underscore. Como a senha também é inserida na URL PostgreSQL pelo Compose,
evite caracteres que precisem de codificação na URL. Gere uma chave secreta
aleatória e exclusiva para o ambiente; por exemplo, com Python instalado:

```powershell
py -3.12 -c "import secrets; print(secrets.token_urlsafe(48))"
```

Copie o valor gerado para `SECRET_KEY`. Não reutilize exemplos ou chaves de
outros ambientes. Salve o `.env` e mantenha-o privado: ele contém segredos e
não deve ser enviado ao Git.

As demais variáveis do exemplo já definem o banco, o usuário de banco, o
algoritmo JWT, a duração dos tokens, as origens CORS locais e o limite de
tentativas de login. O Compose define sua própria configuração de conexão para
os containers.

## 5. Iniciar com Docker Compose

Abra um PowerShell na raiz do projeto e execute:

```powershell
Set-Location .\backend
docker compose up --build
```

Na primeira execução, o Docker baixa as imagens, constrói a API e o front-end,
inicia o PostgreSQL e aguarda o banco ficar disponível antes de iniciar a API.
Mantenha esse terminal aberto. A primeira inicialização pode demorar alguns
minutos.

O arquivo `database\schema.sql` é aplicado automaticamente somente quando o
volume PostgreSQL é criado vazio pela primeira vez. Aguarde os serviços
iniciarem sem erros antes de abrir a interface.

### Criar dados fictícios de demonstração

Com os serviços em execução, abra um segundo PowerShell:

```powershell
Set-Location C:\caminho\para\Projeto_clinica\backend
docker compose exec api python -m scripts.seed
```

Substitua o caminho pelo local real do projeto. O seed cria ou reaproveita
dados de demonstração para clínica, equipe, dentistas, pacientes e agenda.
Ele altera o banco; não o execute em uma base compartilhada sem autorização.

Credenciais padrão do administrador local:

```text
E-mail: admin@clinica.demo
Senha:  Admin@123
```

Essas credenciais são públicas e previsíveis. Use-as somente para demonstração
local. Os demais usuários de demonstração também usam credenciais fixas no
script; não reutilize nenhuma delas fora desse contexto.

## 6. Acessar e validar a aplicação

1. Abra <http://localhost:5173>.
2. Entre com as credenciais locais de demonstração, se o seed foi executado.
3. Para explorar a API, abra <http://localhost:8000/docs>.
4. Verifique a disponibilidade da API em <http://localhost:8000/health>.

O health check confirma que o processo da API está ativo; não verifica a
conexão com o banco. Para testar fluxos protegidos, use o login no Swagger ou
na interface. A rota de login da API utiliza formulário OAuth2, mas o Swagger
trata esse formato automaticamente.

### Executar os testes

Em outro PowerShell, a partir da raiz do projeto:

```powershell
Set-Location .\backend
python -m pytest -q
```

Os testes do back-end usam SQLite em memória; eles não validam a instalação
PostgreSQL do Compose.

Para validar tipos e gerar a versão de produção do front-end:

```powershell
Set-Location C:\caminho\para\Projeto_clinica\frontend
npm ci
npm run build
```

O `npm ci` é necessário somente se as dependências ainda não estiverem
instaladas no ambiente local.

## 7. Execução local sem Docker (opcional)

Esta alternativa exige Python 3.11 ou 3.12, PostgreSQL instalado e Node.js
compatível com o Vite do projeto. O arquivo `backend\.python-version` fixa
Python 3.12.14. Evite iniciar simultaneamente um PostgreSQL local e o serviço
Docker se ambos tentarem usar a porta `5432`.

### 7.1 Criar e preparar o banco

Inicie o serviço PostgreSQL e, em um terminal que tenha os utilitários
PostgreSQL no `PATH`, crie um usuário e um banco vazios. Troque o marcador da
senha por uma senha local forte composta por letras, números, hífen ou
underscore:

```powershell
psql -U postgres -c "CREATE ROLE clinic_app WITH LOGIN PASSWORD 'SENHA_LOCAL';"
psql -U postgres -c "CREATE DATABASE clinic_management OWNER clinic_app;"
```

Aplique o schema somente ao banco novo e vazio:

```powershell
Set-Location C:\caminho\para\Projeto_clinica\backend
psql -h 127.0.0.1 -U clinic_app -d clinic_management -f .\database\schema.sql
```

O schema cria a estrutura e a extensão PostgreSQL necessária à prevenção de
conflitos de horário. Não o reaplique em uma base existente sem avaliar o
impacto e fazer backup.

### 7.2 Instalar e iniciar a API

No PowerShell, a partir de `backend`:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
```

Se o PowerShell bloquear a ativação do ambiente, permita a execução apenas
nesta janela e tente novamente:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

Configure as variáveis para a sessão atual. A senha inserida em `DATABASE_URL`
deve estar codificada para URL quando contiver caracteres especiais:

```powershell
$env:ENVIRONMENT = "development"
$env:DEBUG = "false"
$env:DATABASE_URL = "postgresql+psycopg://clinic_app:SENHA_URL_ENCODED@127.0.0.1:5432/clinic_management"
$env:SECRET_KEY = "SUA_CHAVE_ALEATORIA_LONGA"
$env:CORS_ORIGINS = "http://localhost:5173,http://localhost:3000"
```

Inicie a API:

```powershell
python -m uvicorn app.main:app --reload
```

Para os dados de demonstração, abra outro terminal, ative o mesmo ambiente,
configure as variáveis de banco e segredo também nesse terminal e execute:

```powershell
Set-Location C:\caminho\para\Projeto_clinica\backend
.\.venv\Scripts\Activate.ps1
python -m scripts.seed
```

### 7.3 Instalar e iniciar o front-end

Em outro PowerShell:

```powershell
Set-Location C:\caminho\para\Projeto_clinica\frontend
npm ci
npm run dev
```

Abra o endereço local informado pelo Vite, normalmente
<http://localhost:5173>. Mantenha os terminais da API e do front-end abertos
enquanto estiver usando a aplicação.

## 8. Parar os serviços e preservar os dados

Para parar a execução em primeiro plano, pressione `Ctrl+C` no terminal do
Compose. Para parar os containers a partir de `backend`:

```powershell
docker compose down
```

Esse comando preserva os volumes nomeados, incluindo o banco e os anexos
clínicos. **Não use `docker compose down -v`** se quiser manter os dados:
remover os volumes apaga permanentemente essas informações.

Para iniciar novamente:

```powershell
docker compose up
```

O schema de inicialização não é reaplicado a volumes existentes. Atualizações
de estrutura precisam de um procedimento de migração compatível com a versão
instalada.

## 9. Solução de problemas comuns

| Sintoma | Verificação |
|---|---|
| Compose informa que falta `POSTGRES_PASSWORD` ou `SECRET_KEY` | Confira se `backend\.env` existe e se os dois valores foram preenchidos. Execute o Compose com `backend` como diretório atual. |
| Docker não responde | Inicie o Docker Desktop e confirme que está usando Linux containers. |
| Porta `5432`, `8000` ou `5173` ocupada | Encerre o processo que já a utiliza ou ajuste cuidadosamente a configuração de portas. |
| Front-end não conecta à API | Confirme que API e front-end estão ativos e que a URL base é `http://localhost:8000/api/v1`. |
| Login de demonstração falha | Execute o seed no banco correto e confira se a API está conectada a esse mesmo banco. |
| Alterações recentes do schema não aparecem | O schema inicial só roda em volume vazio. Não apague volumes com dados para forçar sua reaplicação. Use uma migração revisada. |
| `alembic upgrade head` sugerido por alguma instrução | Não execute: as migrations Alembic atuais não estão alinhadas ao schema usado pelo projeto. |

## 10. Segurança e limitações

- Use exclusivamente dados fictícios em desenvolvimento.
- Não compartilhe o arquivo `.env`, tokens, senhas ou dumps do banco.
- Mantenha `DEBUG=false` e segredos exclusivos; as configurações atuais são
  voltadas a desenvolvimento local, não uma implantação de produção.
- O seed contém credenciais fixas e previsíveis para demonstração.
- O Compose protege o acesso às portas limitando-as a `localhost`, mas isso não
  substitui controles de segurança para uma implantação real.
- O projeto alerta que as migrations Alembic existentes não estão alinhadas;
  não execute `alembic upgrade head`.
- Consulte também o [guia de desenvolvimento](./development.md), o
  [contrato da API](./api-integration.md) e o
  [README principal](../README.md).
