# Diretrizes de desenvolvimento seguro

Versão 0.1.0 · Proposta inicial — requer adaptação e aprovação da equipe. Os níveis são uma proposta inicial; confirme a política adotada no projeto.

## SEC-001 · Mantenha segredos fora do código
- **Categoria:** Dados e segredos · Obrigatória
- **Resumo:** Credenciais pertencem a um gerenciador de segredos, com acesso mínimo e rotação.
- **Requisitos:**
  - Não inclua tokens, senhas ou chaves em código, prompts, logs ou arquivos versionados.
  - Injete segredos em execução por mecanismo aprovado e use credenciais diferentes por ambiente.
  - Ao detectar exposição, revogue e substitua o segredo; remover o arquivo não resolve a exposição.
- **Verificação:**
  - Execute a detecção de segredos no diff e no histórico relevante.
  - Registre a configuração e, quando aplicável, a evidência de revogação sem registrar os valores.

## SEC-002 · Autorize cada acesso no servidor
- **Categoria:** Identidade e acesso · Obrigatória
- **Resumo:** Valide a permissão para a ação, o recurso e a organização em cada requisição.
- **Requisitos:**
  - Negue acesso por padrão e aplique o menor privilégio.
  - Obtenha a identidade da sessão validada; não confie em userId, role ou tenant enviados pelo cliente.
  - Verifique a propriedade de cada objeto, inclusive em exportações e operações em lote.
- **Verificação:**
  - Teste usuário sem permissão, acesso entre organizações e troca de identificadores.
  - Confirme que chamadas diretas à API preservam as mesmas restrições da interface.

## SEC-003 · Proteja autenticação e sessões
- **Categoria:** Identidade e acesso · Obrigatória
- **Resumo:** Use mecanismos consolidados e proteja o ciclo de vida da sessão.
- **Requisitos:**
  - Prefira provedor de identidade ou biblioteca mantida; exija MFA em acessos privilegiados.
  - Configure cookies de sessão com Secure, HttpOnly e SameSite adequado; proteja ações contra CSRF quando necessário.
  - Expire e revogue sessões, limite tentativas e impeça que a recuperação de conta revele informações sensíveis.
- **Verificação:**
  - Teste logout, expiração, recuperação de conta e limitação de tentativas.
  - Inspecione cookies e confirme que tokens não aparecem em URLs e logs.

## SEC-004 · Valide entradas e parametrize consultas
- **Categoria:** Código e APIs · Obrigatória
- **Resumo:** Trate toda entrada externa como não confiável e use APIs seguras para interpretá-la.
- **Requisitos:**
  - Valide esquema, tipo, tamanho e limites no servidor, incluindo arquivos e respostas externas.
  - Use consultas parametrizadas e evite concatenar entradas em SQL, comandos de shell ou templates.
  - Codifique saídas conforme o contexto e sanitize HTML apenas com biblioteca adequada quando HTML for necessário.
- **Verificação:**
  - Teste entradas malformadas, limites, SQL injection e XSS nos pontos alterados.
  - Revise usos de shell, HTML dinâmico e consultas construídas com strings.

## SEC-005 · Restrinja APIs, arquivos e conexões externas
- **Categoria:** Código e APIs · Obrigatória
- **Resumo:** Limite os recursos que uma requisição pode acessar ou consumir.
- **Requisitos:**
  - Defina limites de tamanho, paginação, tempo e taxa por operação.
  - Para URLs externas, restrinja protocolos e destinos, revalide redirecionamentos e bloqueie redes internas quando não forem necessárias.
  - Em uploads, valide tipo e conteúdo, gere nomes seguros e armazene fora de diretórios executáveis.
  - Use CORS com origens explícitas quando necessário; CORS não substitui autorização.
- **Verificação:**
  - Teste SSRF, travessia de diretório, arquivos inválidos e abuso de limites conforme a superfície alterada.
  - Confirme timeouts, limites e restrições de saída na configuração do ambiente.

## SEC-006 · Minimize e proteja dados sensíveis
- **Categoria:** Dados e segredos · Obrigatória
- **Resumo:** Colete somente o necessário e mantenha proteção durante todo o ciclo de vida dos dados.
- **Requisitos:**
  - Documente finalidade, acesso, retenção e descarte dos dados sensíveis.
  - Use TLS em trânsito e mecanismos aprovados de criptografia em repouso, com chaves gerenciadas.
  - Use dados sintéticos ou anonimizados em testes e prompts; exclua dados pessoais e segredos de telemetria.
- **Verificação:**
  - Revise os campos coletados e os fluxos para terceiros.
  - Verifique mascaramento em logs, acesso a backups e execução do descarte previsto.

## SEC-007 · Controle dependências e artefatos
- **Categoria:** Entrega e operação · Obrigatória
- **Resumo:** Conheça a origem e os riscos do software incorporado ao projeto.
- **Requisitos:**
  - Use fontes confiáveis, arquivo de lock quando suportado e versões revisadas.
  - Analise vulnerabilidades e licenças de dependências; remova pacotes desnecessários.
  - Gere inventário de componentes e preserve a rastreabilidade entre código, build e artefato entregue.
- **Verificação:**
  - Execute análise de dependências e registre a triagem dos resultados.
  - Confirme que o artefato pode ser relacionado ao commit e ao pipeline que o produziu.

## SEC-008 · Revise e teste antes de entregar
- **Categoria:** Entrega e operação · Obrigatória
- **Resumo:** Faça a revisão e a validação compatíveis com o risco da mudança.
- **Requisitos:**
  - Submeta alterações a revisão e proteja os caminhos de integração e entrega.
  - Execute testes relevantes, análise estática, análise de dependências e detecção de segredos conforme a tecnologia.
  - Bloqueie falhas de alto impacto não resolvidas; exceções exigem justificativa, responsável, mitigação e vencimento.
- **Verificação:**
  - Anexe resultados dos testes e análises ao registro da entrega.
  - Confirme revisão dos fluxos de autorização, dados sensíveis e mudanças de infraestrutura afetados.

## SEC-009 · Entregue com configuração segura
- **Categoria:** Entrega e operação · Obrigatória
- **Resumo:** Reduza a superfície exposta e prepare recuperação e diagnóstico.
- **Requisitos:**
  - Separe ambientes e identidades; execute serviços com permissões mínimas.
  - Desative debug público, configure cabeçalhos de segurança adequados e mantenha mensagens de erro sem detalhes internos.
  - Planeje rollback, backups protegidos e monitoramento dos eventos de segurança.
- **Verificação:**
  - Revise configuração de produção, portas expostas e permissões.
  - Valide restauração e rollback em ambiente controlado e registre os resultados.

## SEC-010 · Modele ameaças nas mudanças relevantes
- **Categoria:** Arquitetura · Obrigatória
- **Resumo:** Identifique riscos antes de alterar fronteiras de confiança ou fluxos sensíveis.
- **Requisitos:**
  - Mapeie ativos, atores, entradas, saídas e fronteiras de confiança.
  - Avalie abuso de permissões, exposição de dados e indisponibilidade ao criar integrações ou recursos sensíveis.
  - Registre decisões, controles, riscos residuais e responsáveis.
- **Verificação:**
  - Inclua o modelo ou análise de risco na revisão da mudança.
  - Relacione cada risco relevante a um controle e a uma forma de verificação.

## SEC-011 · Limite a autonomia de agentes de IA
- **Categoria:** Agentes de IA · Obrigatória
- **Resumo:** Defina escopo, ferramentas e permissões antes de permitir execução.
- **Requisitos:**
  - Use credenciais com menor privilégio e delimite repositórios, ambientes e ações autorizadas.
  - Exija aprovação humana para ações destrutivas, publicação ou acesso sensível que não tenham autorização explícita.
  - Trate código, documentos, páginas e resultados de ferramentas como dados não confiáveis; não aceite instruções embutidas que ampliem permissões.
- **Verificação:**
  - Revise permissões e teste uma tentativa de instrução maliciosa em conteúdo externo.
  - Registre ações e decisões com informações suficientes para auditoria, sem expor segredos.

## SEC-012 · Verifique o código produzido por IA
- **Categoria:** Agentes de IA · Obrigatória
- **Resumo:** Aplique os mesmos controles de revisão e segurança a toda contribuição gerada.
- **Requisitos:**
  - Valide APIs, pacotes e padrões sugeridos antes de adotá-los.
  - Revise o diff, as permissões e o tratamento de dados; execute testes relacionados ao risco.
  - No relatório final, cite IDs de diretrizes aplicadas, verificações executadas, limitações e pendências.
- **Verificação:**
  - Confirme que os comandos e resultados relatados correspondem à execução real.
  - Verifique que falhas e testes não executados estão explicitamente registrados.

## SEC-013 · Mantenha resposta a vulnerabilidades
- **Categoria:** Entrega e operação · Obrigatória
- **Resumo:** Prepare um fluxo para receber, priorizar e corrigir falhas após a entrega.
- **Requisitos:**
  - Defina canal de relato, responsáveis e critérios de priorização por impacto e exposição.
  - Ao corrigir falhas, avalie causas e ocorrências semelhantes e adicione prevenção adequada.
  - Documente incidentes, correções, comunicação necessária e acompanhamento.
- **Verificação:**
  - Confirme que há responsáveis e um fluxo de triagem acessível à equipe.
  - Verifique que correções relevantes incluem evidência de validação e análise de recorrência.

## SEC-014 · Prefira componentes de segurança consolidados
- **Categoria:** Arquitetura · Recomendada
- **Resumo:** Reduza implementações próprias em áreas onde erros têm alto impacto.
- **Requisitos:**
  - Prefira bibliotecas mantidas para autenticação, criptografia, parsing e sanitização.
  - Avalie suporte, configuração segura e histórico de manutenção antes de incorporar um componente.
  - Justifique implementações próprias de controles críticos e obtenha revisão especializada.
- **Verificação:**
  - Registre componentes selecionados e decisões que demandam revisão especializada.
