import './osmiumApi';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import './fonts/loadFonts';
import { App } from './App';
import { applyBootTheme } from './theme/applyTheme';

applyBootTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
