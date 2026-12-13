# Versão do site

A versão de uma atualização vale para o site inteiro. Ao preparar uma nova
atualização, incremente a versão em um e aplique o mesmo `?v=N` a todos os
recursos locais carregados pelo `index.html`, incluindo JavaScript, configuração
do Supabase, CSS e ícones. Use o `app.js` no `index.html` para consultar o número
atual e mantenha todos os recursos locais no mesmo número antes de concluir.
