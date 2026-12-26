import '@fontsource-variable/plus-jakarta-sans';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createMockApi } from './api/mock';
import './styles/index.css';

const query = new URLSearchParams(window.location.search);
const api = createMockApi({ failing: query.has('offline') });

createRoot(document.getElementById('root')!).render(<StrictMode><App api={api} signedIn={!query.has('signin')} /></StrictMode>);
