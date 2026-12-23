import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Janela só de leitura, para o texto que a tabela mostra cortado. */
export function TextoModal({
  titulo,
  texto,
  aoFechar,
}: {
  titulo: string;
  texto: string;
  aoFechar: () => void;
}) {
  return (
    <Dialog open onOpenChange={(aberto) => (!aberto ? aoFechar() : undefined)}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
        </DialogHeader>
        <p className="modal-texto">{texto}</p>
        <DialogFooter>
          <button type="button" className="btn" onClick={aoFechar}>
            Fechar
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
