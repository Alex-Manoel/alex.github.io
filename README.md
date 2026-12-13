# Fila de Mensagens

App de fila de mensagens para prospecção de clientes pelo WhatsApp, com perfis separados por nome de usuário e senha.

## Como abrir no VS Code
1. Descompacte o ZIP.
2. No VS Code: Arquivo > Abrir Pasta e escolha a pasta do projeto.
3. Mantenha os três arquivos do app na mesma pasta: `index.html` (estrutura da página), `styles.css` (estilos) e `app.js` (lógica e telas da fila).
4. Para testar, abra o `index.html` no navegador ou use a extensão Live Server.

## Como hospedar do jeito que está
É um site estático: basta publicar `index.html`, `styles.css` e `app.js` juntos em qualquer hospedagem de site estático
(Netlify, Vercel, GitHub Pages, Cloudflare Pages ou hospedagem comum).
Nesta versão, perfis e dados ficam salvos no navegador de cada pessoa
(localStorage + IndexedDB). Não há servidor nem banco de dados.

## Para virar aplicação real (multiusuário de verdade)
Será preciso adicionar um backend com:
- Autenticação de verdade (senha com hash forte no servidor, sessão/token)
- Banco de dados (usuários, clientes, modelos, envios) com isolamento por usuário
- API para o front-end trocar o localStorage por chamadas ao servidor
- HTTPS, backup do banco e cuidado com LGPD (dados de clientes)

Sugestão de stack simples: Node.js (Express ou Fastify) + PostgreSQL,
ou Supabase/Firebase para autenticação e banco prontos.
