import { StrictMode } from 'react';
import * as ReactDOM from 'react-dom/client';
import './styles.css';
import { App } from './app/app';
import { temaAtual } from './lib/tema';
import { Toaster } from './components/ui/sonner';

// Antes do primeiro desenho, para a tela não piscar no tema errado.
document.documentElement.dataset.theme = temaAtual();

// Aba aberta desde antes de uma publicação pede um arquivo de tela que já não
// existe. Recarrega para pegar a versão nova; no máximo uma vez por minuto,
// para não ficar em laço se o servidor estiver fora.
window.addEventListener('vite:preloadError', (e) => {
  const chave = 'b2b-admin-recarregou';
  try {
    if (Date.now() - Number(sessionStorage.getItem(chave) ?? 0) < 60_000) return;
    sessionStorage.setItem(chave, String(Date.now()));
  } catch {
    return;
  }
  e.preventDefault();
  window.location.reload();
});

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

root.render(
  <StrictMode>
    <App />
    <Toaster />
  </StrictMode>,
);
