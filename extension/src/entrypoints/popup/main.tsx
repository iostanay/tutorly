import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles.css';
import { AppProvider } from '@/ui/AppContext';
import { Popup } from './Popup';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppProvider>
      <Popup />
    </AppProvider>
  </React.StrictMode>,
);
