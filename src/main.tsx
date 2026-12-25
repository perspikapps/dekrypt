import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// A page that embeds this one could trick people into clicking or typing. GitHub Pages cannot send the
// header that forbids it, so refuse to run inside a frame.
if (window.top === window.self) {
  createRoot(document.getElementById('root')!).render(<App />);
} else {
  document.body.textContent = 'deKrypt does not run inside another page. Open it directly.';
}
