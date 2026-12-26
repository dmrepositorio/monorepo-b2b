# Governança e conformidade

Ao planejar uma mudança, identifique os dados envolvidos, quem decide sobre seu uso e quais direitos precisam ser protegidos. Antes do lançamento, registre as decisões e as pendências.

## LEG-001 · Aviso de privacidade
- **Grupo:** Privacidade e documentos
- **O que fazer:** Ao coletar dados pessoais, informe em linguagem clara finalidades, responsáveis, compartilhamentos, retenção e direitos.
- **Exemplo:** No cadastro, explique o uso do e-mail antes do envio.
- **Como verificar:** Versão do aviso, data e pontos onde foi exibido.

## LEG-002 · Termos de uso
- **Grupo:** Privacidade e documentos
- **O que fazer:** Quando houver regras de acesso e contribuição, descreva responsabilidades e condições de uso.
- **Exemplo:** Explique quem pode sugerir uma edição e como ela é revisada.
- **Como verificar:** Texto revisado, versão e responsável.

## LEG-003 · Evidência de aceite
- **Grupo:** Privacidade e documentos
- **O que fazer:** Quando precisar comprovar uma manifestação, diferencie aceite contratual de consentimento específico.
- **Exemplo:** Separe uma escolha opcional do aceite dos termos. Permita revogar o consentimento.
- **Como verificar:** Versão, finalidade, momento e referência mínima da manifestação em registro protegido.

## LEG-004 · Matriz de bases legais
- **Grupo:** Privacidade e documentos
- **O que fazer:** Antes de tratar dados pessoais, avalie a hipótese legal por finalidade e categoria de dado. Considere os arts. 7º e 11 da LGPD.
- **Exemplo:** Avalie separadamente autenticação e envio de comunicações.
- **Como verificar:** Finalidade, dados necessários, hipótese, justificativa e revisor.

## LEG-005 · Registro das operações de tratamento
- **Grupo:** Privacidade e documentos
- **O que fazer:** Mapeie coleta, uso, acesso, armazenamento, compartilhamento e eliminação conforme o art. 37 da LGPD.
- **Exemplo:** Siga o caminho de uma sugestão do formulário até o PostgreSQL.
- **Como verificar:** Inventário com responsáveis, sistemas, destinatários, prazos e medidas de segurança.

## LEG-006 · Relatório de impacto (RIPD)
- **Grupo:** Privacidade e documentos
- **O que fazer:** Avalie o risco antes da implantação. Considere elaborar o relatório para alto risco e observe determinações da ANPD.
- **Exemplo:** Analise consequências de usar IA para classificar pessoas a partir de dados pessoais.
- **Como verificar:** Triagem justificada, medidas de mitigação e relatório quando aplicável.

## LEG-007 · Acordos com fornecedores
- **Grupo:** Fornecedores, IA e licenças
- **O que fazer:** Antes de compartilhar dados, defina papéis, instruções, subcontratação, segurança, incidentes e descarte.
- **Exemplo:** Verifique o destino das informações ao conectar um modelo externo via MCP.
- **Como verificar:** Contrato ou instrumento aplicável, escopo e revisão do fornecedor.

## LEG-008 · Resposta a incidentes
- **Grupo:** Retenção, acesso e incidentes
- **O que fazer:** Ao suspeitar de exposição, aplique SC-008 e avalie risco ou dano relevante. Quando exigido, o controlador comunica a ANPD e os titulares, em regra em três dias úteis a partir da ciência de que o incidente afetou dados pessoais. Confira prazos específicos.
- **Exemplo:** Diante de uma sugestão exposta, contenha o acesso e avalie alcance e consequências.
- **Como verificar:** Cronologia, decisão fundamentada de comunicar ou não e protocolos aplicáveis.

## LEG-009 · Canal de privacidade
- **Grupo:** Direitos dos titulares
- **O que fazer:** Disponibilize um contato acessível para questões de privacidade e indique quem acompanha os pedidos.
- **Exemplo:** Teste o acesso ao canal mesmo quando a pessoa perdeu a senha.
- **Como verificar:** Canal verificado, responsável e rotina de acompanhamento.

## LEG-010 · Pedidos dos titulares
- **Grupo:** Direitos dos titulares
- **O que fazer:** Ao receber um pedido, valide a identidade proporcionalmente e acompanhe o prazo aplicável. Avalie acesso, correção, eliminação e demais direitos do art. 18.
- **Exemplo:** Antes de excluir uma conta, avalie o que precisa ser conservado e justifique a resposta.
- **Como verificar:** Protocolo restrito, decisão, prazo e prova de resposta.

## LEG-011 · Retenção e descarte
- **Grupo:** Retenção, acesso e incidentes
- **O que fazer:** Defina prazos e critérios por finalidade, incluindo cópias de segurança e exceções de conservação.
- **Exemplo:** Diferencie expiração de sessão, remoção de registros e descarte de sugestões.
- **Como verificar:** Tabela de retenção, rotina de descarte e teste de execução.

## LEG-012 · Crianças e adolescentes
- **Grupo:** Direitos dos titulares
- **O que fazer:** Se o público incluir menores, priorize o melhor interesse. Avalie a base legal, proteções específicas e autorização parental quando cabível.
- **Exemplo:** Adapte explicações à idade e evite coletar documentos além do necessário.
- **Como verificar:** Avaliação do público, salvaguardas e comprovação cabível.

## LEG-013 · Cookies e identificadores
- **Grupo:** Privacidade e documentos
- **O que fazer:** Quando usar cookies, documente finalidade, duração, base legal e terceiros. Ofereça controles adequados às escolhas aplicáveis.
- **Exemplo:** Diferencie a sessão de login de ferramentas opcionais de análise.
- **Como verificar:** Inventário e teste das preferências no navegador.

## LEG-014 · Uso de IA e memória MCP
- **Grupo:** Fornecedores, IA e licenças
- **O que fazer:** Antes de enviar contexto ao modelo ou persistir memória, verifique finalidade, permissões, retenção e uso pelo fornecedor.
- **Exemplo:** Grave a decisão técnica com dados fictícios. Exclua credenciais e conteúdo pessoal das notas.
- **Como verificar:** Modelo, destino, escopo autorizado e teste de leitura e gravação sem dados reais.

## LEG-015 · Licenças e propriedade intelectual
- **Grupo:** Fornecedores, IA e licenças
- **O que fazer:** Ao incorporar código, imagens, fontes ou conteúdo gerado, verifique origem e condições de uso e distribuição.
- **Exemplo:** Aplique UI-SEC-006 a um bloco copiado de uma biblioteca comercial.
- **Como verificar:** Licença da versão, atribuições e permissões registradas no inventário.

## LEG-016 · Transferência internacional
- **Grupo:** Fornecedores, IA e licenças
- **O que fazer:** Quando houver tratamento com possível transferência internacional, verifique os fluxos e o mecanismo aplicável conforme a LGPD e a regulamentação da ANPD.
- **Exemplo:** Confira se um provedor estrangeiro acessa dados enviados pela VPS.
- **Como verificar:** Mapa de países, destinatários, justificativa e instrumento aplicável.

## LEG-017 · Controle de acesso
- **Grupo:** Retenção, acesso e incidentes
- **O que fazer:** Ao conceder ou alterar permissões, limite o acesso à tarefa e revise contas humanas e de serviço.
- **Exemplo:** Confira se apenas revisores autorizados visualizam sugestões restritas.
- **Como verificar:** Matriz de acesso e testes de autorização conforme SEC-002.

## LEG-018 · Backup e recuperação
- **Grupo:** Retenção, acesso e incidentes
- **O que fazer:** Para dados persistidos, estabeleça cópias protegidas, retenção e testes de restauração.
- **Exemplo:** Restaure uma cópia do PostgreSQL em ambiente isolado e confira as permissões.
- **Como verificar:** Data do teste, integridade, tempo de recuperação e pendências.

## LEG-019 · Anonimização e minimização
- **Grupo:** Retenção, acesso e incidentes
- **O que fazer:** Ao reutilizar dados, prefira dados sintéticos e avalie a possibilidade de reidentificação. Pseudônimos ainda podem permitir identificação.
- **Exemplo:** Substituir apenas o nome pode deixar uma pessoa reconhecível pelo texto da sugestão.
- **Como verificar:** Análise de risco residual e campos removidos.

## LEG-020 · Decisões automatizadas
- **Grupo:** Fornecedores, IA e licenças
- **O que fazer:** Quando decisões exclusivamente automatizadas com dados pessoais afetarem interesses, avalie o art. 20 da LGPD e ofereça meios de pedir revisão.
- **Exemplo:** Em uma decisão de acesso, explique os critérios aplicáveis e o caminho para contestação.
- **Como verificar:** Versão do sistema, critérios, canal de revisão e resultado protegido.
