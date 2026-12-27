import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Fase 3: interfaccia completa (lavoratrici, contratti, cedolino mensile,
// firma su canvas, PDF, storico e saldi) portata dall'app HTML originale.
function App() {
  return <main><h1>Cedolini colf</h1><p>Interfaccia in costruzione.</p></main>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
);
