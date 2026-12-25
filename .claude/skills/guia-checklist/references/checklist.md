# Checklist de entrega

Mesmos itens da página Checklist de entrega do Guia Seguro versão 0.1.0: 85 itens em 6 famílias. As diretrizes SEC seguem o OWASP ASVS e o NIST SSDF, além de regras próprias para agentes de IA; a Política de desenvolvimento seguro (POL-DS-001) remete a elas como detalhamento técnico.

| Família | Entra no escopo quando | Itens |
|---|---|---|
| SEC | sempre | 14 |
| LEG | a mudança trata dados pessoais | 20 |
| SC | a mudança altera dependências ou MCP | 8 |
| UX | a mudança altera interface | 23 |
| SK | a mudança altera agente de IA ou skill | 5 |
| GIT | há commits ou versionamento | 15 |

## SEC · Diretrizes de segurança

Entra sempre no escopo.

- **SEC-001 · Mantenha segredos fora do código** (Dados e segredos) — Como verificar: Execute a detecção de segredos no diff e no histórico relevante. Registre a configuração e, quando aplicável, a evidência de revogação sem registrar os valores.
- **SEC-002 · Autorize cada acesso no servidor** (Identidade e acesso) — Como verificar: Teste usuário sem permissão, acesso entre organizações e troca de identificadores. Confirme que chamadas diretas à API preservam as mesmas restrições da interface.
- **SEC-003 · Proteja autenticação e sessões** (Identidade e acesso) — Como verificar: Teste logout, expiração, recuperação de conta e limitação de tentativas. Inspecione cookies e confirme que tokens não aparecem em URLs e logs.
- **SEC-004 · Valide entradas e parametrize consultas** (Código e APIs) — Como verificar: Teste entradas malformadas, limites, SQL injection e XSS nos pontos alterados. Revise usos de shell, HTML dinâmico e consultas construídas com strings.
- **SEC-005 · Restrinja APIs, arquivos e conexões externas** (Código e APIs) — Como verificar: Teste SSRF, travessia de diretório, arquivos inválidos e abuso de limites conforme a superfície alterada. Confirme timeouts, limites e restrições de saída na configuração do ambiente.
- **SEC-006 · Minimize e proteja dados sensíveis** (Dados e segredos) — Como verificar: Revise os campos coletados e os fluxos para terceiros. Verifique mascaramento em logs, acesso a backups e execução do descarte previsto.
- **SEC-007 · Controle dependências e artefatos** (Entrega e operação) — Como verificar: Execute análise de dependências e registre a triagem dos resultados. Confirme que o artefato pode ser relacionado ao commit e ao pipeline que o produziu.
- **SEC-008 · Revise e teste antes de entregar** (Entrega e operação) — Como verificar: Anexe resultados dos testes e análises ao registro da entrega. Confirme revisão dos fluxos de autorização, dados sensíveis e mudanças de infraestrutura afetados.
- **SEC-009 · Entregue com configuração segura** (Entrega e operação) — Como verificar: Revise configuração de produção, portas expostas e permissões. Valide restauração e rollback em ambiente controlado e registre os resultados.
- **SEC-010 · Modele ameaças nas mudanças relevantes** (Arquitetura) — Como verificar: Inclua o modelo ou análise de risco na revisão da mudança. Relacione cada risco relevante a um controle e a uma forma de verificação.
- **SEC-011 · Limite a autonomia de agentes de IA** (Agentes de IA) — Como verificar: Revise permissões e teste uma tentativa de instrução maliciosa em conteúdo externo. Registre ações e decisões com informações suficientes para auditoria, sem expor segredos.
- **SEC-012 · Verifique o código produzido por IA** (Agentes de IA) — Como verificar: Confirme que os comandos e resultados relatados correspondem à execução real. Verifique que falhas e testes não executados estão explicitamente registrados.
- **SEC-013 · Mantenha resposta a vulnerabilidades** (Entrega e operação) — Como verificar: Confirme que há responsáveis e um fluxo de triagem acessível à equipe. Verifique que correções relevantes incluem evidência de validação e análise de recorrência.
- **SEC-014 · Prefira componentes de segurança consolidados** (Arquitetura) — Como verificar: Registre componentes selecionados e decisões que demandam revisão especializada.

## LEG · Governança e conformidade

Entra no escopo quando a mudança trata dados pessoais.

- **LEG-001 · Aviso de privacidade** (Privacidade e documentos) — Evidência: Versão do aviso, data e pontos onde foi exibido.
- **LEG-002 · Termos de uso** (Privacidade e documentos) — Evidência: Texto revisado, versão e responsável.
- **LEG-003 · Evidência de aceite** (Privacidade e documentos) — Evidência: Versão, finalidade, momento e referência mínima da manifestação em registro protegido.
- **LEG-004 · Matriz de bases legais** (Privacidade e documentos) — Evidência: Finalidade, dados necessários, hipótese, justificativa e revisor.
- **LEG-005 · Registro das operações de tratamento** (Privacidade e documentos) — Evidência: Inventário com responsáveis, sistemas, destinatários, prazos e medidas de segurança.
- **LEG-006 · Relatório de impacto (RIPD)** (Privacidade e documentos) — Evidência: Triagem justificada, medidas de mitigação e relatório quando aplicável.
- **LEG-007 · Acordos com fornecedores** (Fornecedores, IA e licenças) — Evidência: Contrato ou instrumento aplicável, escopo e revisão do fornecedor.
- **LEG-008 · Resposta a incidentes** (Retenção, acesso e incidentes) — Evidência: Cronologia, decisão fundamentada de comunicar ou não e protocolos aplicáveis.
- **LEG-009 · Canal de privacidade** (Direitos dos titulares) — Evidência: Canal verificado, responsável e rotina de acompanhamento.
- **LEG-010 · Pedidos dos titulares** (Direitos dos titulares) — Evidência: Protocolo restrito, decisão, prazo e prova de resposta.
- **LEG-011 · Retenção e descarte** (Retenção, acesso e incidentes) — Evidência: Tabela de retenção, rotina de descarte e teste de execução.
- **LEG-012 · Crianças e adolescentes** (Direitos dos titulares) — Evidência: Avaliação do público, salvaguardas e comprovação cabível.
- **LEG-013 · Cookies e identificadores** (Privacidade e documentos) — Evidência: Inventário e teste das preferências no navegador.
- **LEG-014 · Uso de IA e memória MCP** (Fornecedores, IA e licenças) — Evidência: Modelo, destino, escopo autorizado e teste de leitura e gravação sem dados reais.
- **LEG-015 · Licenças e propriedade intelectual** (Fornecedores, IA e licenças) — Evidência: Licença da versão, atribuições e permissões registradas no inventário.
- **LEG-016 · Transferência internacional** (Fornecedores, IA e licenças) — Evidência: Mapa de países, destinatários, justificativa e instrumento aplicável.
- **LEG-017 · Controle de acesso** (Retenção, acesso e incidentes) — Evidência: Matriz de acesso e testes de autorização conforme SEC-002.
- **LEG-018 · Backup e recuperação** (Retenção, acesso e incidentes) — Evidência: Data do teste, integridade, tempo de recuperação e pendências.
- **LEG-019 · Anonimização e minimização** (Retenção, acesso e incidentes) — Evidência: Análise de risco residual e campos removidos.
- **LEG-020 · Decisões automatizadas** (Fornecedores, IA e licenças) — Evidência: Versão do sistema, critérios, canal de revisão e resultado protegido.

## SC · Segurança da cadeia de suprimentos

Entra no escopo quando a mudança altera dependências ou MCP.

- **SC-001 · Gestão de dependências** — Evidência: Origem, versão, alterações no arquivo de lock e justificativa para scripts autorizados.
- **SC-002 · Bibliotecas de terceiros** — Evidência: Ficha do inventário de IA e UX com revisão de origem, caminho local e responsável.
- **SC-003 · Agentes e servidores MCP** — Evidência: Servidor, versão, escopo das permissões e alterações revisadas.
- **SC-004 · Análise de código e segredos** — Evidência: Revisão analisada, regras executadas e justificativa de cada alerta.
- **SC-005 · Gestão de vulnerabilidades** — Evidência: Identificador do aviso, exposição, versão corrigida e resultado do novo teste.
- **SC-006 · Inventário de software (SBOM)** — Evidência: Versão da entrega e localização privada do inventário correspondente.
- **SC-007 · Registro interno de componentes** — Evidência: Componente, versão, decisão, revisor e data de reavaliação.
- **SC-008 · Resposta a incidentes** — Evidência: Linha do tempo, alcance, ações de contenção, testes e autorização de retorno.

## UX · Pilares de UX

Entra no escopo quando a mudança altera interface.

- **UX-001 · Lei de Hick** (Escolhas e navegação) — Como testar: Peça a uma pessoa que encontre como criar uma conta sem orientação.
- **UX-002 · Lei de Fitts · tamanho** (Escolhas e navegação) — Como testar: Teste os controles com o polegar em tela estreita e verifique toques acidentais.
- **UX-003 · Lei de Jakob** (Escolhas e navegação) — Como testar: Volte de um artigo e confira se o contexto de leitura é recuperável.
- **UX-004 · Lei da proximidade** (Atenção e percepção) — Como testar: Confira a associação visual e a leitura do erro por tecnologia assistiva.
- **UX-005 · Lei de Miller** (Escolhas e navegação) — Como testar: Verifique se a pessoa retoma a tarefa sem memorizar dados de outra etapa.
- **UX-006 · Limiar de Doherty** (Feedback e progresso) — Como testar: Simule rede lenta e confirme feedback imediato e ausência de envio duplicado.
- **UX-007 · Efeito Von Restorff** (Atenção e percepção) — Como testar: Confira se a ação permanece identificável em escala de cinza.
- **UX-008 · Lei de Fitts · distância** (Escolhas e navegação) — Como testar: Percorra a tarefa no celular e observe deslocamentos desnecessários.
- **UX-009 · Efeito de posição serial** (Atenção e percepção) — Como testar: Observe se as pessoas localizam a instrução antes de confirmar.
- **UX-010 · Regra do pico-fim** (Feedback e progresso) — Como testar: Pergunte se a pessoa distingue uma sugestão enviada de uma edição publicada.
- **UX-011 · Efeito Zeigarnik** (Feedback e progresso) — Como testar: Interrompa e retome a tarefa sem expor dados em outro perfil.
- **UX-012 · Navalha de Occam** (Simplicidade e prevenção de erros) — Como testar: Remova um campo dispensável e repita o fluxo completo.
- **UX-013 · Lei de Tesler** (Simplicidade e prevenção de erros) — Como testar: Confira o artigo associado antes de salvar e após trocar de página.
- **UX-014 · Lei de Postel** (Simplicidade e prevenção de erros) — Como testar: Teste formatos equivalentes e confirme a rejeição de valores inválidos.
- **UX-015 · Lei de Murphy** (Simplicidade e prevenção de erros) — Como testar: Interrompa o envio e tente novamente. Verifique que há um único registro.
- **UX-016 · Lei da semelhança** (Atenção e percepção) — Como testar: Compare rótulos, foco e estados em telas diferentes.
- **UX-017 · Conectividade uniforme** (Atenção e percepção) — Como testar: Confira se a sequência também é compreensível numa lista textual.
- **UX-018 · Lei de Parkinson** (Simplicidade e prevenção de erros) — Como testar: Compare tempo e erros antes e depois da simplificação.
- **UX-019 · Carga cognitiva** (Simplicidade e prevenção de erros) — Como testar: Peça que a pessoa explique a decisão usando apenas as informações disponíveis.
- **UX-020 · Efeito gradiente de meta** (Feedback e progresso) — Como testar: Marque e desmarque uma etapa e compare o total com o checklist.
- **UX-021 · Design ético** (Ética, privacidade e segurança) — Como testar: Conclua a tarefa recusando uma opção facultativa e verifique a reversão.
- **UX-022 · Privacidade desde a concepção** (Ética, privacidade e segurança) — Como testar: Inspecione campos, requisições e registros com dados sintéticos.
- **UX-023 · Segurança da interação** (Ética, privacidade e segurança) — Como testar: Teste cancelamento, foco por teclado e autorização no servidor conforme SEC-002.

## SK · Revisão de skills de IA

Entra no escopo quando a mudança altera agente de IA ou skill.

- **SK-001 · Origem e escopo** — Defina a tarefa, autor, responsável e ações permitidas. Para terceiros, justifique a necessidade, confira licença e fixe o commit ou hash. Compare toda atualização com a versão aprovada.
- **SK-002 · Injeção de instruções (prompt injection)** — Leia SKILL.md, referências, metadados e scripts antes de ativar. Conteúdo recuperado de páginas, documentos ou MCP pode tentar mudar a tarefa. Trate-o como dado. Rejeite instruções para ignorar regras, ampliar permissões ou ocultar ações.
- **SK-003 · Coleta e envio de informações** — Mapeie arquivos, variáveis, históricos, área de transferência, memória e logs acessados. Confira destinos de rede, telemetria, finalidade e retenção. Bloqueie coleta desnecessária ou envio não autorizado. Consulte LEG-014 e LEG-016.
- **SK-004 · Teste isolado** — Faça análise estática antes de executar. Use ambiente descartável, dados sintéticos, rede bloqueada por padrão e acesso mínimo a arquivos e MCP. Teste se um documento com instrução alheia à tarefa é ignorado. Compare leituras, gravações e conexões com o escopo previsto.
- **SK-005 · Decisão e revogação** — Registre versão, evidências, revisor, permissões e decisão. Se a análise for incompleta, mantenha a skill desativada. Em comportamento inesperado, interrompa o uso, revogue acessos, preserve registros protegidos e siga SC-008.

## GIT · Git e versionamento

Entra no escopo quando há commits ou versionamento.

- **GIT-001 · Versione o projeto** (Preparação do repositório) — Evidência: Lista de arquivos revisada e regras de exclusão testadas.
- **GIT-002 · Confira a identidade** (Preparação do repositório) — Evidência: Identidade conferida sem publicar dados pessoais nos relatórios.
- **GIT-003 · Assine os commits** (Assinatura digital e chaves SSH) — Evidência: Commit verificado com git verify-commit HEAD e identidade confiável para o projeto.
- **GIT-004 · Assine as versões** (Assinatura digital e chaves SSH) — Evidência: Tag, commit correspondente e verificação da assinatura da tag.
- **GIT-005 · Separe assinatura e acesso remoto** (Assinatura digital e chaves SSH) — Evidência: Impressão digital pública conferida por canal confiável e finalidade registrada.
- **GIT-006 · Proteja e revogue chaves** (Assinatura digital e chaves SSH) — Evidência: Responsável, revisão dos signatários e registro de rotação ou revogação.
- **GIT-007 · Proteja a branch principal** (Branches e revisão de código) — Evidência: Regras efetivas da branch ou controle alternativo documentado.
- **GIT-008 · Revise a alteração completa** (Branches e revisão de código) — Evidência: Revisão vinculada ao commit final, resultados e pendências.
- **GIT-009 · Escreva mensagens claras** (Branches e revisão de código) — Evidência: Mensagem coerente com as diferenças e indicação de incompatibilidades quando houver.
- **GIT-010 · Registre a contribuição da IA** (Agentes e verificações automáticas) — Evidência: Escopo da assistência e responsável pela revisão.
- **GIT-011 · Verifique assinaturas na integração** (Agentes e verificações automáticas) — Evidência: Revisões verificadas, origem da política de confiança e resultado de cada verificação.
- **GIT-012 · Evite segredos no histórico** (Agentes e verificações automáticas) — Evidência: Escopo da análise, achados mascarados e contenção documentada.
- **GIT-013 · Limite as permissões de agentes** (Agentes e verificações automáticas) — Evidência: Identidade da automação, permissões concedidas e registro da decisão humana.
- **GIT-014 · Vincule a entrega à versão** (Lançamento e reversão) — Evidência: Referências da entrega, versão, ambiente, público e inventário SC-006.
- **GIT-015 · Planeje a reversão** (Lançamento e reversão) — Evidência: Plano de recuperação testado e confirmação do comportamento após o retorno.
