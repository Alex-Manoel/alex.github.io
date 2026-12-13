# Fila de Mensagens — versão Supabase

App de fila de mensagens para prospecção de clientes pelo WhatsApp, com
login por e-mail/senha ou Google e dados na nuvem. Há quatro cargos: ADM
máximo, Gestor, Vendedor e Crediário. Vendedor e Crediário veem somente a
própria base; Gestor acompanha a equipe e distribui sem duplicar; o ADM
acessa tudo, muda cargos e pode entrar em qualquer perfil. Dá para entrar de
qualquer celular ou PC e continuar de onde parou.

## Arquivos

- `index.html` — estrutura da página
- `styles.css` — visual
- `app.js` — lógica e telas (fila, clientes, importar, modelos, gestor, ajustes)
- `supabase-config.js` — URL do projeto e chave pública do Supabase
- `supabase-gestor.sql` — migração do painel do gestor, para rodar no SQL Editor
- `README.md` — este arquivo

Não precisa instalar nada nem rodar build: é um site estático que usa a
biblioteca oficial do Supabase via CDN.

## Cargos e Painel do Gestor — ordem de instalação

Faça nesta ordem para não quebrar a importação durante a troca de versão:

1. No Supabase, abra **SQL Editor > New query**.
2. Cole todo o conteúdo de `supabase-gestor.sql` e clique em **Run**. Ele
   funciona tanto se a versão anterior do painel já tiver sido rodada quanto
   direto do schema original, e não apaga dados.
3. Confira o resultado no fim da execução: ele lista os perfis e seus cargos.
   A **conta mais antiga já existente** vira o único `admin` (ADM máximo) —
   no projeto atual, é a primeira conta criada, a do Alex. Se uma versão
   anterior tiver deixado outros admins, eles são rebaixados para `gestor`.
   As demais contas ficam como estão e novas contas nascem `vendedor`.
4. Só depois substitua no repositório do GitHub Pages `index.html`,
   `styles.css`, `app.js` e `README.md`. Mantenha o `supabase-config.js`
   atual e adicione `supabase-gestor.sql` ao repositório apenas como
   documentação da migração; ele não é carregado pelo site.
5. Faça commit/push na branch publicada e espere 1–2 minutos. Esta versão usa
   `styles.css?v=7` e `app.js?v=7` para evitar cache antigo. Se ainda aparecer
   a versão anterior, recarregue com Ctrl+Shift+R no PC ou feche e abra a aba
   no celular.
6. Entre com a conta antiga do Alex e confira se aparece a aba **Gestor** e o
   selo **ADM**. Entre com uma conta Vendedor/Crediário e confira se a aba
   **não** aparece.

A migração é idempotente e não apaga clientes, modelos, envios ou
configurações. Se já existirem telefones repetidos entre contas, eles não são
apagados automaticamente: aparecem em **Gestor > Telefones duplicados
antigos** para conferir e excluir a cópia errada ou transferir um cliente.
Da migração em diante, novas importações pulam telefones já cadastrados em
qualquer conta.

### Cargos e permissões

- **ADM (`admin`)** — ADM máximo do projeto, somente a conta mais antiga do
  Alex. Vê e edita tudo: painel Gestor, estatísticas, distribuição,
  transferência, duplicados, cargos e qualquer perfil. Pelo botão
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

Estatísticas e distribuição incluem todos os perfis operacionais — ADM,
Gestor, Vendedor e Crediário. Na importação do painel, marque exatamente quem
recebe: várias pessoas dividem em rodízio; uma só recebe tudo.

### Teste recomendado com uma segunda conta

1. Crie/entre numa segunda conta. Ela nasce **Vendedor** e não deve ver a aba
   Gestor. Importe um cliente de teste, por exemplo
   `Cliente Outro Vendedor - (44) 99999-0001`.
2. Entre como ADM, abra **Gestor** e promova essa conta para **Gestor**.
   Entre nela e confira: a aba Gestor aparece, dá para ver estatísticas e
   distribuir, mas **não** aparecem controles de cargo nem botão de entrar em
   perfil alheio.
3. Como ADM, volte essa conta para **Vendedor** e depois para **Crediário**,
   conferindo o selo no painel e que a aba Gestor some nos dois casos.
4. Como ADM, clique em **Entrar neste perfil** na segunda conta. Confira o
   aviso no topo e o nome dela no cabeçalho. Altere um cliente de teste, um
   modelo e um ajuste/meta; importe um número novo para ela e marque um envio
   de teste. Depois clique em **Voltar ao meu perfil** e confira que voltou
   para a sua base. Entre na segunda conta e confirme que as alterações estão
   lá.
5. Para testar a trava de duplicados, garanta que
   `Cliente Repetido Na Minha Base - (44) 99999-0003` já esteja na base do ADM.
   Na aba **Gestor**, deixe marcado somente o ADM como recebedor e distribua:

   ```text
   Cliente Novo - (44) 99999-0002
   Cliente Repetido Na Minha Base - (44) 99999-0003
   Cliente Repetido De Outro Vendedor - (44) 99999-0001
   ```

   O resultado esperado é **1 distribuído e 2 pulados como já cadastrados na
   loja**.
6. Na busca do Gestor, transfira o cliente novo para a segunda conta e
   confira se ele saiu da base do ADM e apareceu na dela.

Se o seletor de arquivo CSV/TXT não abrir no celular ou no navegador
interno de outro app, use o campo **Colar lista**: cole as mesmas linhas e
toque em **Distribuir clientes**. O resultado é o mesmo.

## Primeira instalação no GitHub Pages

1. Rode primeiro o schema inicial das tabelas e, em seguida,
   `supabase-gestor.sql`, ambos no SQL Editor.
2. Suba `index.html`, `styles.css`, `app.js`, `supabase-config.js` e
   `README.md` no repositório do GitHub Pages.
3. Crie a primeira conta — ela será a conta mais antiga e, ao rodar a
   migração de cargos, virará o ADM máximo. Ajuste nome/loja/meta em Ajustes.
   Depois promova quem precisar para Gestor ou Crediário pelo painel.
4. Se tinha dados na versão antiga que ficava no aparelho, exporte o backup
   JSON lá e importe aqui em Ajustes > Importar backup. Telefones que já
   estiverem com outro vendedor serão pulados.

> Atenção: a versão antiga guardava os dados no navegador de cada pessoa.
> Depois de subir a versão Supabase, quem abrir o site verá a tela de login;
> os perfis locais antigos não aparecem aqui. Avise os colaboradores para
> criarem a conta e, se tiverem base na versão antiga, importarem o backup
> JSON.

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
