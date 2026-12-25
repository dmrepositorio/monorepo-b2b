# Verificações UI-SEC

Escolha pelo problema da tela. Primeiro procure um componente no projeto. Se faltar algum comportamento, compare as opções abaixo e justifique o custo de manutenção. A categoria indica preferência de uso, sem garantir a segurança de uma versão.

## UI-SEC-001
- **Verificação:** Confirme o repositório, o autor e o registro oficial do componente.
- **Evidência:** URL de origem e nome exato do pacote ou componente.

## UI-SEC-002
- **Verificação:** Fixe a versão da ferramenta de instalação e das dependências. Para código copiado, registre a revisão de origem.
- **Evidência:** Versão, commit ou hash e arquivo de lock quando aplicável.

## UI-SEC-003
- **Verificação:** Verifique avisos de segurança e analise a árvore de dependências. Revise o código copiado separadamente.
- **Evidência:** Data, resultado da análise e tratamento dos achados.

## UI-SEC-004
- **Verificação:** Revise as alterações propostas pelo agente, incluindo scripts, arquivos substituídos e mudanças de configuração.
- **Evidência:** Diferenças revisadas e responsável pela revisão.

## UI-SEC-005
- **Verificação:** Identifique scripts remotos, telemetria e chamadas de rede. Remova o que a tarefa não exige.
- **Evidência:** Destinos necessários, dados transmitidos e finalidade.

## UI-SEC-006
- **Verificação:** Confira as licenças do item, dos recursos visuais e das dependências transitivas. Diferencie a edição gratuita da comercial.
- **Evidência:** Termos da versão utilizada e condições de redistribuição.

## UI-SEC-007
- **Verificação:** Limite o acesso MCP aos arquivos e às ações necessárias. Prefira leitura para consultas de catálogo.
- **Evidência:** Ferramentas e permissões efetivamente utilizadas.

## UI-SEC-008
- **Verificação:** Teste foco, teclado, contraste, redução de movimento e uso no celular. Compare o peso e a resposta da tela antes e depois.
- **Evidência:** Cenários testados, medições e limitações.

## UI-SEC-009
- **Verificação:** Registre no inventário cada componente copiado e defina quem acompanhará correções na origem.
- **Evidência:** Ficha com caminho local, origem e responsável.

## UI-SEC-010
- **Verificação:** Antes de publicar, confira as evidências aplicáveis e a autorização para a entrega. Informe pendências sem presumir aprovação.
- **Evidência:** Resultado da revisão, riscos pendentes e decisão de entrega.

## Inventário de código copiado

- Componente e finalidade
- Projeto e caminho local
- URL oficial e registro
- Versão, commit ou hash de origem
- Data de inclusão
- Licença e atribuições
- Dependências e chamadas externas
- Alterações locais
- Evidências UI-SEC e pendências
- Responsável e próxima revisão
