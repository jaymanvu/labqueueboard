// Slide animation for cards that change place ("FLIP"): measure every [data-flip] element before a
// redraw, then after it move each one back to where it was and let it glide to its new spot.
// Works whoever moved the card (arrow buttons, drag and drop, or another PC). Off for reduced motion.

const MS = 220;

export function createFlip(root) {
  let first = null;
  let size = '';
  const hints = new Map();
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const viewport = () => `${window.innerWidth}x${window.innerHeight}`;

  return {
    /** Start the next slide of this card from `rect` (e.g. where a dragged copy was let go). */
    hint(id, rect) { hints.set(id, rect); },
    before() {
      first = null;
      if (reduced()) return;
      first = new Map();
      size = viewport();
      for (const el of root.querySelectorAll('[data-flip]')) first.set(el.getAttribute('data-flip'), el.getBoundingClientRect());
    },
    after() {
      // A window resize moves everything: no animation for that.
      if (!first || size !== viewport()) { first = null; hints.clear(); return; }
      const moves = [];
      for (const el of root.querySelectorAll('[data-flip]')) {
        const id = el.getAttribute('data-flip');
        const a = hints.get(id) || first.get(id);
        if (!a) continue;
        const b = el.getBoundingClientRect();
        const dx = a.left - b.left;
        const dy = a.top - b.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        el.style.transition = 'none';
        el.style.transform = `translate(${dx}px, ${dy}px)`;
        moves.push(el);
      }
      first = null;
      hints.clear();
      if (!moves.length) return;
      root.getBoundingClientRect(); // apply the start positions before animating
      requestAnimationFrame(() => {
        for (const el of moves) {
          el.classList.add('flipping');
          el.style.transition = `transform ${MS}ms cubic-bezier(.2, .8, .2, 1)`;
          el.style.transform = '';
          const done = () => { el.style.transition = ''; el.classList.remove('flipping'); };
          el.addEventListener('transitionend', done, { once: true });
          setTimeout(done, MS + 80);
        }
      });
    },
  };
}
