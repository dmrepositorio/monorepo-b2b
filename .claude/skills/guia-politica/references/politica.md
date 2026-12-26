# Política de desenvolvimento seguro

POL-DS-001 · Política de desenvolvimento seguro · versão 0.3 · Minuta (sem vigência: aplique como referência e informe que o documento ainda é minuta). Cite as cláusulas pelo número, por exemplo POL-DS-001 4.8.

## 1. Objetivo

Estabelecer as diretrizes e os compromissos de segurança da informação em todo o ciclo de vida de produtos e serviços, desde a concepção, especificação e desenho até a construção, implantação, sustentação e manutenção. A proteção abrange software, infraestrutura e dados.

A equipe deve prevenir vulnerabilidades, proteger a propriedade intelectual e os dados pessoais e buscar conformidade com a ISO/IEC 27001:2022 e com as boas práticas da OWASP. Segurança por concepção (Security by Design) e por padrão (Security by Default) orientam todas as atividades de desenvolvimento.

## 2. Escopo

Esta política aplica-se a todos os produtos, serviços e automações da equipe. Abrange código-fonte, aplicações, infraestrutura computacional e de nuvem e os dados tratados, inclusive dados pessoais nos termos da LGPD. Inclui manutenção preventiva, evolutiva e corretiva.

O escopo do Sistema de Gestão de Segurança da Informação (SGSI) e a Declaração de Aplicabilidade (SoA) devem identificar o perímetro e os controles aplicáveis. Para produtos fora do perímetro, a implantação dos controles deve seguir plano progressivo com o mesmo objetivo de proteção. Esta minuta não declara certificação.

Também estão abrangidas as soluções low-code, no-code, de automação ou assistidas por IA, inclusive quando a demanda nasce de atendimento ou conversa direta com cliente ou usuário. Desenvolvedores, analistas de processos ou projetos e responsáveis de produto (PO, APO e PM) devem seguir as seções 4.5 a 4.7 e os papéis da seção 5.

Os objetivos dos controles são obrigatórios em qualquer linguagem, banco de dados, framework, plataforma ou método de construção. Tecnologias citadas nesta política e na instrução de trabalho são exemplos de implementação.

A equipe adotará progressivamente um sistema de gestão de IA, tendo a ISO/IEC 42001 como referência e observando a LGPD. O compromisso abrange o desenvolvimento assistido e as funcionalidades de IA incorporadas aos produtos.

## 3. Definições e termos

| Termo | Definição |
| --- | --- |
| ABAC (Attribute-Based Access Control) | Controle de acesso baseado em atributos. |
| Agente de IA / Fluxo Agêntico | Sistema de inteligência artificial que executa ações ou toma decisões de forma autônoma a partir de instruções e dados de entrada. |
| API (Application Programming Interface) | Interface de programação de aplicações. |
| API Gateway | Componente que centraliza, autentica e controla a exposição de APIs ao tráfego externo. |
| CI/CD (Continuous Integration / Continuous Delivery) | Integração Contínua / Entrega Contínua. |
| CyberSec (Cybersecurity) | Segurança da Informação. |
| DAST (Dynamic Application Security Testing) | Teste dinâmico de segurança de aplicações. |
| DevSecOps (Development, Security, and Operations) | Integração de segurança às práticas de desenvolvimento e operações. |
| GMUD (Gestão de Mudanças) | Processo formal de controle de mudanças em produção. |
| IAM (Identity and Access Management) | Gerenciamento de identidade e acesso. |
| ISO/IEC 27001 | Norma internacional de gestão da segurança da informação. |
| ISO/IEC 42001 | Norma internacional de sistema de gestão de inteligência artificial. |
| KMS (Key Management System) | Sistema de gerenciamento de chaves criptográficas. |
| LGPD (Lei Geral de Proteção de Dados Pessoais) | Lei Federal nº 13.709/2018. |
| Low-code / No-code | Plataformas de desenvolvimento que permitem construir aplicações com configuração visual e pouco ou nenhum código manual (ex.: Agent Studio, n8n). |
| MFA (Multi-Factor Authentication) | Autenticação por múltiplos fatores. |
| OWASP (Open Web Application Security Project) | Projeto aberto de referência em segurança de aplicações web. |
| PII (Personally Identifiable Information) | Dados pessoais identificáveis. |
| PO / APO / PM (Product Owner / Associate Product Owner / Product Manager) | Papéis de negócio que podem atuar como Construtor no fluxo low-code/atendimento direto. |
| Prompt Injection | Ataque que manipula as instruções fornecidas a um modelo ou agente de IA para alterar seu comportamento pretendido. |
| QA (Quality Assurance) | Garantia de qualidade. |
| RBAC (Role-Based Access Control) | Controle de acesso baseado em papéis (funções). |
| Rollback | Plano e procedimento de retorno ao estado anterior após uma liberação em produção. |
| SAST (Static Application Security Testing) | Teste estático de segurança de aplicações. |
| SCA (Software Composition Analysis) | Análise de composição de software (dependências de terceiros). |
| SDLC (Software Development Life Cycle) | Ciclo de vida de desenvolvimento de software. |
| Security by Default | Princípio segundo o qual a configuração mais segura é a padrão do sistema. |
| Security by Design | Princípio segundo o qual a segurança é considerada desde a concepção da solução. |
| Slopsquatting | Publicação maliciosa de pacotes com nomes inexistentes sugeridos por ferramentas de IA, explorando a instalação inadvertida pelo desenvolvedor. |
| TLS (Transport Layer Security) | Protocolo de segurança na camada de transporte. |
| UI/UX (User Interface / User Experience) | Interface e experiência do usuário. |
| Zero Trust | Modelo de segurança que não presume confiança implícita entre serviços ou usuários. |

## 4. Diretrizes

### 4.1. Classificação de Risco e Proporcionalidade dos Controles

Toda demanda deve receber uma classificação de risco quando for formalizada, conforme a seção 4.5. A equipe deve considerar, no mínimo, a criticidade para o negócio, a sensibilidade dos dados, inclusive pessoais, e a exposição da solução, distinguindo uso interno, acesso externo, internet e acesso à produção. A classificação deve ser revista sempre que houver mudança relevante de escopo.

O nível determina os controles mínimos, as verificações de qualidade, o grau de revisão técnica humana e de QA formal, a documentação e o rito de implantação. A Instrução de Trabalho de Desenvolvimento Seguro deve detalhar esses critérios no Anexo C. As demais diretrizes deste capítulo se aplicam a todas as demandas. O rigor e as evidências exigidas são proporcionais ao risco, preservada a revisão mínima da seção 4.5.

### 4.2. Segurança no Ciclo de Vida de Desenvolvimento (SDLC)

A equipe deve integrar a segurança de forma contínua e automatizada a todas as etapas do SDLC. Nenhuma alteração de código ou entrega poderá avançar sem passar pelos controles de segurança adequados ao risco, incluindo análise estática de código (SAST), análise de componentes e dependências (SCA) e testes dinâmicos de segurança (DAST). Aplicam-se os controles A.8.25 e A.8.29 da ISO/IEC 27001:2022.

Quando a plataforma não oferecer verificações automatizadas equivalentes, inclusive em fluxos low-code ou assistidos por IA, a equipe deverá executar controles humanos equivalentes, definidos na instrução de trabalho e proporcionais ao risco. A limitação da ferramenta não dispensa o objetivo de segurança.

### 4.3. Codificação Segura

O desenvolvimento deve seguir as boas práticas de codificação segura da OWASP, com verificação contínua integrada ao processo de desenvolvimento, conforme o controle A.8.28 da ISO/IEC 27001:2022. Cada projeto poderá adotar bibliotecas, frameworks e ferramentas adequadas à sua tecnologia, desde que atenda aos mesmos objetivos.

### 4.4. Arquitetura e Engenharia Segura

Todo produto e serviço deve incorporar segurança desde a concepção e adotar configurações seguras por padrão, conforme o controle A.8.27 da ISO/IEC 27001:2022.

Os dados em trânsito e em repouso devem ser protegidos por criptografia adequada. Somente algoritmos reconhecidamente robustos são permitidos. É vedado o uso de algoritmos obsoletos ou comprometidos. Ocorrências remanescentes em sistemas legados devem ser formalmente registradas e ter correção prioritária.

É proibido usar SSL em qualquer versão ou TLS anterior à versão 1.2. As chaves criptográficas e os segredos de aplicação devem ser administrados por um sistema de gestão de chaves (KMS). É vedada sua exposição em código-fonte e repositórios.

O acesso a sistemas, redes e dados deve seguir o princípio do privilégio mínimo, com gestão de identidade e acesso (IAM). A autenticação multifator (MFA) é obrigatória para acessos administrativos à nuvem, à produção, aos repositórios de código-fonte e aos pipelines de CI/CD.

A equipe deve justificar a necessidade de cada endpoint exposto, restringir o acesso e impedir que respostas revelem erros ou detalhes internos. Essas obrigações permanecem mesmo sem suporte a Zero Trust, API Gateway, RBAC ou ABAC.

### 4.5. Governança de Repositório e Gestão de Mudanças

Antes do início de qualquer atividade, toda alteração de código ou automação deve ter uma demanda formalmente registrada e aprovada na ferramenta oficial de gestão do fluxo de trabalho da equipe. A obrigação inclui solicitações recebidas em atendimento direto, independentemente da origem ou do perfil de quem constrói a solução. O registro centraliza a classificação de risco e o apontamento das atividades.

O identificador exclusivo da demanda deve constar no histórico de commits, na solicitação de mesclagem e na documentação técnica revisada. O vínculo deve permitir rastrear a demanda, o código e os artefatos até a entrega.

Toda entrega exige revisão técnica antes da promoção para produção. Conforme o risco, a revisão cabe a profissional técnico qualificado, ao responsável pelo produto ou a ambos. A revisão das manutenções e evoluções do código-fonte é o controle mínimo de qualquer liberação.

Em CI/CD, a rastreabilidade até a demanda, a evidência de aprovação e o plano de retorno (rollback) devem ser incorporados automaticamente ao pipeline e ao registro da demanda, conforme o controle A.8.32 da ISO/IEC 27001:2022. Quando esses requisitos forem atendidos, dispensa-se uma GMUD separada por liberação, salvo exigência do rito formal.

Atualizações de versão seguem a modalidade pré-aprovada ou simplificada conforme a política de gestão de mudanças. O rito formal fica reservado às situações que essa política determinar, inclusive mudanças normais, aceleradas ou emergenciais. A modalidade pré-aprovada depende de critérios formalmente definidos.

### 4.6. Segregação de Ambientes e Proteção de Dados de Teste

Desenvolvimento, testes, homologação e produção devem permanecer logicamente segregados. A equipe de Engenharia de Software não deve ter acesso a dados de clientes em nenhuma hipótese.

Quando dados de produção forem estritamente necessários para testes, deverão ser previamente anonimizados ou mascarados em conformidade com a LGPD. A preparação deve ocorrer antes da disponibilização e preservar a proibição de acesso da engenharia aos dados dos clientes. Aplicam-se os controles A.8.31 e A.8.33 da ISO/IEC 27001:2022.

### 4.7. Desenvolvimento Assistido por Inteligência Artificial e Construção Low-Code

Código e automações produzidos com IA, low-code ou no-code estão sujeitos aos mesmos controles de qualquer código, proporcionais ao risco da seção 4.1. A responsabilidade permanece integralmente com a pessoa que integra a solução e a promove para produção.

Antes de adotar qualquer biblioteca, pacote ou componente sugerido por IA, a equipe deverá confirmar sua existência, origem oficial e manutenção ativa. A verificação visa prevenir a instalação de pacotes inexistentes ou maliciosos, inclusive por slopsquatting.

Instruções, entradas de usuários e dados que alimentam agentes são superfícies de ataque. É vedada a execução de ações com base em instruções não confiáveis ou sem validação prévia, inclusive em casos de prompt injection.

Somente ferramentas e modelos de IA previamente homologados pela equipe podem ser usados no desenvolvimento. É proibido enviar dados de clientes, dados pessoais (PII), segredos ou código proprietário sensível a modelos ou serviços de IA não homologados.

O uso de IA no desenvolvimento e as funcionalidades de IA dos produtos seguirão o sistema de gestão previsto na seção 2, em alinhamento com a LGPD e com a ISO/IEC 42001 como referência. A instrução de trabalho deverá especificar ferramentas, passos técnicos e critérios de aceitação por etapa e nível de risco.

### 4.8. Exceções e Aceitação de Risco

Quando um controle desta política ou da instrução de trabalho não puder ser cumprido, a equipe deve registrar uma exceção antes de a demanda avançar. A exceção informa o controle afetado, a justificativa técnica, o controle compensatório, o risco residual, o responsável, o prazo de validade e a data de revisão. A aprovação segue o nível de risco: Baixo e Médio pelo papel sênior responsável pela revisão técnica; Alto e Crítico também pela gestão de desenvolvimento e pela segurança da informação.

Exceções vencidas voltam a exigir o controle original. O registro fica vinculado à demanda e segue o modelo do Anexo D da instrução de trabalho. A ausência de ferramenta ou de mecanismo no ambiente não dispensa o controle: ela é tratada como exceção, com prazo para correção.

### Níveis de risco

| Nível | Condições de enquadramento |
| --- | --- |
| Baixo | Demanda de uso interno, sem tratamento de dados pessoais e sem exposição externa. |
| Médio | Demanda que afeta processo interno relevante ou trata dado interno sensível, sem exposição direta a clientes. |
| Alto | Produto ou funcionalidade nova que trata dado de cliente ou dado pessoal (PII), ou que expõe uma API. |
| Crítico | Demanda que trata dado sensível em escala, possui exposição à internet, ou tem impacto direto e relevante sobre o cliente. |

## 5. Papéis e responsabilidades

### 5.1. Gestor de Desenvolvimento

Assegurar que as atividades de desenvolvimento estejam alinhadas a esta Política, garantindo que nenhuma entrega avance sem a devida revisão técnica. Consolidar as evidências de conformidade para fins de auditoria da ISO/IEC 27001.

### 5.2. Arquitetos de Software, Staff Engineers, DEV Especialistas e Tech Leads

Atuar como revisores técnicos obrigatórios de artefatos de arquitetura, especificações e código-fonte, certificando a aderência às diretrizes de segurança estabelecidas nesta Política.

### 5.3. Desenvolvedores

Construir soluções em conformidade com os padrões de segurança da equipe. Participar ativamente dos ciclos de revisão técnica até a plena conformidade das entregas.

### 5.4. Engenheiros de Qualidade (QA)

Validar os critérios de aceitação funcionais, não funcionais e de segurança das entregas, previamente à promoção para produção.

### 5.5. Equipe de DevOps e Segurança da Informação (CyberSec)

Assegurar a proteção dos ambientes de infraestrutura, a gestão de chaves e criptografia, e auditar os acessos lógicos aos sistemas e repositórios da equipe.

### 5.6. Construtor (Desenvolvedor ou Pessoa de Negócio) — fluxo low-code/atendimento direto

Formalizar a demanda na ferramenta oficial antes do início das atividades. Construir a solução em conformidade com as diretrizes desta Política, de forma proporcional ao nível de risco classificado, e submetê-la à avaliação do Revisor Técnico responsável.

### 5.7. Revisor Técnico (fluxo low-code/assistido por IA)

Revisar segurança, design de API e UI/UX das soluções construídas por desenvolvedores ou pessoas de negócio, aplicando os ciclos de ajuste necessários antes do repasse.

## 6. Referências normativas

A ISO/IEC 27001:2022 orienta o ciclo de desenvolvimento seguro (A.8.25), a arquitetura e engenharia (A.8.27), a codificação (A.8.28), os testes de segurança (A.8.29), a segregação de ambientes (A.8.31), a gestão de mudanças (A.8.32) e a proteção dos dados de teste (A.8.33).

A Instrução de Trabalho de Desenvolvimento Seguro (IT-SEC-DEV-001) detalha os procedimentos e os controles mínimos por risco no Anexo C. Sua aprovação é independente. A Política de Gestão de Mudanças permanece a formalizar.
