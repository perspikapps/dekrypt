// The CSP build: standard Alpine turns attributes into code at run time, which the page's security policy blocks.
import Alpine from '@alpinejs/csp';
import { app, copyButton, session } from './app';
import './index.css';

// A page that embeds this one could trick people into clicking or typing. GitHub Pages cannot send the
// header that forbids it, so refuse to run inside a frame.
if (window.top === window.self) {
  Alpine.data('app', app);
  Alpine.data('session', session);
  Alpine.data('copyButton', copyButton);
  Alpine.start();
} else {
  document.body.textContent = 'deKrypt does not run inside another page. Open it directly.';
}
