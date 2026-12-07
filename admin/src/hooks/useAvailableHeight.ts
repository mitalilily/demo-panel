import { useEffect, useRef, useState } from "react";

/**
 * Measures how much vertical space is left between an element's top edge and the
 * bottom of the viewport (minus `reserved` px), so it can scroll internally instead
 * of growing the page. Re-measures on resize and whenever content above it changes.
 */
export function useAvailableHeight<T extends HTMLElement>(reserved: number, minHeight: number) {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(minHeight);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const scrollParent = el.closest("main");

    const measure = () => {
      // Position as if the scroll container were at the top, so scrolling doesn't change the result
      const scrolled = scrollParent ? scrollParent.scrollTop : window.scrollY;
      const top = el.getBoundingClientRect().top + scrolled;
      setHeight(Math.max(minHeight, Math.floor(window.innerHeight - top - reserved)));
    };

    measure();
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    if (el.parentElement) observer.observe(el.parentElement);

    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, [reserved, minHeight]);

  return { ref, height };
}
