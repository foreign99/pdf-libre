import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 2.2;
export const STEP = 0.15;
export const DEFAULT_SCALE = 1.15;

/** Scale changes smaller than this are ignored so measurement noise cannot cause re-render loops. */
const FIT_TOLERANCE = 0.005;

export type ZoomMode = 'fit' | 'manual';

export interface ViewerZoomOptions {
  /** The scrollable element that holds the pages. */
  containerRef: RefObject<HTMLElement | null>;
  /** Key of the page to fit; falls back to the first page when null. */
  activePageKey: string | null;
  /** Whether a document (and so the container) is currently shown. */
  hasDocument: boolean;
}

export interface ViewerZoom {
  scale: number;
  mode: ZoomMode;
  zoomIn: () => void;
  zoomOut: () => void;
  fitWidth: () => void;
}

const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/** Scale that makes a page of `pageWidthPt` fill the container minus its horizontal padding. */
export function computeFitScale(
  containerWidth: number,
  paddingPx: number,
  pageWidthPt: number,
): number | null {
  if (!(containerWidth > 0) || !(pageWidthPt > 0)) return null;
  const available = containerWidth - paddingPx;
  if (!(available > 0)) return MIN_SCALE;
  return clampScale(Number((available / pageWidthPt).toFixed(2)));
}

function findWrapper(container: HTMLElement, pageKey: string | null): HTMLElement | null {
  if (pageKey === null) return null;
  const wrappers = container.querySelectorAll<HTMLElement>('[data-page-key]');
  return Array.from(wrappers).find((w) => w.dataset.pageKey === pageKey) ?? null;
}

function pageBoxOf(wrapper: HTMLElement | null): HTMLElement | null {
  return (wrapper?.firstElementChild as HTMLElement | null) ?? null;
}

function horizontalPadding(el: HTMLElement): number {
  const style = getComputedStyle(el);
  return (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
}

/** Width in PDF points of the page inside `wrapper` at the given scale. */
function pageWidthPt(wrapper: HTMLElement | null, scale: number): number | null {
  const box = pageBoxOf(wrapper);
  return box ? box.getBoundingClientRect().width / scale : null;
}

/** Page widths that differ by less than this (in points) are treated as unchanged. */
const WIDTH_TOLERANCE_PT = 0.5;

export function useViewerZoom({ containerRef, activePageKey, hasDocument }: ViewerZoomOptions): ViewerZoom {
  const [scale, setScale] = useState(DEFAULT_SCALE);
  const [mode, setMode] = useState<ZoomMode>('manual');
  const [fitRequest, setFitRequest] = useState(0);
  const scaleRef = useRef(scale);
  const activeKeyRef = useRef(activePageKey);
  const decidedRef = useRef(false);
  /** Page whose width fit mode follows; scrolling to other pages never changes the scale. */
  const fitTargetRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    scaleRef.current = scale;
    activeKeyRef.current = activePageKey;
  }, [scale, activePageKey]);

  // Choose the default mode once per opened document, as soon as the first page's real size is known:
  // fit if the page would not fit at the default scale.
  useLayoutEffect(() => {
    if (!hasDocument) {
      decidedRef.current = false;
      fitTargetRef.current = null;
      setMode('manual');
      setScale(DEFAULT_SCALE);
      return;
    }
    const container = containerRef.current;
    if (!container || decidedRef.current) return;

    const decide = (): boolean => {
      if (decidedRef.current) return true;
      const first = container.querySelector<HTMLElement>('[data-page-key]');
      if (!first || first.dataset.pageMeasured !== 'true') return false;
      const active = findWrapper(container, activeKeyRef.current);
      const target = active?.dataset.pageMeasured === 'true' ? active : first;
      const widthPt = pageWidthPt(target, scaleRef.current);
      const fit = widthPt === null ? null : computeFitScale(container.clientWidth, horizontalPadding(container), widthPt);
      if (fit === null) return false;
      decidedRef.current = true;
      if (fit < DEFAULT_SCALE) {
        fitTargetRef.current = target.dataset.pageKey ?? null;
        setMode('fit');
        setScale(fit);
      }
      return true;
    };

    if (decide() || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      if (decide()) observer.disconnect();
    });
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-page-measured'],
    });
    return () => observer.disconnect();
  }, [hasDocument, containerRef]);

  // In fit mode, refit only when the container width changes, the target page's own width changes
  // (for example it was rotated), the target page disappears, or Fit width is pressed again.
  useEffect(() => {
    const container = containerRef.current;
    if (mode !== 'fit' || !hasDocument || !container || typeof ResizeObserver === 'undefined') return;
    let observedBox: HTMLElement | null = null;
    let fittedContainerWidth = -1;
    let fittedWidthPt = -1;

    const sync = (force: boolean) => {
      let wrapper = findWrapper(container, fitTargetRef.current);
      if (!wrapper) {
        fitTargetRef.current = activeKeyRef.current;
        wrapper = findWrapper(container, fitTargetRef.current) ?? container.querySelector<HTMLElement>('[data-page-key]');
        fitTargetRef.current = wrapper?.dataset.pageKey ?? null;
        force = true;
      }
      const box = pageBoxOf(wrapper);
      if (box !== observedBox) {
        if (observedBox) resizeObserver.unobserve(observedBox);
        if (box) resizeObserver.observe(box);
        observedBox = box;
      }
      const widthPt = pageWidthPt(wrapper, scaleRef.current);
      if (widthPt === null) return;
      const containerWidth = container.clientWidth;
      const changed =
        containerWidth !== fittedContainerWidth || Math.abs(widthPt - fittedWidthPt) > WIDTH_TOLERANCE_PT;
      if (!force && !changed) return;
      const fit = computeFitScale(containerWidth, horizontalPadding(container), widthPt);
      if (fit === null) return;
      fittedContainerWidth = containerWidth;
      fittedWidthPt = widthPt;
      setScale((s) => (Math.abs(s - fit) < FIT_TOLERANCE ? s : fit));
    };

    const resizeObserver = new ResizeObserver(() => sync(false));
    resizeObserver.observe(container);
    // Pages being removed or reordered: only react when the target wrapper is gone.
    const mutationObserver = new MutationObserver(() => {
      if (!findWrapper(container, fitTargetRef.current)) sync(false);
    });
    mutationObserver.observe(container, { childList: true, subtree: true });
    sync(true);
    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [mode, hasDocument, containerRef, fitRequest]);

  const zoomIn = useCallback(() => {
    decidedRef.current = true;
    setMode('manual');
    setScale((s) => Math.min(MAX_SCALE, Number((s + STEP).toFixed(2))));
  }, []);

  const zoomOut = useCallback(() => {
    decidedRef.current = true;
    setMode('manual');
    setScale((s) => Math.max(MIN_SCALE, Number((s - STEP).toFixed(2))));
  }, []);

  const fitWidth = useCallback(() => {
    decidedRef.current = true;
    fitTargetRef.current = activeKeyRef.current;
    setMode('fit');
    setFitRequest((n) => n + 1);
  }, []);

  return { scale, mode, zoomIn, zoomOut, fitWidth };
}
