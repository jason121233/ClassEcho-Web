import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// PWA：注册 Service Worker，断网也能打开壳；麦克风仍需要 HTTPS。
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href;
    navigator.serviceWorker.register(swUrl).catch((e) => {
      console.warn('Service Worker 注册失败（不影响在线使用）', e);
    });
  });
}
