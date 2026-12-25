# Segurança da cadeia de suprimentos

Antes de incorporar um pacote, componente ou servidor MCP, descubra de onde ele vem, o que poderá acessar e como voltar à versão anterior.

## SC-001 · Gestão de dependências
- **Controle:** Confira o nome e o mantenedor na origem oficial. Compare a versão proposta com a atual, inclusive dependências indiretas e scripts de instalação. Use um ambiente descartável, sem credenciais de produção. Para npm, revise o package-lock.json e comece com npm ci --ignore-scripts.
- **Evidência:** Origem, versão, alterações no arquivo de lock e justificativa para scripts autorizados.

## SC-002 · Bibliotecas de terceiros
- **Controle:** Prefira componentes já revisados no projeto. Para código copiado, aplique UI-SEC-001 a UI-SEC-010, confira licença e chamadas de rede e acompanhe correções na origem. O arquivo de lock não identifica trechos copiados.
- **Evidência:** Ficha do inventário de IA e UX com revisão de origem, caminho local e responsável.

## SC-003 · Agentes e servidores MCP
- **Controle:** Trate instruções vindas de pacotes e catálogos como dados externos. Use leitura para consultas. Restrinja gravações ao projeto e à tarefa autorizada. Separe contas de teste, memória e publicação. Não compartilhe credenciais com agentes ou relatórios.
- **Evidência:** Servidor, versão, escopo das permissões e alterações revisadas.

## SC-004 · Análise de código e segredos
- **Controle:** Revise o código alterado e execute a esteira antes de integrar. O Semgrep aplica regras locais de JavaScript e TypeScript sobre código dinâmico, TLS e HTML. O Gitleaks examina os arquivos atuais com resultados mascarados. O histórico Git precisa de análise separada.
- **Evidência:** Revisão analisada, regras executadas e justificativa de cada alerta.

## SC-005 · Gestão de vulnerabilidades
- **Controle:** Consulte OSV-Scanner e Trivy para o arquivo de lock. A esteira retorna erro para achados do OSV, do Semgrep e do Gitleaks, falhas de execução ou vulnerabilidades altas e críticas do Trivy. Corrija ou substitua a dependência e repita a análise. Se a consulta falhar, mantenha a revisão pendente.
- **Evidência:** Identificador do aviso, exposição, versão corrigida e resultado do novo teste.

## SC-006 · Inventário de software (SBOM)
- **Controle:** O Trivy gera .local/security/sbom.cdx.json em formato CycloneDX com dependências de produção e desenvolvimento do lock npm. Guarde uma cópia privada por versão publicada e compare inclusões e remoções. Registre à parte código copiado e ferramentas externas.
- **Evidência:** Versão da entrega e localização privada do inventário correspondente.

## SC-007 · Registro interno de componentes
- **Controle:** Enquanto não houver registro privado, mantenha no projeto uma lista de versões revisadas com origem, hash, licença e responsável. Ao implantar o Verdaccio, restrinja a publicação, reserve os nomes internos e controle as origens externas. Revise cada nova versão.
- **Evidência:** Componente, versão, decisão, revisor e data de reavaliação.

## SC-008 · Resposta a incidentes
- **Controle:** Se houver suspeita de comprometimento, interrompa a distribuição e isole os ambientes afetados. Preserve registros e identifique entregas expostas pelo inventário. Revogue credenciais expostas, comunique os responsáveis e reconstrua em ambiente limpo com uma versão confiável. Valide antes de retomar.
- **Evidência:** Linha do tempo, alcance, ações de contenção, testes e autorização de retorno.
