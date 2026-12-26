# Bibliotecas de UI e segurança

Escolha pelo problema da tela. Primeiro procure um componente no projeto. Se faltar algum comportamento, compare as opções abaixo e justifique o custo de manutenção. A categoria indica preferência de uso, sem garantir a segurança de uma versão.

## Adotadas no portal
- **Situação:** adotada
- **Ferramentas:** Astryx (Meta), HTML nativo, Tailwind CSS, Lucide, Storybook, axe-core, Playwright, Vite
- **Uso:** Comece pelo Astryx, o design system da Meta, com o tema guia-seguro. Use HTML nativo quando ele resolver, Tailwind CSS para ajustes e Lucide para ícones. Revise os estados no Storybook e teste com axe-core e Playwright. Em outros projetos React compatíveis, prefira a mesma base. O Vite só monta as páginas deste portal: em outros projetos, mantenha a ferramenta que já existe. As provas estão nos circuitos FER-ASTRYX, FER-DIALOGO, FER-TAILWIND, FER-LUCIDE, FER-STORYBOOK, FER-AXE e FER-VITE.

## Adoção pontual: microinterações
- **Situação:** adotada
- **Ferramentas:** Animate UI
- **Uso:** Use só em microinterações. No portal, a abertura do detalhe da diretriz usa o item radix-dialog adaptado para @keyframes CSS, sem motion/react: 420 ms na abertura, 180 ms no fechamento e nenhuma animação com prefers-reduced-motion, por +0,3 KB de JS e 704 bytes de CSS. A licença é MIT com Commons Clause: copie o item necessário, não revenda o código e registre a ficha em security/components.json.

## Apoio ao agente, fora do build
- **Situação:** laboratorio
- **Ferramentas:** Playwright MCP
- **Uso:** Para o agente explorar a interface, use o laboratório labs/playwright-mcp: origem local permitida, sessão isolada, service workers bloqueados e só as ferramentas de navegar, ler o snapshot e fechar. Converta os cenários recorrentes em testes com Playwright. Não entra no build nem no servidor.

## Avaliadas em laboratório e não adotadas
- **Situação:** nao-adotada
- **Ferramentas:** HeroUI, Mantine, Base UI, Ark UI, Magic UI, Aceternity UI
- **Uso:** O mesmo diálogo SEC-003 e o mesmo hero foram reconstruídos fora do portal e medidos com as provas do portal. HeroUI e Mantine quebram a CSP sem unsafe-inline. Base UI e Ark UI passam nas provas, mas o ganho de 3 a 9 KB não paga reescrever os 22 componentes. Magic UI ignora o movimento reduzido e soma 43,6 KB, e Aceternity UI não declara licença por item. Veja a comparação com números nesta página.

## Pendentes
- **Situação:** pendente
- **Ferramentas:** Penpot, Penpot MCP
- **Uso:** Aguardam uma instância Penpot hospedada pela empresa. Os circuitos FER-PENPOT e FER-PENPOT-MCP já descrevem os passos e o critério de aprovação, mas não têm prova executável até lá.
