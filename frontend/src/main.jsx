import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.jsx'
import { LanguageProvider } from './i18n/LanguageContext'
import { initOfflineDb } from './services/offlineDb'
import { isSyncing } from './services/syncEngine'

initOfflineDb();

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    if (!isSyncing()) {
      updateSW(true);
    } else {
      console.info('Service Worker update deferred while offline sync is in progress.');
    }
  },
  onOfflineReady() {
    console.info('App is ready for offline use.');
  },
  onRegisterError(error) {
    console.error('Service Worker registration failed:', error);
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </StrictMode>,
)

