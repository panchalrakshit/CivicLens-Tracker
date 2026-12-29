import { Component, useEffect, useRef, useState } from 'react';

/** Crash shield: a render error shows a recovery card, never a blank page. */
export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('CivicLens UI error:', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card empty" role="alert">
        <p>⚠️ Something went wrong on this screen — your reports are safe.</p>
        <div className="row gap" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={() => this.setState({ failed: false })}>Try again</button>
          <button className="btn ghost" onClick={() => window.location.reload()}>Reload page</button>
        </div>
      </div>
    );
  }
}

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Magnetic cursor: a soft ring that eases toward the pointer and stretches
 * toward interactive elements (buttons/links/cards with data-magnetic or
 * .btn/.nav). Desktop fine-pointer only; disabled for touch + reduced motion.
 */
export function MagneticCursor() {
  const ref = useRef(null);
  useEffect(() => {
    if (reducedMotion()) return undefined;
    if (!window.matchMedia?.('(pointer: fine)').matches) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    let tx = -100, ty = -100, x = -100, y = -100, scale = 1, raf = 0, visible = false;
    const onMove = (e) => {
      tx = e.clientX; ty = e.clientY;
      const target = e.target.closest?.('button, a, .report-card, .dropzone, select, input, textarea');
      if (target) {
        const r = target.getBoundingClientRect();
        // Pull the ring part-way toward the element centre = magnetic feel.
        tx = e.clientX + (r.left + r.width / 2 - e.clientX) * 0.28;
        ty = e.clientY + (r.top + r.height / 2 - e.clientY) * 0.28;
        scale = 1.9;
      } else scale = 1;
      if (!visible) { visible = true; el.style.opacity = '1'; x = tx; y = ty; }
    };
    const loop = () => {
      x += (tx - x) * 0.18; y += (ty - y) * 0.18;
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%,-50%) scale(${scale})`;
      raf = requestAnimationFrame(loop);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(loop);
    return () => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(raf); };
  }, []);
  return <div ref={ref} className="magnetic-cursor" aria-hidden="true" />;
}

/** Parallax: sets --parallax (px) on the element from scroll, rAF-throttled. */
export function useParallax(ref, factor = 0.18) {
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return undefined;
    if (window.matchMedia?.('(max-width: 860px)').matches) return undefined;
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const offset = (window.innerHeight / 2 - (r.top + r.height / 2)) * factor;
      el.style.setProperty('--parallax', `${offset.toFixed(1)}px`);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ref, factor]);
}

/** Scroll reveal: clip-up entrance when the block enters the viewport. */
export function Reveal({ children, delay = 0 }) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion() || typeof IntersectionObserver === 'undefined') { setInView(true); return undefined; }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setInView(true); io.disconnect(); }
    }, { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`reveal${inView ? ' in' : ''}`} style={{ transitionDelay: `${delay}s` }}>{children}</div>;
}
