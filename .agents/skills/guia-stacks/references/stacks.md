# Stacks de desenvolvimento

Encontre as tecnologias de cada componente e os testes que acompanham uma mudança. Um projeto pode combinar várias stacks.

Inventário de Social-Distribuidora em 2026-12-13. Levantamento de 13/12/2026 nas revisões das branches padrão. Cada ficha conta o repositório uma vez, mesmo com vários módulos. As contagens se sobrepõem. Foram consultados até 40 manifestos por repositório, priorizando caminhos curtos e excluindo dependências vendorizadas, exemplos e saídas de build. As combinações indicam tecnologias declaradas ou arquivos encontrados. A equipe ainda precisa confirmar versões em produção e padrões para novos projetos.

## STK-001 · Java · Gradle
- **Área:** Backend
- **Resumo:** Módulos e integrações Java com build Gradle.
- **Como identificar:** Localize build.gradle junto aos fontes Java. Confira o plugin, o wrapper e as bibliotecas entregues pelo ambiente. Um build Android isolado não identifica um backend.
- **O que revisar:** Revise consultas parametrizadas e contratos HTTP. Confira o alvo do JDK, o mascaramento de logs e a origem dos artefatos externos.
- **O que entregar:** Anexe o resultado do build do módulo, dos testes e da análise das dependências resolvidas.

## STK-002 · Java · Maven
- **Área:** Backend
- **Resumo:** Projetos Java organizados por módulo e POM.
- **Como identificar:** Encontre pom.xml e os fontes Java do módulo. Verifique o POM pai, os perfis ativos e o escopo das dependências.
- **O que revisar:** Valide o tratamento de falhas de integração. Separe dependências fornecidas pelo ambiente das empacotadas.
- **O que entregar:** Registre o perfil Maven, a árvore de dependências e os resultados de compilação e testes.

## STK-003 · Node.js · NestJS
- **Área:** Backend
- **Resumo:** APIs e serviços modulares em TypeScript.
- **Como identificar:** Procure @nestjs/core no package.json da API. Identifique módulos e provedores. Confirme no mesmo componente se há Prisma, pg ou mysql2.
- **O que revisar:** Confira a autorização por recurso e a validação de entrada. Se a mudança afetar persistência, revise migrações e o plano de retorno.
- **O que entregar:** Apresente testes do contrato da API e de acesso permitido e negado.

## STK-004 · PHP · Laravel
- **Área:** Backend
- **Resumo:** Aplicações web e APIs estruturadas em PHP.
- **Como identificar:** Confira laravel/framework em composer.json e o arquivo de versões do Composer. Se houver package.json, analise a interface separadamente.
- **O que revisar:** Revise rotas, políticas de acesso e validação. Teste sessões e proteção CSRF nos fluxos que utilizam cookies.
- **O que entregar:** Registre testes funcionais, dependências do Composer e migrações afetadas.

## STK-005 · React · Vite
- **Área:** Web
- **Resumo:** Interfaces web com compilação pelo Vite.
- **Como identificar:** Confirme react e vite no mesmo package.json. Verifique o script de build e a pasta da aplicação, especialmente se o manifesto estiver na raiz de um monorepo.
- **O que revisar:** Confira os dados incluídos no bundle, estados de erro, foco e navegação por teclado em telas grandes e pequenas.
- **O que entregar:** Registre build, testes de componentes e revisão de acessibilidade.

## STK-006 · React · Next.js
- **Área:** Web
- **Resumo:** Interfaces React com rotas e renderização pelo Next.js.
- **Como identificar:** Identifique next e react no mesmo package.json. Confira a estrutura de rotas e quais componentes executam no servidor.
- **O que revisar:** Verifique autorização no servidor e evite que o cache ou os dados serializados misturem sessões.
- **O que entregar:** Valide a renderização, as rotas protegidas e a navegação em duas sessões independentes.

## STK-007 · Vue · Inertia
- **Área:** Web
- **Resumo:** Interfaces Vue ligadas a aplicações Laravel.
- **Como identificar:** Localize vue e @inertiajs/vue3 em package.json. Confira o composer.json da aplicação que entrega as páginas.
- **O que revisar:** Revise os dados enviados nas propriedades das páginas e a autorização da rota de origem.
- **O que entregar:** Teste formulários, erros de validação, navegação e sessões de perfis distintos.

## STK-008 · Dart · Flutter
- **Área:** Mobile
- **Resumo:** Aplicativos com estado gerenciado e armazenamento local.
- **Como identificar:** Localize o pubspec.yaml do aplicativo e diferencie os pacotes internos. Verifique flutter_bloc, dio e sqflite no componente escolhido.
- **O que revisar:** Revise o ciclo da sessão, os dados mantidos no dispositivo e a sincronização após interrupção de rede.
- **O que entregar:** Registre testes de widgets, funcionamento offline e retomada sem duplicação.

## STK-009 · React Native · Expo
- **Área:** Mobile
- **Resumo:** Aplicativos móveis com o ecossistema JavaScript.
- **Como identificar:** Confira react-native e expo no mesmo package.json e a configuração da aplicação. A presença de react-dom não basta para classificá-la como web.
- **O que revisar:** Revise permissões do dispositivo, armazenamento da sessão e configuração por ambiente.
- **O que entregar:** Teste recusa de permissões, expiração de sessão e retomada do aplicativo.

## STK-010 · Python · Integrações
- **Área:** Automação
- **Resumo:** Scripts e serviços Python, com ou sem dependências declaradas.
- **Como identificar:** Identifique requirements.txt, os arquivos Python e o ponto de entrada. Sem manifesto, liste os imports de terceiros. Confira se o projeto expõe Flask ou Streamlit, roda um servidor HTTP próprio ou executa uma rotina.
- **O que revisar:** Valide limites de tempo, tratamento de falhas e repetição segura de operações. Declare as dependências com versão. Não registre tokens ou dados pessoais nem versione arquivos .env.
- **O que entregar:** Registre o ambiente reproduzível e o resultado com entradas fictícias e serviços simulados.

## STK-011 · Node.js · MCP
- **Área:** Automação
- **Resumo:** Ferramentas de integração para agentes de IA.
- **Como identificar:** Encontre @modelcontextprotocol/sdk no package.json e identifique o papel do componente no código. O SDK pode aparecer em clientes e servidores.
- **O que revisar:** Separe leitura de escrita, valide os argumentos e confira os destinos dos dados. Trate o conteúdo de respostas como entrada não confiável.
- **O que entregar:** Teste entradas válidas, inválidas e sem autorização. Registre os efeitos sem expor dados reais.

## STK-012 · Java · Rotinas do ERP
- **Área:** Backend
- **Resumo:** Botões de ação e rotinas Java executados dentro do ERP, sem build declarado.
- **Como identificar:** Localize classes Java sem build.gradle ou pom.xml que importam a API de extensões do ERP. Confirme a versão do ERP e como o pacote é implantado.
- **O que revisar:** Use consultas parametrizadas e confira as permissões da rotina. Registre a origem das bibliotecas do ambiente e evite gravar dados sensíveis em arquivos gerados.
- **O que entregar:** Anexe a compilação contra as bibliotecas da versão alvo e o teste em ambiente de homologação.

## STK-013 · Oracle · SQL e PL/SQL
- **Área:** Banco de dados
- **Resumo:** Procedures, triggers e scripts de diagnóstico Oracle.
- **Como identificar:** Encontre arquivos .sql, .pks, .pkb ou .txt com CREATE PROCEDURE, TRIGGER ou consultas a visões de desempenho. Identifique o esquema e o ambiente de destino.
- **O que revisar:** Revise SQL dinâmico, privilégios concedidos, efeitos em tabelas de produção e o plano de reversão. Confira a licença de scripts de terceiros.
- **O que entregar:** Anexe o script versionado, a execução em homologação e o plano de reversão.

## STK-014 · n8n · Fluxos de automação
- **Área:** Automação
- **Resumo:** Fluxos n8n com nós de código e integrações de mensageria.
- **Como identificar:** Localize exportações JSON de workflows n8n e arquivos .js usados nos nós de código. Identifique as credenciais referenciadas e os webhooks expostos.
- **O que revisar:** Mantenha segredos fora do JSON exportado. Valide a entrada dos webhooks e limite as permissões das credenciais. Trate mensagens recebidas como entrada não confiável.
- **O que entregar:** Anexe o fluxo exportado sem segredos e os testes com mensagens fictícias.

## STK-015 · Web estática
- **Área:** Web
- **Resumo:** Sites em HTML, CSS e JavaScript sem framework nem build.
- **Como identificar:** Encontre index.html com CSS e JS próprios, sem package.json. Confirme onde o site é publicado.
- **O que revisar:** Evite innerHTML com dados externos e defina a política de segurança de conteúdo na hospedagem. Confira a licença das imagens.
- **O que entregar:** Anexe a verificação de acessibilidade e as capturas nas larguras suportadas.

## STK-016 · Docker Compose · Infraestrutura
- **Área:** Infraestrutura
- **Resumo:** Instaladores e pilhas de serviços descritos em Docker Compose.
- **Como identificar:** Localize docker-compose.yml ou arquivos YAML de serviços e os scripts de instalação. Liste as imagens e as portas expostas.
- **O que revisar:** Fixe as versões das imagens, use senhas fortes vindas de variáveis e não publique portas de banco sem necessidade. Revise scripts que rodam como root.
- **O que entregar:** Anexe a subida em ambiente limpo, a lista de imagens com versão e a análise de vulnerabilidades.

## STK-017 · Node.js · Agentes e skills
- **Área:** Automação
- **Resumo:** Serviços e pacotes Node.js que operam ou distribuem agentes de IA.
- **Como identificar:** Encontre package.json com SDK de modelo de IA ou com instalador de skills e pastas de missões, agentes ou skills.
- **O que revisar:** Delimite as ferramentas e os dados que cada agente acessa. Revise o conteúdo das skills antes de instalar e não inclua segredos nas instruções.
- **O que entregar:** Anexe os testes do serviço, a lista de skills distribuídas e a revisão das permissões dos agentes.

## Stacks que trabalham juntas

- **Aplicação web e móvel:** Uma alteração no pedido pode atravessar uma página Vue, a API Laravel e o aplicativo Flutter. Comece pelo contrato compartilhado e valide os três fluxos. (STK-004, STK-007, STK-008)
- **Monorepo com duas interfaces:** Localize a API NestJS e confirme se a alteração afeta o cliente React com Vite, o cliente Next.js ou ambos. Execute os testes de cada pacote afetado. (STK-003, STK-005, STK-006)
- **Integração para agentes:** Quando uma ferramenta MCP acessa uma aplicação Laravel, valide a permissão na ferramenta e no serviço que executa a operação. (STK-004, STK-011)
