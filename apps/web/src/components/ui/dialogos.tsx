import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useDialogos, type Resposta } from '@/lib/dialogos';

/** Desenha as janelas pedidas por `confirmar` e `perguntar`. Uma só, no App. */
export function Dialogos() {
  const atual = useDialogos((s) => s.atual);
  const [aberto, setAberto] = useState(false);
  const resposta = useRef<{ id: number; valor: Resposta } | null>(null);

  useEffect(() => setAberto(atual !== null), [atual]);

  if (!atual) return null;
  const { id, titulo, descricao, acao, perigo, campos, responder } = atual;

  function fechar(valor: Resposta) {
    // Clique duplo durante a animação de saída não troca a resposta.
    if (resposta.current?.id === id) return;
    resposta.current = { id, valor };
    setAberto(false);
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    fechar(Object.fromEntries((campos ?? []).map((c) => [c.nome, String(dados.get(c.nome) ?? '').trim()])));
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => (!v ? fechar(null) : undefined)}>
      <DialogContent
        key={id}
        role={campos ? 'dialog' : 'alertdialog'}
        {...(descricao ? {} : { 'aria-describedby': undefined })}
        onCloseAutoFocus={() => {
          const r = resposta.current;
          if (r?.id !== id) return;
          // Responde só depois de o foco voltar a quem abriu: o editor de
          // páginas, por exemplo, retoma o foco para aplicar o link.
          queueMicrotask(() => {
            if (useDialogos.getState().atual?.id === id) useDialogos.setState({ atual: null });
            responder(r.valor);
          });
        }}
      >
        <form onSubmit={enviar} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            {descricao ? <DialogDescription>{descricao}</DialogDescription> : null}
          </DialogHeader>
          {campos?.map((c) => (
            <label key={c.nome} className="grid gap-1.5 text-sm">
              {c.rotulo}
              <Input
                name={c.nome}
                defaultValue={c.inicial}
                autoComplete="off"
                aria-describedby={c.ajuda ? `dialogo-${c.nome}-ajuda` : undefined}
              />
              {c.ajuda ? (
                <span id={`dialogo-${c.nome}-ajuda`} className="text-muted-foreground">
                  {c.ajuda}
                </span>
              ) : null}
            </label>
          ))}
          <DialogFooter className="gap-2 sm:space-x-0">
            <button type="button" className="btn" onClick={() => fechar(null)}>
              Cancelar
            </button>
            <button type="submit" className={`btn ${perigo ? 'btn-danger !mr-0' : 'btn-primary'}`}>
              {acao}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
