# Fila de Mensagens — versão Supabase

App de fila de mensagens para prospecção de clientes pelo WhatsApp, com
login por e-mail/senha ou Google e dados na nuvem. Há quatro cargos: ADM
máximo, Gestor, Vendedor e Crediário. Vendedor e Crediário veem somente a
própria base; Gestor acompanha a equipe e distribui sem duplicar; o ADM
administra a equipe, muda cargos e pode entrar em perfis operacionais.
Dá para entrar de qualquer celular ou PC e continuar de onde parou.

## Arquivos

- `index.html` — estrutura da página
- `styles.css` — visual
- `app.js` — lógica e telas (fila, clientes, importar, modelos, gestor, ajustes)
- `supabase-config.js` — URL do projeto e chave pública do Supabase
- `README.md` — este arquivo

Não precisa instalar nada nem rodar build: é um site estático que usa a
biblioteca oficial do Supabase via CDN.

## Ordem de instalação

O banco Supabase atual já tem a migração do Gestor aplicada. Para publicar
atualizações neste mesmo banco, publique os arquivos do site normalmente.
A cópia histórica de `supabase-gestor.sql` está no commit `e6a2898` e fica
fora dos arquivos publicados no GitHub Pages.

### Banco novo

1. Obtenha o schema inicial de um backup ou do projeto Supabase original.
   O arquivo inicial não está neste repositório. Execute-o primeiro no
   **SQL Editor** para criar as tabelas `profiles`, `clients`, `templates` e
   `sends`, o gatilho de cadastro e as políticas iniciais.
2. Crie primeiro no **Authentication > Users** a conta que deve ser o ADM
   máximo. Ela precisa existir antes da execução da migração de cargos.
3. Siga os passos de **Banco sem a migração do Gestor** para aplicar a
   migração e publicar.
4. Se houver um backup JSON da antiga versão local, restaure-o em
   **Ajustes > Importar backup** após entrar na conta que deve receber os dados.
   Os perfis e dados que ficaram no navegador precisam ser migrados por cada
   colaborador para sua conta no Supabase.

### Banco sem a migração do Gestor

1. Confira se o schema inicial já está aplicado e se a conta mais antiga em
   **Authentication > Users** é a que deve ficar como ADM máximo. Se a
   atribuição atual for intencionalmente diferente, revise o SQL antes de
   executá-lo.
2. Recupere o SQL com `git show e6a2898:supabase-gestor.sql`. Em
   **SQL Editor > New query**, execute o conteúdo completo e confira os
   cargos no resultado.
   A cada execução, a conta mais antiga vira `admin` e os demais admins viram
   `gestor`. Cadastros posteriores começam como `vendedor`.
3. Para usar **Excluir conta** no painel do ADM, aplique também o SQL que
   define `delete_profile_account(p_profile_id uuid)`, caso a função ainda
   não exista no projeto. Esse SQL é separado e não está neste repositório.
4. Configure `supabase-config.js` com a URL e a chave pública do projeto,
   confira a **Site URL** no Supabase Auth e publique os arquivos do site na
   branch do GitHub Pages após aplicar os SQLs necessários. Os arquivos SQL
   são executados no Supabase pelo SQL Editor.
5. Confira se o ADM vê a aba **Adm** e se o cargo aparece na barra de perfil. Com uma segunda
   conta Vendedor ou Crediário, confirme que a aba fica oculta e que a conta
   só acessa a própria base. Use o roteiro abaixo para testar a distribuição.

A migração preserva clientes, modelos, envios e configurações. Telefones já
repetidos continuam em **Gestor > Telefones duplicados antigos** para revisão.
Novas importações pulam telefones cadastrados em qualquer conta.

### Cargos e permissões

- **ADM (`admin`)** — ADM máximo do projeto. O perfil próprio abre na aba
  **Adm** e tem também **Ajustes** da conta. Administra os indicadores,
  a distribuição, as transferências, os duplicados e os cargos da equipe. Pelo botão
  **Entrar neste perfil**, opera fila, clientes, importação, modelos,
  ajustes/meta, backup e exclusões daquela pessoa, com aviso visível e botão
  **Voltar ao meu perfil**. Não pode se rebaixar pelo app e ninguém vira outro
  ADM pela interface; trocar o ADM máximo só manualmente no SQL.
- **Gestor (`gestor`)** — vê a aba Gestor, estatísticas da equipe, importa e
  distribui sem duplicar, transfere clientes e resolve duplicados. Não muda
  cargos, não entra em perfil alheio e não lê/edita modelos ou ajustes de
  outra pessoa.
- **Vendedor (`vendedor`)** — funções normais somente na própria base, fila,
  modelos, contador e meta.
- **Crediário (`crediario`)** — por enquanto igual ao Vendedor, só muda o
  cargo/rótulo; sem função especial.

Somente o ADM vê os controles de cargo no painel e pode trocar uma pessoa
entre Gestor, Vendedor e Crediário. Dentro do perfil de outra pessoa, a troca
de senha fica oculta para o ADM não trocar a própria senha por engano, e
excluir dados apaga clientes/modelos/histórico daquele perfil sem apagar a
conta de login dela nem encerrar a sessão do ADM.

Os indicadores da equipe e os destinos de distribuição e transferência
incluem Gestor, Vendedor e Crediário. Na importação do painel, marque quem
recebe os contatos. Com várias pessoas, a lista é dividida em rodízio.
Clientes que ainda estiverem na base do ADM podem ser localizados no painel
e transferidos para um perfil operacional.

Na aba **Clientes**, cada contato oferece o botão do WhatsApp e o link
**WhatsApp Web**, que abre em outra aba com a mensagem preparada.

### Teste recomendado com contas operacionais

1. Crie/entre numa segunda conta. Ela nasce **Vendedor** e não deve ver a aba
   Gestor. Importe um cliente de teste, por exemplo
   `Cliente Outro Vendedor - (44) 99999-0001`.
2. Entre como ADM. Confira que o app abre na aba **Adm**, com **Ajustes**
   disponíveis, e promova a segunda conta para **Gestor**.
   Entre nela e confira: a aba Gestor aparece, dá para ver estatísticas e
   distribuir, mas **não** aparecem controles de cargo nem botão de entrar em
   perfil alheio.
3. Como ADM, volte essa conta para **Vendedor** e depois para **Crediário**,
   conferindo o selo no painel e que a aba Gestor some nos dois casos.
4. Como ADM, clique em **Entrar neste perfil** na segunda conta. Confira o
   aviso e o nome dela na barra de perfil. Altere um cliente de teste, um
   modelo e um ajuste/meta; importe um número novo para ela e marque um envio
   de teste. Depois clique em **Voltar ao meu perfil** e confira que voltou
   para o painel **Adm**. Entre na segunda conta e confirme que as alterações estão
   lá.
5. Para testar a trava de duplicados, crie um terceiro perfil operacional e
   cadastre nele `Cliente Repetido No Destino - (44) 99999-0003`. Na aba
   **Adm**, selecione somente esse terceiro perfil como recebedor e distribua:

   ```text
   Cliente Novo - (44) 99999-0002
   Cliente Repetido No Destino - (44) 99999-0003
   Cliente Repetido De Outro Vendedor - (44) 99999-0001
   ```

   O resultado esperado é **1 distribuído e 2 pulados como já cadastrados na
   loja**.
6. Na busca do Gestor, transfira o cliente novo para a segunda conta e
   confira se ele saiu da base do terceiro perfil e apareceu na dela.

Se o seletor de arquivo CSV/TXT não abrir no celular ou no navegador
interno de outro app, use o campo **Colar lista**: cole as mesmas linhas e
toque em **Distribuir clientes**. O resultado é o mesmo.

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

- Cada pessoa se cadastra com o próprio e-mail e senha (mínimo 6 caracteres)
  ou usa **Continuar com Google**, se o provedor Google estiver configurado
  no Supabase. Conta nova nasce Vendedor; só o ADM muda o cargo depois.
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
automaticamente no cadastro e as regras RLS iniciais vêm do schema rodado no
**SQL Editor** do Supabase. O painel do gestor exige também o
`supabase-gestor.sql`, que adiciona `profiles.role`
(`admin`/`gestor`/`vendedor`/`crediario`), `profiles.email`, políticas por
cargo, proteção contra telefone duplicado entre contas e as funções seguras
de verificação, distribuição, transferência e mudança de cargo.

Sem rodar a migração do gestor antes de subir esta versão, a aba Gestor não
aparece e a importação nova não encontra as funções do banco. Por isso a
ordem é sempre: **SQL primeiro, arquivos do site depois**.
