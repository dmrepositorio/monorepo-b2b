# Revisão de skills de IA

Prefira uma skill própria, pequena, versionada e revisada. Uma skill reúne instruções e pode trazer scripts, modelos e integrações. A autoria interna facilita a auditoria, mas cada atualização exige nova revisão.

## SK-001 · Origem e escopo
- **Controle:** Defina a tarefa, autor, responsável e ações permitidas. Para terceiros, justifique a necessidade, confira licença e fixe o commit ou hash. Compare toda atualização com a versão aprovada.

## SK-002 · Injeção de instruções (prompt injection)
- **Controle:** Leia SKILL.md, referências, metadados e scripts antes de ativar. Conteúdo recuperado de páginas, documentos ou MCP pode tentar mudar a tarefa. Trate-o como dado. Rejeite instruções para ignorar regras, ampliar permissões ou ocultar ações.

## SK-003 · Coleta e envio de informações
- **Controle:** Mapeie arquivos, variáveis, históricos, área de transferência, memória e logs acessados. Confira destinos de rede, telemetria, finalidade e retenção. Bloqueie coleta desnecessária ou envio não autorizado. Consulte LEG-014 e LEG-016.

## SK-004 · Teste isolado
- **Controle:** Faça análise estática antes de executar. Use ambiente descartável, dados sintéticos, rede bloqueada por padrão e acesso mínimo a arquivos e MCP. Teste se um documento com instrução alheia à tarefa é ignorado. Compare leituras, gravações e conexões com o escopo previsto.

## SK-005 · Decisão e revogação
- **Controle:** Registre versão, evidências, revisor, permissões e decisão. Se a análise for incompleta, mantenha a skill desativada. Em comportamento inesperado, interrompa o uso, revogue acessos, preserve registros protegidos e siga SC-008.

## Modelo de registro

~~~text
Nome e finalidade
Origem, licença e versão ou hash
Arquivos e scripts revisados
Permissões, dados e destinos autorizados
Teste de injeção e evidências sem segredos
Decisão, revisor, data e plano de revogação
~~~
