# Instrução de trabalho de desenvolvimento seguro

IT-SEC-DEV-001 · Instrução de trabalho de desenvolvimento seguro · versão 0.4 · Minuta (sem vigência: aplique como referência e informe que o documento ainda é minuta). Cite os controles pelo número do item, por exemplo IT item 61. O Anexo C define o mínimo por nível de risco; o Anexo E lista bibliotecas com restrição.

## 1. Objetivo

Esta Instrução de Trabalho detalha os procedimentos operacionais, passos técnicos e critérios de execução necessários para implementar as diretrizes estabelecidas na Política de Desenvolvimento Seguro (POL-DS-001), orientando as equipes de Engenharia, QA, DevOps e Segurança da Informação (CyberSec), bem como as pessoas responsáveis por produtos e automações construídos em plataformas low-code ou assistidas por inteligência artificial, na aplicação prática dos controles de segurança em cada fase do ciclo de desenvolvimento de software (SDD/SDLC), por tipo de ativo — código, infraestrutura e dados — e de forma proporcional ao nível de risco da demanda, conforme classificação definida na Política correlata.

## 2. Abrangência

Aplica-se a todos os colaboradores internos, prestadores de serviço e terceiros envolvidos na definição de produtos, engenharia de software, arquitetura, QA e DevSecOps dos projetos da equipe.

A referência é o catálogo Stacks de desenvolvimento da Social-Distribuidora. O levantamento de 13/12/2026 abrangeu as branches padrão de 62 repositórios com conteúdo. Um repositório vazio ficou fora da análise. Identificar o componente alterado, o manifesto e as versões resolvidas antes de escolher ferramentas. Um repositório pode combinar várias stacks.

- **Item 1.** Interfaces — aplicar os controles web dos itens 34 a 45 a cada interface aplicável, incluindo React com Vite ou Next.js e Vue com Inertia. Em Flutter e React Native com Expo, revisar também a sessão e os dados locais. Tecnologias em descontinuação não devem receber desenvolvimentos novos.

- **Item 2.** Aplicações e integrações — os manifestos incluem Java com Gradle ou Maven, NestJS, Laravel, integrações Python, ferramentas MCP, rotinas Java do ERP, SQL e PL/SQL Oracle, fluxos n8n, sites estáticos, infraestrutura em Docker Compose e agentes de IA e skills (STK-017). Os controles valem também para componentes ausentes do catálogo. Exemplos Java devem ser adaptados à tecnologia efetiva.

- **Item 3.** Infraestrutura — documentar hospedagem, redes, segurança, disponibilidade e resiliência do ambiente real, inclusive em serviços gerenciados de nuvem. A amostra não confirma provedor, ambiente de produção, versão do JDK ou produto de banco de dados.

- **Item 4.** Automações, low-code e IA — aplicar a trilha alternativa quando a construção ocorrer fora da engenharia tradicional, inclusive em atendimentos diretos a clientes conduzidos por desenvolvedores ou pessoas de negócio. A plataforma deve ser identificada na demanda.

- **Item 5.** Dados: dados de produção, dados pessoais (PII) e demais ativos de informação tratados ao longo do SDLC.

## 3. Definições e Termos

Este glossário contém os termos e acrônimos efetivamente referenciados nesta Instrução de Trabalho. Algoritmos e protocolos marcados como legado/proibido são listados exclusivamente para fins de proibição explícita (ver 6.2). Bibliotecas, frameworks e produtos específicos citados ao longo do documento constam da Seção 5.3 (Softwares), com a respectiva finalidade. Os termos de natureza estratégica estão definidos na Seção 3 da Política de Desenvolvimento Seguro correlata (POL-DS-001).

| Termo | Significado | Comentários |
| --- | --- | --- |
| 3DES | Triple Data Encryption Standard | Algoritmo de criptografia legado/proibido (ver 6.2) |
| ABAC | Attribute-Based Access Control | Controle de acesso baseado em atributos |
| AES | Advanced Encryption Standard | Algoritmo de criptografia simétrica aprovado (256 bits, preferencialmente em modo autenticado) |
| Agente de IA / Fluxo Agêntico | — | Sistema de inteligência artificial que executa ações ou toma decisões de forma autônoma a partir de instruções e dados de entrada |
| API | Application Programming Interface | Interface de programação de aplicações |
| API Gateway | — | Componente que centraliza, autentica e controla a exposição de APIs ao tráfego externo |
| CI/CD | Continuous Integration / Continuous Delivery | Integração Contínua / Entrega Contínua |
| Circuit Breaker | — | Padrão de tolerância a falhas que interrompe chamadas a um serviço instável, evitando efeito cascata de indisponibilidade |
| CSP | Content Security Policy | Política de segurança de conteúdo do navegador |
| CSRF / XSRF | Cross-Site Request Forgery | Falsificação de requisição entre sites |
| CSTI | Client-Side Template Injection | Injeção de template no lado do cliente |
| CVE | Common Vulnerabilities and Exposures | Vulnerabilidades e exposições de segurança conhecidas publicamente |
| CyberSec | Cybersecurity | Segurança da Informação |
| DAST | Dynamic Application Security Testing | Teste Dinâmico de Segurança de Aplicações |
| DDoS | Distributed Denial of Service | Ataque de negação de serviço distribuído |
| DES | Data Encryption Standard | Algoritmo de criptografia legado/proibido (ver 6.2) |
| DevOps | Development and Operations | Desenvolvimento e Operações |
| DevSecOps | Development, Security, and Operations | Desenvolvimento, Segurança e Operações |
| DTLS | Datagram Transport Layer Security | Protocolo de transporte seguro para datagramas |
| ECC | Elliptic Curve Cryptography | Criptografia de curvas elípticas (aprovado) |
| ECDH | Elliptic Curve Diffie-Hellman | Troca de chaves por curvas elípticas (aprovado) |
| ECDSA | Elliptic Curve Digital Signature Algorithm | Assinatura digital por curvas elípticas (aprovado) |
| ERP | Enterprise Resource Planning | Sistema de gestão empresarial, exemplo de aplicação modular. |
| Escape contextual | Codificação de saída | Proteção de conteúdo conforme o destino da renderização. |
| GMUD | Gestão de Mudanças | Processo formal de gestão de mudanças |
| Gradle | Automação de build | Compilação, testes e resolução das dependências Java. |
| Gson | Biblioteca Java | Conversão entre objetos Java e JSON. |
| Handoff | — | Repasse formal de uma solução construída para a equipe de Sustentação, acompanhado de documentação técnica e de negócio |
| HTTPS | Hypertext Transfer Protocol Secure | Protocolo de transferência seguro |
| IA | Inteligência Artificial | — |
| IAM | Identity and Access Management | Gerenciamento de Identidade e Acesso |
| ISO/IEC 27001 | — | Norma internacional de gestão da segurança da informação |
| ISO/IEC 42001 | — | Norma internacional de sistema de gestão de inteligência artificial (referência emergente) |
| JDBC | Java Database Connectivity | Interfaces Java para acesso a bancos relacionais. |
| JSON | JavaScript Object Notation | Formato de serialização de dados. Padrão preferencial para logs estruturados |
| JVM | Java Virtual Machine | Máquina virtual Java |
| JWT | JSON Web Token | Token de autenticação assinado |
| KeyStore | Repositório de chaves Java | Acesso a chaves e certificados. |
| KMS | Key Management System | Sistema de Gerenciamento de Chaves |
| LGPD | Lei Geral de Proteção de Dados Pessoais | Lei Federal nº 13.709/2018 |
| Low-code / No-code | — | Plataformas de desenvolvimento que permitem construir aplicações com configuração visual e pouco ou nenhum código manual |
| MD5 | Message Digest Algorithm 5 | Algoritmo de hash legado/proibido (ver 6.2) |
| MFA | Multi-Factor Authentication | Autenticação por múltiplos fatores |
| MR / PR | Merge Request / Pull Request | Requisição de mesclagem de código. Ponto de aplicação dos portões de qualidade |
| mTLS | Mutual TLS | TLS mútuo (autenticação bilateral de serviços) |
| OAuth2 | Open Authorization 2.0 | Protocolo de autorização com tokens |
| ORM | Object-Relational Mapping | Camada de mapeamento objeto-relacional utilizada para acesso seguro e parametrizado a bancos de dados |
| OWASP | Open Web Application Security Project | Projeto Aberto de Segurança de Aplicações Web |
| Persistência parametrizada | — | Acesso a dados por consultas com parâmetros vinculados ou ORM seguro, sem concatenar entradas de usuários. |
| PII | Personally Identifiable Information | Dados pessoais identificáveis |
| Prompt Injection | — | Ataque que manipula as instruções fornecidas a um modelo ou agente de IA para alterar seu comportamento pretendido |
| QA | Quality Assurance | Garantia de qualidade |
| Quality Gate | Portão de Qualidade | Critério automatizado de aprovação/bloqueio aplicado ao código no fluxo de commit e MR/PR |
| Rate Limiting | Limitação de taxa | Política de restrição do número de requisições por origem, para mitigar abuso de recursos e negação de serviço |
| RBAC | Role-Based Access Control | Controle de acesso baseado em papéis (funções) |
| RC4 | Rivest Cipher 4 | Algoritmo de criptografia legado/proibido (ver 6.2) |
| RFC 7807 | Request for Comments 7807 | Padrão "Problem Details" para erros HTTP |
| Rollback | — | Plano e procedimento de retorno ao estado anterior após uma liberação em produção |
| RSA | Rivest-Shamir-Adleman | Algoritmo de criptografia assimétrica aprovado (2048 bits ou superior) |
| SaaS | Software as a Service | Software como serviço |
| SAST | Static Application Security Testing | Teste Estático de Segurança de Aplicações |
| SCA | Software Composition Analysis | Análise de Composição de Software (dependências de terceiros) |
| SDD | Ciclo de desenvolvimento seguro | Ciclo de vida de desenvolvimento seguro adotado pela equipe, composto pelas etapas de Concepção, Especificação, Construção, Rollout e Sustentação |
| SDLC | Software Development Life Cycle | Ciclo de Vida do Desenvolvimento de Software |
| Security by Default | Segurança por Padrão | Princípio segundo o qual a configuração mais segura é a padrão do sistema |
| Security by Design | Segurança por Design | Princípio segundo o qual a segurança é considerada desde a concepção da solução |
| SGBD | Sistema Gerenciador de Banco de Dados | A tecnologia e a versão devem ser confirmadas no ambiente. |
| SHA | Secure Hash Algorithm | Família de algoritmos de hash. Aprovado a partir de SHA-2 (SHA-256 ou superior). SHA-1 é legado/proibido (ver 6.2) |
| SLF4J | Simple Logging Facade for Java | Fachada de registro de eventos. |
| Slopsquatting | — | Publicação maliciosa de pacotes com nomes inexistentes sugeridos por ferramentas de IA, explorando a instalação inadvertida pelo desenvolvedor |
| SQL | Structured Query Language | Linguagem de consulta a bancos de dados relacionais |
| SSL | Secure Sockets Layer | Protocolo legado e proibido em todas as versões (substituído por TLS) |
| Stacked Queries | Consultas empilhadas | Técnica de injeção em que múltiplos comandos SQL são executados em uma única requisição, separados por ponto e vírgula |
| Sunset | Descontinuação | Estado de tecnologia em processo de desativação, que não deve receber novos desenvolvimentos |
| TCP | Transmission Control Protocol | Protocolo de transporte orientado a conexão |
| TDE | Transparent Data Encryption | Criptografia Transparente de Dados (em repouso) |
| TLS | Transport Layer Security | Protocolo de segurança na camada de transporte. Mínimo TLS 1.2, preferencial TLS 1.3 |
| UI/UX | User Interface / User Experience | Interface e experiência do usuário |
| XSS | Cross-Site Scripting | Injeção de script entre sites |
| Zero Trust | — | Modelo de segurança que não presume confiança implícita entre serviços ou usuários |

## 4. Referências

- **Item 6.** Política de Desenvolvimento Seguro (POL-DS-001) — documento correlato de natureza estratégica.

- **Item 7.** ISO/IEC 27001:2022 — Anexo A, controles A.8.25, A.8.27, A.8.28, A.8.29, A.8.31, A.8.32 e A.8.33.

- **Item 8.** ISO/IEC 42001 — Sistema de Gestão de Inteligência Artificial (referência emergente).

- **Item 9.** OWASP Top 10.

- **Item 10.** Lei Geral de Proteção de Dados Pessoais (LGPD) — Lei Federal nº 13.709/2018.

## 5. Recursos

### 5.1. Pessoas

- **Item 11.** Gestor de Desenvolvimento.

- **Item 12.** Papéis Sêniores: Arquiteto de Software, Staff Engineer, DEV Especialista, Tech Lead.

- **Item 13.** Desenvolvedores.

- **Item 14.** Engenheiros de QA.

- **Item 15.** Equipe de DevOps e CyberSec.

- **Item 16.** Construtor (Desenvolvedor ou Pessoa de Negócio) — fluxo low-code / atendimento direto.

- **Item 17.** Revisor Técnico (perfil técnico obrigatório, nunca definido por hierarquia) — fluxo low-code / assistido por IA.

### 5.2. Tempo de Execução

Variável conforme a etapa do SDD, a complexidade da demanda e o nível de risco classificado. Os ciclos de revisão técnica têm caráter iterativo: a atividade permanece retida na etapa de revisão pelo tempo necessário até que a conformidade total seja atingida, sem prazo fixo predeterminado.

### 5.3. Softwares

| Ferramenta / Sistema | Finalidade |
| --- | --- |
| Verificação de segurança | Selecionar ferramentas homologadas para SAST, SCA e DAST. Integrar os controles de aprovação ao commit e à revisão. A presença dessas ferramentas na esteira requer evidência própria. |
| Ferramenta oficial de gestão de demandas e fluxo de trabalho da área | Registro, triagem e acompanhamento de demandas de qualquer trilha (tradicional ou low-code). Hospeda a atividade obrigatória de Revisão Técnica. |
| Ferramenta oficial de gestão de incidentes/tickets | Registro de incidentes/problemas e vínculo de evidências ao fluxo de GMUD. |
| Build e dependências | Identificar por componente os manifestos Gradle ou Maven, package.json, composer.json, pubspec.yaml e requirements.txt, entre outros. Verificar scripts, versões resolvidas e integridade das ferramentas de build. |
| Plataformas de automação, low-code e IA, se aplicáveis | Construção de produtos e automações fora da esteira tradicional de engenharia, versionadas em Git controlado pela própria plataforma (ex.: por meio de worktrees e branches). |
| Ferramentas e modelos de IA homologados pela equipe | Uso restrito no desenvolvimento assistido por IA. Nenhuma outra ferramenta ou modelo pode receber dados de cliente, PII, segredos ou código proprietário sensível. |
| Sistema de Gerenciamento de Chaves (KMS) | Geração, armazenamento, rotação e revogação de chaves criptográficas e segredos. |
| Persistência e SQL | Validar o driver e o dialeto de cada aplicação. Consultas parametrizadas são obrigatórias também em JDBC e nas operações SQL diretas de um ORM. |
| Clientes HTTP | OkHttp, Axios e Dio aparecem em diferentes manifestos. Verificar certificados, limites de tempo e proteção de cabeçalhos antes de usar o cliente do componente. |
| Gson e JSON | Gson aparece em projetos Java. Validar estrutura, tipos e campos permitidos com a biblioteca de cada aplicação. |
| KeyStore, SSLContext e X.509 | Quando aplicável em Java, controlar armazenamento, permissões, rotação e validade dos certificados. Confirmar a configuração de cada ambiente. |
| Registros e interceptadores | Verificar a configuração efetiva de mascaramento, inclusive nos clientes HTTP. |
| Ferramentas de teste | Mockito, Jest e Vitest aparecem em manifestos distintos. Exigir relatórios da revisão avaliada para comprovar execução e cobertura. |

Consultar Desenvolvimento → Stacks. Conferir o manifesto de cada módulo, o código e a automação da revisão avaliada. Registrar as tecnologias ainda sem classificação. Uma dependência declarada não comprova uso, homologação ou configuração de produção.

## 6. Descrição

O processo é organizado por etapa do ciclo de vida de desenvolvimento seguro (SDD), por aspecto (código, infraestrutura e dados) na etapa de Construção e, quando a construção ocorrer fora da esteira tradicional de engenharia (plataformas low-code ou assistidas por IA), pela esteira alternativa descrita em 6.3.8. O rigor e as evidências exigidas em cada etapa são proporcionais ao nível de risco da demanda, classificado conforme os critérios da Política correlata (Seção 4.1), com o detalhamento operacional no Anexo C desta Instrução.

### 6.1. Concepção

Aplica-se estritamente às demandas de manutenção preventiva ou evolutiva. Manutenções corretivas seguem o processo descrito em 6.5 Sustentação.

- **Item 18.** Manter a demanda com registro ativo e aprovado na ferramenta oficial de gestão de demandas da área — nenhuma atividade, incluindo produtos e automações nascidos de atendimento ou conversa direta com o cliente, pode iniciar sem esse registro.

- **Item 19.** Classificar o nível de risco da demanda (Baixo, Médio, Alto ou Crítico), conforme os critérios definidos na Política correlata, registrando a classificação na própria ferramenta oficial de gestão de demandas.

- **Item 20.** Delimitar as camadas afetadas, incluindo módulos da aplicação, consultas SQL, integrações HTTP, autenticação por certificados e eventuais microsserviços.

- **Item 21.** Verificar que os objetivos de negócio mapeados nascem alinhados aos princípios de Segurança por Design e por Padrão.

- **Item 22.** Confirmar que a área de Engenharia de Software não terá, em nenhuma hipótese, acesso a dados reais ou ambientes de produção de clientes durante a concepção da demanda.

Responsável: Gestor de Desenvolvimento (esteira tradicional) ou Construtor + Revisor Técnico (esteira low-code/atendimento direto — ver 6.3.8). Evidência: registro ativo com objetivos de segurança e nível de risco delimitados.

### 6.2. Especificação (Design)

- **Item 23.** Inserir critérios de aceitação focados em segurança cibernética e conformidade com a ISO/IEC 27001:2022.

- **Item 24.** Adotar exclusivamente algoritmos criptográficos homologados: AES (256 bits, preferencialmente em modo autenticado), RSA (2048 bits ou superior), criptografia de curvas elípticas (ECC/ECDSA/ECDH) e funções hash da família SHA-2 (SHA-256 ou superior). Verificar que nenhum algoritmo proibido (DES, 3DES, RC4, MD5, SHA-1) será introduzido.

- **Item 25.** Registrar formalmente o uso remanescente de algoritmos proibidos em sistemas legados e priorizá-lo para remediação, vinculando o tratamento ao registro da demanda correspondente.

- **Item 26.** Prever que toda exposição e comunicação de serviços web ocorrerá via HTTPS, com TLS 1.2 no mínimo (TLS 1.3 preferencial para TCP) ou DTLS para datagramas. É proibido o uso de SSL, em todas as suas versões, e de TLS em versões anteriores à 1.2.

- **Item 27.** Quando aplicável a arquitetura de microsserviços: projetar comunicação interna criptografada via mTLS e autenticada. Garantir que o tráfego externo passe obrigatoriamente pelo API Gateway, sem exposição direta de portas de backend. Especificar validação de acesso granular (RBAC/ABAC) individualmente em cada serviço.

- **Item 28.** Quando os mecanismos plenos de controle de API (Zero Trust, API Gateway, RBAC/ABAC) não estiverem disponíveis ou não forem controláveis na plataforma de construção (ex.: low-code), avaliar criticamente a necessidade real de cada endpoint exposto, restringir seu acesso por algum mecanismo disponível e garantir que nenhuma mensagem ou código de erro de banco de dados, stack trace ou detalhe interno seja exposto nas respostas.

- **Item 29.** Planejar acesso mínimo a bancos e APIs com gestão de identidades, perfis de acesso, grupos de segurança e redes isoladas.

- **Item 30.** Planejar o armazenamento de credenciais, chaves criptográficas e segredos em um Sistema de Gerenciamento de Chaves (KMS) gerenciado ou em cofre de segredos aprovado. É proibido versionar segredos no código-fonte. Se o ambiente ainda não oferecer o mecanismo, registrar exceção conforme o Anexo D, com prazo para adoção.

- **Item 31.** Exigir criptografia em repouso nos volumes e nas instâncias dos bancos de dados da aplicação e de seus serviços, com criptografia transparente (TDE) ou chaves gerenciadas. Registrar o mecanismo confirmado no ambiente. Se o ambiente não oferecer o mecanismo, registrar exceção conforme o Anexo D.

- **Item 32.** Caso haja necessidade extrema de usar dados de produção para homologar a especificação, prever anonimização/mascaramento prévio em conformidade com a LGPD.

- **Item 33.** Submeter o artefato produzido à Revisão Técnica por um papel sênior (Arquiteto de Software, Staff Engineer, DEV Especialista ou Tech Lead), repetindo os ciclos de ajuste necessários até total conformidade, antes de avançar para a Construção.

Responsáveis: Arquitetos de Software, Staff Engineers, Tech Leads. Evidência: artefato técnico aprovado após ciclos da atividade de revisão técnica.

### 6.3. Construção (Desenvolvimento)

Fase ativa de codificação, focada em validação contínua. O identificador único da demanda deve ser formalmente referenciado no histórico de commits, na abertura do Merge/Pull Request (MR/PR) e na documentação técnica revisada. As bibliotecas e frameworks citados a seguir são exemplos não exaustivos por stack — os mesmos conceitos de segurança aplicam-se a qualquer linguagem ou tecnologia utilizada (princípio de agnosticismo tecnológico da Política correlata).

#### 6.3.1. Interfaces web — conteúdo e sessão, quando aplicável

- **Item 34.** Quando houver interface web, não inserir HTML dinâmico sem sanitização prévia por biblioteca homologada.

- **Item 35.** Para autenticação web por cookie, armazenar os tokens de sessão, inclusive JWT quando aplicável, somente em cookies com Secure, HttpOnly e SameSite=Strict.

- **Item 36.** Configurar uma política de segurança de conteúdo (CSP) restritiva na distribuição das interfaces web.

#### 6.3.2. Interfaces web — renderização e proteção de requisições

- **Item 37.** Manter o escape contextual de conteúdo ativo por padrão em todas as telas.

- **Item 38.** Proibir mecanismos que dispensem o escape de HTML, scripts ou URLs de recursos. Qualquer exceção exige sanitização rigorosa e validação para o contexto de destino.

- **Item 39.** Renderizar conteúdo HTML apenas após sanitização. Para texto simples, usar inserção como texto ou interpolação com escape automático.

- **Item 40.** Não concatenar entradas de usuários a modelos HTML no servidor antes da renderização no navegador. Prevenir a injeção de expressões em templates (CSTI).

- **Item 41.** Exibir dados enviados pelo usuário em elementos que não interpretem expressões ou instruções de template.

- **Item 42.** Em sessões baseadas em cookies, alinhar o nome do cookie e o cabeçalho do token CSRF entre cliente e servidor. Validar a proteção nas operações que alterem dados.

- **Item 43.** Não expor tokens de autenticação ou dados confidenciais em variáveis globais ou estado compartilhado da interface.

- **Item 44.** O servidor deve emitir o cookie de sessão via Set-Cookie com Secure, HttpOnly e SameSite=Strict. O código do navegador não deve ler nem gravar o cookie de sessão.

- **Item 45.** Aplicar CSP restritiva e configurar o mecanismo de renderização para não avaliar código dinâmico nem gerar estilos inline sem autorização.

Nota: módulos legados seguem em processo de descontinuação (sunset) e não devem receber novos desenvolvimentos.

#### 6.3.3. Código — Backend: Persistência Segura e Validação no Servidor

- **Item 46.** No acesso a dados, usar consultas parametrizadas em JDBC ou outra camada de persistência equivalente. Vincular os parâmetros separadamente da instrução SQL, inclusive nas consultas carregadas de arquivos. Proibir a concatenação de entradas de usuários.

- **Item 47.** Bloquear comandos de sistema operacional na conta da aplicação. Verificar as permissões administrativas efetivas do banco, independentemente da biblioteca usada.

- **Item 48.** Filtros dinâmicos somente quando todos os componentes estiverem preparados contra injeção de SQL.

- **Item 49.** Centralizar o tratamento de SQLException e demais erros. Manter detalhes técnicos em registros internos protegidos. Não retornar mensagens nativas, códigos do banco nem pilhas de execução. Fornecer ao usuário um identificador de referência.

- **Item 50.** Validar no servidor tipo, tamanho e formato de toda requisição recebida pelas APIs, sem depender de validações exclusivas do frontend.

#### 6.3.4. Código — Backend de Microsserviços: Persistência e Segurança Inter-Serviços

- **Item 51.** Nos serviços, usar consultas parametrizadas ou mapeamento objeto-relacional seguro. Não compor instruções SQL por concatenação de texto do usuário.

- **Item 52.** Desabilitar por padrão a execução de múltiplas instruções em uma única chamada na configuração do driver, quando disponível. Verificar que a conexão não aceite consultas empilhadas indevidas.

- **Item 53.** Restringir comandos utilitários e administrativos, execução de programas externos e importação de arquivos pelo banco. A conta de cada serviço deve ter privilégios mínimos e não pode ser superusuária.

- **Item 54.** Em microsserviços, aplicar Zero Trust. Encaminhar o tráfego externo pelo gateway de APIs, sem expor portas internas. Autenticar e criptografar a comunicação entre serviços por mTLS. Propagar a identidade de origem ou utilizar tokens assinados de curta duração. Cada serviço deve validar suas próprias autorizações por função ou atributo.

- **Item 55.** Tratar exceções da aplicação de forma centralizada. Converter falhas em respostas padronizadas de Problem Details (RFC 7807, substituída pela RFC 9457), sem revelar exceções SQL ou detalhes da JVM. Preservar o diagnóstico somente em logs internos protegidos.

#### 6.3.5. Infraestrutura, Dados e Observabilidade

- **Item 56.** Gerar logs estruturados (preferencialmente em formato JSON), enviados a ferramenta centralizada de agregação.

- **Item 57.** Não registrar dados pessoais, senhas, CPF, cartões, tokens, chaves ou outros segredos. Aplicar filtros de mascaramento no destino dos logs, inclusive nos eventos estruturados e nos interceptadores HTTP. Verificar cabeçalhos e corpos de mensagens.

- **Item 58.** Aplicar Rate Limiting nos microsserviços de borda para mitigar ataques de negação de serviço (DDoS) e exaustão de conexões.

- **Item 59.** Implementar interrupção de chamadas a dependências instáveis (circuit breaker) com solução madura e avaliada para a stack. Documentar limites de tempo e critérios de recuperação para clientes HTTP, evitando indisponibilidade em cascata.

- **Item 60.** Dimensionar os pools de conexões JDBC e HTTP, limitar a concorrência e liberar os recursos ao terminar cada operação. Evitar esgotamento das conexões disponíveis.

#### 6.3.6. Portões de Qualidade Automatizados (SAST e SCA)

- **Item 61.** Executar Análise Estática de Segurança (SAST) integrada ao fluxo de commit e abertura de MR/PR, com a obrigatoriedade definida pelo nível de risco no Anexo C. Quando o SAST for obrigatório, é vedada a integração de branches que não atinjam a nota de corte dos Quality Gates ou que apresentem vulnerabilidades críticas ou altas não mitigadas. Quando a esteira não suportar SAST, aplicar os controles equivalentes da seção 6.3.8 ou registrar exceção conforme o Anexo D.

- **Item 62.** Executar SCA em cada build de cada componente e pelo menos diariamente nas branches principais, com a obrigatoriedade definida pelo nível de risco no Anexo C. Incluir dependências diretas, transitivas e artefatos fornecidos pelo ambiente. Quando o SCA for obrigatório, bloquear o build diante de vulnerabilidades críticas ou altas sem mitigação aprovada. Consultar o Anexo E antes de adotar ou atualizar bibliotecas. Arquivar relatórios e decisões no pipeline, vinculados à demanda, para auditoria ISO 27001.

#### 6.3.7. Revisão Técnica

- **Item 63.** Submeter toda implementação à atividade obrigatória de "Revisão Técnica" na ferramenta oficial de gestão de demandas.

- **Item 64.** A revisão deve ser realizada e aprovada por papel sênior (Arquiteto de Software, Staff Engineer, DEV Especialista ou Tech Lead). Repetir os ciclos de implementação/feedback/revisão necessários até que a entrega cumpra todos os requisitos, mitigue os apontamentos dos portões de qualidade e atinja o nível de qualidade exigido. A atividade permanece retida na etapa de revisão até total conformidade.

Responsáveis: Desenvolvedores, Engenheiros de QA e papéis sêniores. Evidência: commits identificados + Quality Gates validados + atividade de revisão concluída.

#### 6.3.8. Esteira Alternativa de Desenvolvimento — Low-Code e Assistido por IA

Quando a construção ocorre em plataformas de automação, o versionamento pode ocorrer em Git controlado pela própria plataforma (ex.: por meio de worktrees e branches), sem Merge Request aprovado, sem SAST e sem pipeline de CI/CD. Nesses casos, os portões automatizados das Seções 6.3.6 e 6.3.7 são substituídos pelos seguintes controles equivalentes obrigatórios:

- **Item 65.** Formalizar a demanda na ferramenta oficial de gestão de demandas da área antes do início da construção, incluindo a classificação do nível de risco (ver 6.1).

- **Item 66.** Submeter a solução à revisão técnica humana obrigatória por um Revisor Técnico de perfil técnico (nunca escolhido por hierarquia ou cargo de gestão), que avalia segurança, design de API e UI/UX.

- **Item 67.** Executar QA obrigatório para todo produto, tela ou funcionalidade nova, com critérios de aceite documentados.

- **Item 68.** Produzir documentação técnica e de negócio suficiente para o repasse formal à Sustentação.

- **Item 69.** Realizar handoff formal e subida controlada em produção, com evidência da aprovação do Revisor Técnico.

A ausência de portões automatizados (SAST, CI/CD) não dispensa o objetivo de segurança que eles atendem — apenas muda a forma da evidência, que passa a ser humana e documental.

Segurança de APIs nesta esteira: quando mecanismos como Zero Trust, API Gateway ou RBAC não estiverem disponíveis ou controláveis na plataforma, o Revisor Técnico deve avaliar a necessidade real de cada endpoint exposto, restringir seu acesso por algum mecanismo disponível e certificar que nenhuma mensagem de erro de banco de dados ou detalhe interno seja exposto nas respostas.

Responsáveis: Construtor (Desenvolvedor ou Pessoa de Negócio), Revisor Técnico, QA. Evidência: demanda formalizada + revisão técnica humana registrada + QA aprovado + documentação de repasse + handoff com implantação controlada.

#### 6.3.9. Desenvolvimento Assistido por Inteligência Artificial — Controles Operacionais

- **Item 70.** Verificar, antes de adotar qualquer biblioteca ou pacote sugerido por ferramentas de IA, sua existência, oficialidade e manutenção ativa, prevenindo a instalação de pacotes inexistentes ou maliciosos (slopsquatting).

- **Item 71.** Nunca enviar dados de cliente, dados pessoais (PII), segredos ou código proprietário sensível a modelos ou serviços de IA não homologados pela equipe.

- **Item 72.** Utilizar exclusivamente ferramentas e modelos de IA homologados pela equipe no desenvolvimento.

- **Item 73.** Tratar instruções, entradas de usuário e dados que alimentam agentes de IA como superfície de ataque, validando-os antes de qualquer ação sensível (prevenção de prompt injection).

- **Item 74.** Submeter todo código ou automação gerado com apoio de IA aos mesmos controles de qualquer código (revisão, gates e testes), de forma proporcional ao nível de risco da demanda — a responsabilidade permanece com a pessoa que o integra e o promove.

### 6.4. Rollout (Deployment)

- **Item 75.** Quando o Anexo C exigir DAST para o nível de risco da demanda, concluir com sucesso os testes automatizados de DAST, comprovando ausência de achados críticos pendentes como pré-requisito de promoção a produção.

- **Item 76.** Consolidar no pipeline os relatórios de varredura (SAST, SCA, DAST) e as decisões de tratamento aprovadas, vinculados à demanda, para fins de auditoria ISO 27001.

- **Item 77.** Abrir fluxo formal de Gestão de Mudanças (GMUD) contendo: vínculo comprobatório do ticket aprovado na ferramenta oficial de gestão de incidentes/tickets. Evidências de aprovação dos Quality Gates no commit. Assinatura técnica da revisão emitida pelo papel sênior. E plano de implantação detalhado acompanhado do plano de rollback.

- **Item 78.** Certificar que o acesso administrativo a ambientes de nuvem, ambientes produtivos, repositórios de código-fonte e pipelines de CI/CD exige autenticação multifator (MFA) ativa. Em caso de necessidade técnica pontual (atendimento a incidente), o acesso deve ser concedido temporariamente pelo cliente e revogado ao término do atendimento.

Responsáveis: Equipe de DevOps e CyberSec, QA. Evidência: relatório de testes DAST sem impeditivos + fluxo de GMUD autorizado via ticket na ferramenta oficial de gestão de incidentes/tickets.

### 6.5. Sustentação (Manutenção Corretiva)

Aplica-se estritamente às demandas corretivas originadas de Incidentes/Problemas identificados em ambiente produtivo.

- **Item 79.** Registrar formalmente o incidente/problema como ticket ativo na ferramenta oficial de gestão de incidentes/tickets antes do início de qualquer ação de correção.

- **Item 80.** Caso a resolução exija intervenção/diagnóstico direto no ambiente do cliente, o acesso deve ser concedido temporária e explicitamente pelo próprio cliente, e integralmente revogado ao término do atendimento — a Engenharia de Software mantém acesso zero permanente.

- **Item 81.** Quando for indispensável replicar uma base de produção do cliente para reproduzir a falha, anonimizar ou mascarar os dados previamente por processo automatizado, em conformidade com a LGPD.

- **Item 82.** Manter os padrões de codificação segura no reparo. Utilizar consultas parametrizadas ou camada de persistência segura, sem concatenação dinâmica de entradas nem soluções improvisadas.

- **Item 83.** Garantir que as chamadas de log nas linhas alteradas continuem respeitando os padrões de mascaramento (sem senhas, CPF, cartões, tokens ou PII no corpo dos logs).

- **Item 84.** Garantir que novas exceções geradas pela alteração sejam capturadas centralizadamente pelo manipulador global, exibindo apenas payloads amigáveis (RFC 7807) ao usuário final.

- **Item 85.** A branch do hotfix deve passar limpa pelos Quality Gates de SAST/SCA no commit/PR, sem introduzir novas vulnerabilidades críticas ou altas.

- **Item 86.** Submeter a correção à Revisão Técnica de emergência na ferramenta oficial de gestão de demandas, validada por papel sênior, certificando ausência de efeitos colaterais de segurança ou quebras de arquitetura.

- **Item 87.** Abrir e executar GMUD corretiva, vinculando: ticket de origem aprovado na ferramenta oficial de gestão de incidentes/tickets. Evidências de aprovação de segurança colhidas no commit. Voto de validação do revisor sênior. E plano de implantação ágil com plano de rollback detalhado.

Responsáveis: Gestor de Desenvolvimento/Tech Lead, Desenvolvedores, DevOps/CyberSec. Evidência: ticket resolvido na ferramenta oficial de gestão de incidentes/tickets + Quality Gates validados no commit + GMUD fechada com rollback mapeado.

### 6.6. Exceções e Aceitação de Risco

Aplica-se a qualquer etapa quando um controle desta instrução ou da POL-DS-001 não puder ser cumprido.

a) Registrar a exceção na demanda antes de avançar, pelo modelo do Anexo D: controle afetado, justificativa técnica, controle compensatório, risco residual, responsável, prazo de validade e data de revisão.

b) Obter a aprovação conforme o nível de risco: Baixo e Médio pelo papel sênior da revisão técnica; Alto e Crítico também pela Gestão de Desenvolvimento e pela equipe de DevOps e CyberSec.

c) Revisar as exceções na data registrada. Exceção vencida volta a exigir o controle original.

d) Tratar a falta de ferramenta ou de mecanismo no ambiente (por exemplo SAST, KMS ou TDE) como exceção com prazo de correção, nunca como dispensa do controle.

Responsáveis: quem conduz a demanda, papel sênior da revisão técnica e, nos riscos Alto e Crítico, Gestão de Desenvolvimento e DevOps/CyberSec. Evidência: registro da exceção aprovado e vinculado à demanda.

## 7. Anexos

### Anexo A — Checklist de Segurança por Etapa do SDD

Formulário de verificação a ser preenchido em cada etapa do ciclo de desenvolvimento, como evidência complementar de conformidade.

#### 01. Concepção

Aplica-se estritamente às demandas de manutenção preventiva ou evolutiva. Manutenções corretivas seguem o processo descrito em 6.5 Sustentação.

- **Item 88.** A manutenção está registrada por meio de registro ativo e aprovado na ferramenta oficial de gestão de demandas da área?

- **Item 89.** O nível de risco da demanda foi classificado (Baixo, Médio, Alto ou Crítico), conforme os critérios da Política correlata?

- **Item 90.** O escopo identifica módulos da aplicação, consultas SQL, integrações HTTP e demais serviços afetados?

- **Item 91.** Os objetivos de negócio mapeados nasceram em conformidade com Segurança por Design e por Padrão?

- **Item 92.** Foi garantido que a Engenharia de Software não terá, em hipótese alguma, acesso a dados reais ou ambientes de produção de clientes durante a concepção?

#### 02. Especificação

- **Item 93.** Foram inseridos critérios de aceitação focados em segurança cibernética e conformidade com a ISO/IEC 27001:2022?

- **Item 94.** As especificações adotam exclusivamente algoritmos aprovados (AES-256, RSA-2048+, ECC/ECDSA/ECDH, SHA-2) e excluem algoritmos proibidos (DES, 3DES, RC4, MD5, SHA-1)?

- **Item 95.** O uso remanescente de algoritmos proibidos em sistemas legados foi registrado e priorizado para remediação, com o tratamento vinculado à demanda?

- **Item 96.** O desenho técnico prevê exposição e comunicação via HTTPS, com TLS 1.2+ (TLS 1.3 preferencial) ou DTLS para datagramas, sem qualquer uso de SSL ou de TLS anterior à versão 1.2?

- **Item 97.** Quando aplicável a microsserviços: comunicação interna via mTLS autenticada. Tráfego externo via API Gateway sem exposição direta de portas. Validação de acesso granular (RBAC/ABAC) por serviço?

- **Item 98.** Quando os mecanismos plenos de controle de API não estiverem disponíveis (ex.: plataformas low-code), foi avaliada a necessidade real de cada endpoint e prevista alguma forma de restrição de acesso?

- **Item 99.** Os perfis de acesso, as regras de rede e o isolamento entre ambientes limitam bancos e APIs ao privilégio mínimo?

- **Item 100.** O armazenamento de credenciais e segredos foi planejado via KMS gerenciado ou cofre de segredos aprovado, sem versionamento no código-fonte, ou há exceção registrada no Anexo D?

- **Item 101.** A arquitetura prevê criptografia em repouso (TDE ou chaves gerenciadas) nos bancos corporativos e de microsserviços, ou há exceção registrada no Anexo D?

- **Item 102.** Caso haja necessidade de dados de produção para homologação, está prevista anonimização/mascaramento conforme a LGPD?

- **Item 103.** O artefato foi avaliado e aprovado por papel sênior, após os ciclos de ajuste necessários?

#### 03. Construção

Fase ativa de desenvolvimento e codificação, focada em validação contínua.

- **Item 104.** O identificador da demanda foi referenciado no histórico de commits, na abertura do MR/PR e na documentação técnica revisada?

- **Item 105.** Quando houver interface web, o HTML dinâmico é sanitizado, a sessão usa cookies protegidos e a distribuição aplica CSP restritiva?

- **Item 106.** Foram conferidos escape contextual, renderização sem execução de templates de usuário, proteção CSRF, ausência de tokens no estado global e restrições a código dinâmico?

- **Item 107.** O código do servidor vincula os parâmetros SQL sem concatenar entradas, valida tipos, tamanhos e formatos no servidor e impede comandos de sistema pela conta do banco?

- **Item 108.** Cada serviço usa persistência parametrizada e privilégios mínimos, sem superusuário, consultas empilhadas indevidas, execução externa ou importação administrativa de arquivos?

- **Item 109.** Erros e exceções nativas são capturadas centralizadamente e convertidas em payloads genéricos (RFC 7807)?

- **Item 110.** Os logs respeitam os padrões de mascaramento, sem dados sensíveis, credenciais ou PII?

- **Item 111.** Há Rate Limiting, mecanismos de tolerância a falhas (circuit breaker) e dimensionamento de connection pool configurados, com a biblioteca madura da stack?

- **Item 112.** A alteração passou por SAST e SCA conforme o nível de risco do Anexo C, no build de cada componente afetado, incluindo dependências transitivas e artefatos externos, sem vulnerabilidades críticas ou altas pendentes nem bibliotecas restritas pelo Anexo E?

- **Item 113.** A implementação foi inspecionada e aprovada por papel sênior na atividade de Revisão Técnica, após os ciclos necessários?

#### 04. Rollout

Fase de liberação controlada em produção e validação final dos portões de governança.

- **Item 114.** Quando exigidos pelo Anexo C, os testes de DAST foram concluídos com sucesso, sem achados críticos pendentes?

- **Item 115.** Os relatórios de SAST, SCA e DAST e as decisões de tratamento foram consolidados no pipeline e vinculados à demanda?

- **Item 116.** O fluxo de GMUD foi aberto contendo: ticket aprovado na ferramenta oficial de gestão de incidentes/tickets, evidências de Quality Gates, assinatura técnica da revisão sênior e plano de implantação com plano de rollback?

- **Item 117.** O acesso administrativo a ambientes de nuvem, ambientes produtivos, repositórios de código-fonte e pipelines de CI/CD exige MFA ativa? Em caso de atendimento a incidente, o acesso foi concedido temporariamente pelo cliente e revogado ao término?

#### 05. Sustentação

Aplica-se estritamente às demandas de manutenção corretiva originadas de Incidentes/Problemas em produção.

- **Item 118.** O incidente está formalmente registrado e ativo em ticket na ferramenta oficial de gestão de incidentes/tickets antes do início da correção?

- **Item 119.** Em caso de necessidade de acesso ao ambiente do cliente, o acesso foi concedido temporária e explicitamente pelo cliente, e revogado ao término (acesso zero permanente da Engenharia)?

- **Item 120.** Caso replicada uma base de produção para depuração, os dados foram anonimizados/mascarados conforme a LGPD?

- **Item 121.** A correção preserva os padrões de codificação segura — consultas parametrizadas/ORM seguro, sem atalhos ou concatenação dinâmica?

- **Item 122.** Os logs das linhas alteradas seguem os padrões de mascaramento (sem PII, senhas, cartões, tokens)?

- **Item 123.** Exceções geradas pela alteração são capturadas centralizadamente, exibindo apenas payloads genéricos (RFC 7807)?

- **Item 124.** A branch do hotfix passou limpa pelos Quality Gates de SAST/SCA, sem novas vulnerabilidades críticas/altas?

- **Item 125.** A correção foi submetida à Revisão Técnica de emergência, na ferramenta oficial de gestão de demandas, e validada por papel sênior?

- **Item 126.** A GMUD corretiva foi aberta vinculando: ticket de origem na ferramenta oficial de gestão de incidentes/tickets, evidências de segurança, voto do revisor sênior e plano de implantação com rollback?

#### 06. Esteira Alternativa (Low-Code / Assistido por IA)

Aplica-se a produtos e automações construídos fora da esteira tradicional de engenharia, inclusive os iniciados por atendimento direto ao cliente.

- **Item 127.** A demanda foi formalizada na ferramenta oficial de gestão de demandas, com o nível de risco classificado?

- **Item 128.** A revisão técnica humana foi registrada e realizada por pessoa de perfil técnico, nunca escolhida por hierarquia ou cargo de gestão?

- **Item 129.** O QA obrigatório foi executado para toda funcionalidade ou tela nova?

- **Item 130.** A documentação técnica e de negócio foi produzida para o repasse formal à Sustentação?

- **Item 131.** O handoff formal e a subida controlada em produção foram realizados, com evidência da aprovação do Revisor Técnico?

- **Item 132.** Toda dependência sugerida por ferramentas de IA foi verificada quanto à existência, oficialidade e manutenção ativa antes da adoção?

- **Item 133.** Nenhum dado de cliente, dado pessoal (PII), segredo ou código proprietário sensível foi enviado a modelo ou serviço de IA não homologado?

### Anexo B — Matriz de Responsabilidades Detalhada

| Papel / Cargo | Responsabilidade Operacional Detalhada |
| --- | --- |
| Gestor de Desenvolvimento | Garantir o alinhamento das atividades com o fluxo regulamentado na ferramenta oficial de gestão de demandas, assegurar que nenhuma atividade pule a atividade de revisão técnica obrigatória, e consolidar as métricas/evidências para as auditorias da ISO 27001. |
| Papéis Sêniores (Arquitetos de Software, Staff Engineers, DEV Especialistas e Tech Leads) | Atuar como revisores mandatórios na etapa dedicada da ferramenta oficial de gestão de demandas. Inspecionar códigos e documentos. Conduzir quantos ciclos de revisão e feedback forem necessários para certificar a conformidade com os requisitos e critérios de segurança (SAST/SCA, OWASP, dialeto SQL do projeto, integrações Java, entre outros). |
| Desenvolvedores | Construir código seguro, submeter as entregas à validação no commit (SAST/SCA), atuar ativamente nos ciclos iterativos de correção propostos pelos revisores sêniores e manter os registros das demandas atualizados. |
| Engenheiros de QA | Validar os critérios de aceitação funcionais, não funcionais e de segurança das entregas. Gerenciar o ciclo de testes de forma integrada na ferramenta oficial de gestão de demandas. |
| Equipe de DevOps e CyberSec | Assegurar a proteção dos ambientes de nuvem, manter os pipelines integrados de forma automatizada aos portões de qualidade, gerenciar chaves no KMS e a criptografia TDE nos servidores de banco de dados, e auditar os acessos lógicos aos repositórios. |
| Construtor (Desenvolvedor ou Pessoa de Negócio) — fluxo low-code / atendimento direto | Formalizar a demanda e o nível de risco na ferramenta oficial antes de iniciar a construção. Construir a solução em conformidade com as diretrizes de segurança aplicáveis. Submeter a entrega ao Revisor Técnico e ao QA antes do handoff. |
| Revisor Técnico (perfil técnico obrigatório) — fluxo low-code / assistido por IA | Pessoa obrigatoriamente de perfil técnico (desenvolvedor, tech lead, tech manager ou equivalente com atuação técnica direta), nunca escolhida por hierarquia ou cargo de gestão. Revisar segurança, design de API e UI/UX das soluções construídas por desenvolvedores ou pessoas de negócio, aplicando quantos ciclos de ajuste forem necessários antes do repasse. |

### Anexo C — Controles Mínimos por Nível de Risco

Operacionaliza a classificação de risco definida na Política correlata (Seção 4.1), estabelecendo o conjunto mínimo de controles exigidos por nível:

| Nível de Risco | Revisão Técnica Humana | QA Formal | Portões Automatizados (SAST/SCA/DAST) | Documentação | Rito de Deploy |
| --- | --- | --- | --- | --- | --- |
| Baixo | Revisão por par (registro simples, formalização não obrigatória) | Não obrigatório | Recomendado quando disponível na esteira | Registro simples na ferramenta oficial de gestão de demandas | Deploy padrão da plataforma/esteira |
| Médio | Obrigatória | Testes documentados | Recomendado. Obrigatório quando a esteira os suportar | Documentação técnica básica | Deploy padrão, com registro na demanda |
| Alto | Obrigatória, por pessoa de perfil técnico | Obrigatório | Obrigatórios quando a esteira suportar. Controles equivalentes da Seção 6.3.8 quando não suportar | Documentação técnica e de negócio completa | Handoff formal à Sustentação + deploy controlado |
| Crítico | Obrigatória, por pessoa de perfil técnico, com revisão de segurança dedicada | Obrigatório | Obrigatórios, incluindo DAST | Documentação completa + plano de resposta a incidentes | Aprovação formal antes da promoção + GMUD completo |

### Anexo D — Registro de Exceções

Modelo de registro exigido pela seção 6.6. Preencha um registro por controle afetado e vincule-o à demanda.

| Campo | O que registrar |
| --- | --- |
| Controle afetado | Cláusula da POL-DS-001 ou número do item desta instrução. |
| Justificativa técnica | Por que o controle não pode ser cumprido agora. |
| Controle compensatório | O que reduz o risco enquanto a exceção vale. |
| Risco residual | Nível de risco que permanece, conforme a classificação da política. |
| Responsável | Pessoa que responde pela exceção e pela correção. |
| Aprovação | Quem aprovou e quando, conforme a alínea b da seção 6.6. |
| Validade e revisão | Data de término e data da próxima revisão. |

### Anexo E — Bibliotecas com Restrição

Bibliotecas e versões com falha grave conhecida nos repositórios da organização. As entradas são propostas por PR pelo monitor de segurança ou por qualquer pessoa e só valem depois de aprovadas. Não adote nem mantenha uma versão listada sem exceção registrada no Anexo D.

| Pacote | Ecossistema | Versões afetadas | Falha (CVE ou GHSA) | Versão corrigida | Prazo por risco | Entrada |
| --- | --- | --- | --- | --- | --- | --- |
| Nenhuma entrada aprovada até 14/12/2026 | — | — | — | — | — | — |

## 8. Registros

As evidências a seguir deverão ser geradas e mantidas ao final de cada etapa do SDD ou da trilha correspondente, para auditoria interna e eventual certificação ISO/IEC 27001:2022.

| Etapa do SDD | Escopo de Manutenção | Validador do Processo | Evidência de Fechamento da Etapa |
| --- | --- | --- | --- |
| 1. Concepção | Preventiva / Evolutiva | Gestor de Desenvolvimento | Registro ativo na ferramenta oficial de gestão de demandas, com objetivos de segurança e nível de risco delimitados. |
| 2. Especificação | Preventiva / Evolutiva | Arquitetos / Tech Leads / Staffs | Artefato técnico aprovado após ciclos da atividade de revisão técnica. |
| 3. Construção | Preventiva / Evolutiva | Desenvolvedores e Engenheiros | Commits identificados + Quality Gates de SAST/SCA validados + atividade de revisão concluída. |
| 4. Rollout | Preventiva / Evolutiva | DevOps / CyberSec e QA | Relatório de testes DAST sem impeditivos + fluxo de GMUD autorizado via ticket aprovado na ferramenta oficial de gestão de incidentes/tickets. |
| 5. Sustentação | Corretiva | Gestor de Desenvolvimento / Tech Lead | Ticket resolvido na ferramenta oficial de gestão de incidentes/tickets + Quality Gates validados no commit + GMUD fechada com rollback mapeado. |
| Construção/Entrega (low-code) | Produto / Automação Low-Code | Revisor Técnico (perfil técnico) + QA | Demanda formalizada na ferramenta oficial + revisão técnica humana registrada + QA aprovado + documentação de repasse à Sustentação + handoff com implantação controlada. |
