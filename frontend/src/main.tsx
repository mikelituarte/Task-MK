import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { sharedTexts } from '@/shared/ui/texts';

import './index.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('No existe el elemento #root');
}

// El armazón de la aplicación (providers, router, layouts) llega en F3.
createRoot(root).render(
  <StrictMode>
    <main className="p-4 font-sans">{sharedTexts.appName}</main>
  </StrictMode>,
);
