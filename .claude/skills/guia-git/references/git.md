# Git e versionamento

Acompanhe uma mudança desde a primeira revisão até a versão publicada. Use o mesmo roteiro com qualquer agente de IA, provedor Git ou servidor próprio.

## GIT-001 · Versione o projeto
- **Grupo:** Preparação do repositório
- **O que fazer:** Mantenha código, documentação, testes e arquivos de lock no repositório. Antes da primeira inclusão, confira os arquivos ignorados.
- **Exemplo:** Deixe fora credenciais, bancos locais, rascunhos privados e dependências instaladas.
- **Como verificar:** Lista de arquivos revisada e regras de exclusão testadas.

## GIT-002 · Confira a identidade
- **Grupo:** Preparação do repositório
- **O que fazer:** Use o nome e o endereço definidos para o projeto. Verifique a identidade do autor e de quem efetiva o commit.
- **Exemplo:** Confira git config --get user.email no diretório do projeto. Se a plataforma exigir verificação de e-mail, conclua-a antes da entrega.
- **Como verificar:** Identidade conferida sem publicar dados pessoais nos relatórios.

## GIT-003 · Assine os commits
- **Grupo:** Assinatura digital e chaves SSH
- **O que fazer:** Prefira SSH com uma chave Ed25519 dedicada e protegida por senha. GPG também é válido quando já adotado. Configure a assinatura no repositório para preservar outros projetos.
- **Exemplo:** Revise o conteúdo preparado com git diff --cached. A assinatura identifica a chave usada. Ela não comprova revisão humana nem ausência de falhas.
- **Como verificar:** Commit verificado com git verify-commit HEAD e identidade confiável para o projeto.

## GIT-004 · Assine as versões
- **Grupo:** Assinatura digital e chaves SSH
- **O que fazer:** Use uma tag anotada e assinada para identificar a revisão liberada. Diferencie o nome da versão do identificador imutável do commit.
- **Exemplo:** Exemplo de verificação local para uma versão já criada — git verify-tag v1.2.0. Não recicle uma tag publicada para apontar para outra revisão.
- **Como verificar:** Tag, commit correspondente e verificação da assinatura da tag.

## GIT-005 · Separe assinatura e acesso remoto
- **Grupo:** Assinatura digital e chaves SSH
- **O que fazer:** Use chaves distintas para assinar e para autenticar conexões. Cadastre somente a parte pública no serviço de hospedagem, com a finalidade correta.
- **Exemplo:** No Windows, confirme que Git e agente SSH utilizam implementações compatíveis. No Linux e macOS, confira se a sessão autorizada vê o agente correto.
- **Como verificar:** Impressão digital pública conferida por canal confiável e finalidade registrada.

## GIT-006 · Proteja e revogue chaves
- **Grupo:** Assinatura digital e chaves SSH
- **O que fazer:** Defina quem pode assinar, como substituir uma chave e a quem avisar em caso de perda. Restrinja o tempo de disponibilidade da chave no agente SSH.
- **Exemplo:** Em caso de suspeita, suspenda o uso, revogue a chave nos serviços e atualize a política local de confiança. Revise as entregas afetadas conforme SC-008.
- **Como verificar:** Responsável, revisão dos signatários e registro de rotação ou revogação.

## GIT-007 · Proteja a branch principal
- **Grupo:** Branches e revisão de código
- **O que fazer:** Prefira branches de curta duração. Exija revisões e verificações antes da integração e limite alterações diretas na branch principal.
- **Exemplo:** Exemplo — feat/historico-sugestoes. Se houver uma pessoa só, documente a autorrevisão e a falta de segunda revisão.
- **Como verificar:** Regras efetivas da branch ou controle alternativo documentado.

## GIT-008 · Revise a alteração completa
- **Grupo:** Branches e revisão de código
- **O que fazer:** Compare a proposta com o pedido original. Revise arquivos gerados, scripts, dependências e migrações. Valide os critérios de aceite conforme SEC-008.
- **Exemplo:** No portal, confira a geração das exportações, os testes e o resultado de npm run security antes de integrar.
- **Como verificar:** Revisão vinculada ao commit final, resultados e pendências.

## GIT-009 · Escreva mensagens claras
- **Grupo:** Branches e revisão de código
- **O que fazer:** Use Conventional Commits com tipo, escopo opcional e resumo da intenção. Mantenha cada commit focado em uma mudança reversível.
- **Exemplo:** feat(conta): exibir sugestões recentes · fix(busca): preservar o foco no resultado · docs(fluxo): explicar o piloto. O tipo security é uma extensão opcional da equipe.
- **Como verificar:** Mensagem coerente com as diferenças e indicação de incompatibilidades quando houver.

## GIT-010 · Registre a contribuição da IA
- **Grupo:** Agentes e verificações automáticas
- **O que fazer:** Declare o que o agente produziu, quem revisou e quais verificações foram executadas. A atribuição de colaboração é independente da assinatura.
- **Exemplo:** Exemplo de nota de revisão — IA sugeriu os testes. A equipe conferiu o isolamento entre contas. Não copie prompts privados.
- **Como verificar:** Escopo da assistência e responsável pela revisão.

## GIT-011 · Verifique assinaturas na integração
- **Grupo:** Agentes e verificações automáticas
- **O que fazer:** Valide cada commit exigido pela política e a tag de lançamento. Para SSH, mantenha a lista de signatários confiáveis fora do controle da alteração avaliada.
- **Exemplo:** Verificar apenas HEAD não cobre os demais commits. Se a assinatura faltar, a chave for desconhecida ou o verificador falhar, interrompa a aprovação automática.
- **Como verificar:** Revisões verificadas, origem da política de confiança e resultado de cada verificação.

## GIT-012 · Evite segredos no histórico
- **Grupo:** Agentes e verificações automáticas
- **O que fazer:** Revise o conteúdo preparado e use detecção de segredos antes de publicar. A verificação da pasta atual não cobre todo o histórico.
- **Exemplo:** Se um segredo for incluído, revogue ou rotacione primeiro. Avalie o alcance e coordene a correção conforme SC-008. Não reproduza o valor no relatório.
- **Como verificar:** Escopo da análise, achados mascarados e contenção documentada.

## GIT-013 · Limite as permissões de agentes
- **Grupo:** Agentes e verificações automáticas
- **O que fazer:** Permita que a IA prepare a proposta e execute testes autorizados. Reserve a assinatura pessoal ao titular. Isole o agente de IA das chaves e do canal do agente SSH pessoal.
- **Exemplo:** Em automações autorizadas, use identidade própria com permissões restritas. Se faltar acesso, interrompa o processo e registre a pendência.
- **Como verificar:** Identidade da automação, permissões concedidas e registro da decisão humana.

## GIT-014 · Vincule a entrega à versão
- **Grupo:** Lançamento e reversão
- **O que fazer:** Relacione objetivo, Feature, Atividade, alteração revisada, testes, commit integrado e versão implantada. Não dependa de um sistema de cartões.
- **Exemplo:** Exemplo — histórico de sugestões → consulta por conta → teste de isolamento → revisão → versão em piloto. Diferencie implantação e disponibilidade.
- **Como verificar:** Referências da entrega, versão, ambiente, público e inventário SC-006.

## GIT-015 · Planeje a reversão
- **Grupo:** Lançamento e reversão
- **O que fazer:** Antes da liberação, registre a última versão confiável, os limites de interrupção e o responsável por reverter.
- **Exemplo:** Em branch compartilhada, prefira uma alteração de reversão revisada. Desativar uma flag não desfaz alterações de dados. Teste a compatibilidade das migrações.
- **Como verificar:** Plano de recuperação testado e confirmação do comportamento após o retorno.
