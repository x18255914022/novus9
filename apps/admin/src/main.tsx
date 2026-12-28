import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { applyTheme } from './theme';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('не найден корневой элемент #root');

applyTheme();

createRoot(container).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
