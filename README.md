# Fila de Mensagens — versão Supabase

App de fila de mensagens para prospecção de clientes pelo WhatsApp, agora com
login de verdade e dados na nuvem: cada vendedor cria a conta com e-mail e
senha, e a base dele (clientes, fila, modelos, contador e meta) fica no
Supabase, separada dos outros vendedores pelas regras de segurança (RLS).
Dá para entrar de qualquer celular ou PC e continuar de onde parou.

## Arquivos

- `index.html` — estrutura da página
- `styles.css` — visual
- `app.js` — lógica e telas (fila, clientes, importar, modelos, ajustes)
- `supabase-config.js` — URL do projeto e chave pública do Supabase
- `README.md` — este arquivo

Não precisa instalar nada nem rodar build: é um site estático que usa a
biblioteca oficial do Supabase via CDN.

## Como subir no GitHub Pages (substituindo a versão antiga)

1. No repositório do GitHub Pages, substitua `index.html`, `styles.css`,
   `app.js` e `README.md` pelos arquivos desta pasta e **adicione** o
   `supabase-config.js` (arquivo novo).
2. Faça commit/push na branch que o GitHub Pages publica.
3. Espere 1–2 minutos e abra o site. Se aparecer a versão antiga, é cache:
   recarregue com Ctrl+Shift+R ou troque as referências no `index.html` para
   `styles.css?v=2`, `app.js?v=2` etc., aumentando o número a cada atualização
   importante.
4. Crie sua conta na aba **Criar conta** e ajuste nome/loja/meta em Ajustes.
   Se você tinha dados na versão antiga (que ficava no aparelho), exporte o
   backup JSON lá e importe aqui em Ajustes > Importar backup.

> Atenção: a versão antiga guardava os dados no navegador de cada pessoa.
> Depois de subir esta versão, quem abrir o site vai ver a tela de login com
> e-mail — os perfis locais antigos não aparecem aqui. Avise os colaboradores
> para criarem a conta e, se tiverem base na versão antiga, importarem o
> backup JSON.

## Onde trocar a URL e a chave do Supabase

Tudo fica em `supabase-config.js`:

```js
window.SUPABASE_CONFIG = {
  url: "https://SEU-PROJETO.supabase.co",
  publishableKey: "sb_publishable_...",
};
```

A URL e a chave pública ficam no painel do Supabase em
**Project Settings > API Keys** (chave *publishable* / *anon*).

⚠️ **Nunca** coloque no site a chave **secret** / **service_role**: ela ignora
toda a segurança do banco e qualquer visitante poderia ler e apagar os dados
de todos os vendedores. A chave publishable pode ficar pública porque quem
protege os dados são as regras RLS criadas pelo SQL do schema.

## Login e confirmação de e-mail

- Cada vendedor se cadastra com o próprio e-mail e senha (mínimo 6 caracteres).
- Se a confirmação de e-mail estiver ligada no Supabase, ao criar a conta a
  pessoa recebe um link no e-mail e precisa clicar nele antes de entrar. O app
  avisa isso na tela.
- Para a equipe entrar direto, sem confirmar e-mail, desative em
  **Authentication > Providers > Email** a opção **Confirm email**
  (no painel do Supabase). Com isso, criar conta já entra no app na hora.
  Pense no equilíbrio: sem confirmação, qualquer pessoa com o link pode criar
  conta com e-mail inventado — mas só enxerga a própria base vazia.
- “Esqueci minha senha” envia link de redefinição por e-mail. Para o link
  voltar para o site certo, confira em **Authentication > URL Configuration**
  se a *Site URL* é o endereço do GitHub Pages.

## Testar localmente

Abra a pasta no VS Code e use a extensão **Live Server** (ou qualquer servidor
estático). Abrir o `index.html` direto pelo `file://` pode falhar por causa do
login/redirecionamentos do Supabase — prefira sempre servir por HTTP, como no
GitHub Pages.

## Banco de dados

As tabelas (`profiles`, `clients`, `templates`, `sends`), o perfil criado
automaticamente no cadastro e as regras RLS vêm do arquivo
`supabase-schema.sql`, rodado uma vez no **SQL Editor** do Supabase.
Sem rodar esse SQL, o login funciona mas o app não consegue carregar/gravar
clientes.
