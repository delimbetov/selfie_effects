import './style.css';
import { initializeSelfieEffectsApp } from './app';

const container = document.querySelector<HTMLDivElement>('#app');

if (!container) {
  throw new Error('Expected #app container.');
}

initializeSelfieEffectsApp(container).catch((error: unknown) => {
  console.error(error);
  container.innerHTML = `
    <main class="app-shell">
      <section class="error-panel" data-testid="error-panel">
        <p class="eyebrow">Launch Failed</p>
        <h1>Unable to start the selfie effects demo.</h1>
        <p class="error-copy">Open devtools console for details.</p>
      </section>
    </main>
  `;
});
