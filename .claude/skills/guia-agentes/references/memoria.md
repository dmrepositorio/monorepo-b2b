# Memória dos agentes

Leitura e gravação via MCP permitem que um agente retome o trabalho de outro. No início da tarefa, o agente lê as decisões relevantes. Ao terminar, salva as novas decisões e confere se a nota pode ser recuperada.

A memória é local e compartilhada entre os clientes autorizados. Cada aplicativo pode pedir aprovação inicial. O MCP disponibiliza ferramentas ao agente. O registro depende de ele seguir as instruções do projeto e não inclui a captura integral de conversas.

## Modelo de nota

~~~markdown
# [Assunto]

Contexto — [problema]
Decisão — [escolha e motivo]
Evidência — [arquivo ou teste verificável]
Pendências — [o que falta confirmar]
Próxima ação — [como continuar]
~~~
