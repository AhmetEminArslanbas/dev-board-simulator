import './i18n-init';
import { createRoot } from 'react-dom/client';
import './editor/monaco-setup';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
