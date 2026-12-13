import { render } from 'preact';
import { App } from './App';
import './styles.css';
import { interceptLinks } from './lib/router';

// Old '#/…' links (shared before routing moved to plain paths) → same page without '#'.
if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1) || '/');
interceptLinks();

render(<App />, document.getElementById('app')!);

if ('serviceWorker' in navigator && location.hostname !== '127.0.0.1') {
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW registracija nije uspjela', e));
  });
}
