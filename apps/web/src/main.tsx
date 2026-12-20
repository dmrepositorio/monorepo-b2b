import { StrictMode } from 'react';
import * as ReactDOM from 'react-dom/client';
import './styles.css';
import { App } from './app/app';
import { temaAtual } from './lib/tema';
import { Toaster } from './components/ui/sonner';

// Antes do primeiro desenho, para a tela não piscar no tema errado.
document.documentElement.dataset.theme = temaAtual();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

root.render(
  <StrictMode>
    <App />
    <Toaster />
  </StrictMode>,
);
