import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles.css';
import { AppProvider } from '@/ui/AppContext';
import { App } from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </React.StrictMode>,
);
