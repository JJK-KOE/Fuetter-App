import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import './styles.css';
import { App } from './App';
import type { Backend } from './types';

const demo = import.meta.env.MODE === 'demo';
const backend: Backend = demo ? (await import('./demo')).demoBackend() : (await import('./firebase')).firebaseBackend();
createRoot(document.getElementById('root')!).render(<App backend={backend} demo={demo} />);
