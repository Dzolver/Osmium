import './osmiumApi';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import './styles/ui.css';
import './styles/code.css';
import './fonts/loadFonts';
import { App } from './App';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { applyBootTheme } from './theme/applyTheme';

document.documentElement.dataset.platform = /mac/i.test(navigator.platform) ? 'darwin' : /win/i.test(navigator.platform) ? 'win32' : 'linux';
applyBootTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary whole>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
