import { Toaster as Sonner } from 'sonner';

/** Avisos (toast) do painel; o tema acompanha o data-theme do <html>. */
export function Toaster(props: React.ComponentProps<typeof Sonner>) {
  const escuro = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  return (
    <Sonner
      theme={escuro ? 'dark' : 'light'}
      richColors
      closeButton
      position="top-right"
      toastOptions={{ classNames: { toast: 'group border-border shadow-lg' } }}
      {...props}
    />
  );
}

export { toast } from 'sonner';
