/* Прописи: общее для курса китайского и режима «Прописи». Отдельно, чтобы урок не ждал все режимы карточек. */

/** Библиотека hanzi-writer (public/vendor) грузится только в этом режиме. */
let hwPromise = null;
export function loadHanziWriter() {
  if (window.HanziWriter) return Promise.resolve(window.HanziWriter);
  hwPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/hanzi-writer.min.js';
    s.onload = () => resolve(window.HanziWriter);
    s.onerror = () => { hwPromise = null; s.remove(); reject(new Error('Не удалось загрузить прописи. Проверьте подключение к интернету.')); };
    document.head.append(s);
  });
  return hwPromise;
}

export const HZ_GRID = `<svg class="hz-grid" viewBox="0 0 100 100" aria-hidden="true" preserveAspectRatio="none">
  <line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/>
  <line x1="50" y1="0" x2="50" y2="100"/><line x1="0" y1="50" x2="100" y2="50"/></svg>`;
