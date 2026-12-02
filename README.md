# Bom Cheiro — Sistema de Gestão e Agendamento

Aplicação administrativa (clientes não fazem autoagendamento). Inclui clientes, agenda com confirmação manual, duas equipes, lançamentos financeiros e lista de lembretes de retorno.

## Requisitos
- Node.js 20+
- PostgreSQL 14+
- Conta Render e GitHub para publicação

## Rodar localmente
1. Instale Node.js e PostgreSQL.
2. Crie um banco chamado `bomcheiro`.
3. Copie `.env.example` para `.env` e ajuste `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_USER` e `ADMIN_PASSWORD`.
4. Execute:
   ```bash
   npm install
   npm start
   ```
5. Abra http://localhost:3000.

O schema e as equipes Equipe 1 e Equipe 2 são criados automaticamente na primeira inicialização.

## Publicar na Render
1. Envie esta pasta para um repositório GitHub.
2. Na Render, selecione **New + > Blueprint** e conecte o repositório que contém `render.yaml`.
3. O Blueprint cria o serviço web e o PostgreSQL. O plano configurado é pago; revise os valores exibidos pela Render antes de confirmar.
4. Preencha `ADMIN_USER` e `ADMIN_PASSWORD` nas variáveis solicitadas. Use uma senha forte e exclusiva.
5. Aguarde o deploy e abra a URL `onrender.com` gerada.
6. Faça login com o usuário e senha definidos.

Se preferir criar os recursos manualmente: crie um PostgreSQL, crie um Web Service Node, configure `DATABASE_URL` com a Internal Database URL do banco, `NODE_ENV=production`, `SESSION_SECRET`, `ADMIN_USER` e `ADMIN_PASSWORD`; build command `npm install`; start command `npm start`.

## Domínio próprio
Depois de publicar, adicione o domínio/subdomínio na configuração do serviço Render e configure os registros DNS indicados pela Render no provedor do domínio.

## Como usar
- Cadastre os clientes em **Clientes**.
- Crie serviços em **Agendamentos**. Eles entram como `solicitado`.
- Depois de combinar com o cliente, altere o status para `confirmado`.
- Selecione Equipe 1 ou Equipe 2 no cadastro.
- Registre receitas e despesas em **Financeiro**.
- Defina a data de retorno no agendamento. A lista aparece em **Lembretes de retorno**.

## WhatsApp
O botão abre uma conversa `wa.me` com o telefone cadastrado. O sistema não envia mensagens automaticamente e não usa a API oficial do WhatsApp. Para mensagens automáticas, lembretes programados e templates, será necessário configurar WhatsApp Business Platform/Cloud API e suas credenciais.

## Importante antes de usar com clientes reais
- Troque as credenciais padrão e mantenha os segredos somente nas variáveis de ambiente.
- Configure backups do PostgreSQL na Render.
- Restrinja o acesso ao painel; cada pessoa com acesso administrativo pode consultar dados pessoais e financeiros.
- A interface inicial não implementa controle de permissões por funcionário, edição/exclusão de lançamentos, nem bloqueio automático de conflito de horários. Esses itens são recomendados antes de uma operação com várias pessoas.
- Não armazene dados de cartão ou informações sensíveis desnecessárias.
