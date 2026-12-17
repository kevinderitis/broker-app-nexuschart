import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface SpaceAwareSectionProps {
  className: string;
  contentClassName?: string;
  children: ReactNode;
  footer: ReactNode | null;
  /** For panels that should show at the bottom when content exists, without requiring it to fit without scrolling. */
  alwaysShowFooter?: boolean;
}

/**
 * Renders a block at the end of the section only if the full content fits in
 * the visible area of `.portal-content`. If it does not fit, the block remains
 * measurable but out of flow and hidden.
 */
export default function SpaceAwareSection({ className, contentClassName, children, footer, alwaysShowFooter = false }: SpaceAwareSectionProps) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);
  const [footerVisible, setFooterVisible] = useState(false);
  const hasFooter = footer != null;

  useLayoutEffect(() => {
    const content = contentRef.current;
    const slot = footerRef.current;
    if (!content || !slot) return;
    const scroller = slot.closest<HTMLElement>('.portal-content');
    if (!scroller) return;

    let frame = 0;
    const measure = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const contentEl = contentRef.current;
        const slotEl = footerRef.current;
        if (!contentEl || !slotEl) return;
        const scrollerStyle = window.getComputedStyle(scroller);
        const paddingTop = Number.parseFloat(scrollerStyle.paddingTop) || 0;
        const paddingBottom = Number.parseFloat(scrollerStyle.paddingBottom) || 0;
        const section = slotEl.closest<HTMLElement>('.portal-space-section');
        const sectionStyle = section ? window.getComputedStyle(section) : null;
        const sectionPaddingTop = sectionStyle ? Number.parseFloat(sectionStyle.paddingTop) || 0 : 0;
        const sectionPaddingBottom = sectionStyle ? Number.parseFloat(sectionStyle.paddingBottom) || 0 : 0;
        const scrollerRect = scroller.getBoundingClientRect();
        const sectionTop = section
          ? Math.max(0, section.getBoundingClientRect().top - scrollerRect.top - paddingTop + scroller.scrollTop)
          : 0;
        const available = scroller.clientHeight - paddingTop - paddingBottom - sectionTop - sectionPaddingTop - sectionPaddingBottom;
        // Fixed spacing between content and footer block (matches .portal-space-footer).
        const gap = 12;
        // Minimum margin for rounded corners.
        const required = contentEl.offsetHeight + gap + slotEl.offsetHeight + 4;
        const next = alwaysShowFooter || required <= available + 1;
        setFooterVisible((current) => (current === next ? current : next));
      });
    };

    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(slot);
    observer.observe(scroller);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    measure();
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [hasFooter, alwaysShowFooter]);

  return <div className={`${className} portal-space-section`}>
    <div className={`portal-space-content${contentClassName ? ` ${contentClassName}` : ''}`} ref={contentRef}>{children}</div>
    {hasFooter && <div ref={footerRef} className={`portal-space-footer${footerVisible ? '' : ' is-hidden'}`} aria-hidden={!footerVisible}>{footer}</div>}
  </div>;
}
