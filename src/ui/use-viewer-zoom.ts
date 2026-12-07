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

function findPageBox(container: HTMLElement, activePageKey: string | null): HTMLElement | null {
  const wrappers = Array.from(container.querySelectorAll<HTMLElement>('[data-page-key]'));
  const wrapper = wrappers.find((w) => w.dataset.pageKey === activePageKey) ?? wrappers[0];
  return (wrapper?.firstElementChild as HTMLElement | null) ?? null;
}

function horizontalPadding(el: HTMLElement): number {
  const style = getComputedStyle(el);
  return (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
}

export function useViewerZoom({ containerRef, activePageKey, hasDocument }: ViewerZoomOptions): ViewerZoom {
  const [scale, setScale] = useState(DEFAULT_SCALE);
  const [mode, setMode] = useState<ZoomMode>('manual');
  const scaleRef = useRef(scale);
  const decidedRef = useRef(false);

  useLayoutEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  /** Fit scale for the active page right now, or null when it cannot be measured. */
  const measureFit = useCallback((): number | null => {
    const container = containerRef.current;
    if (!container) return null;
    const box = findPageBox(container, activePageKey);
    if (!box) return null;
    const pageWidthPt = box.getBoundingClientRect().width / scaleRef.current;
    return computeFitScale(container.clientWidth, horizontalPadding(container), pageWidthPt);
  }, [containerRef, activePageKey]);

  const applyFit = useCallback(() => {
    const fit = measureFit();
    if (fit === null) return;
    setScale((s) => (Math.abs(s - fit) < FIT_TOLERANCE ? s : fit));
  }, [measureFit]);

  // Choose the default mode once per opened document: fit if the page would not fit at the default scale.
  useLayoutEffect(() => {
    if (!hasDocument) {
      decidedRef.current = false;
      setMode('manual');
      setScale(DEFAULT_SCALE);
      return;
    }
    if (decidedRef.current) return;
    const fit = measureFit();
    if (fit === null) return;
    decidedRef.current = true;
    if (fit < DEFAULT_SCALE) {
      setMode('fit');
      setScale(fit);
    }
  }, [hasDocument, measureFit]);

  // In fit mode, keep the page fitted when the container or the fitted page box changes size.
  useEffect(() => {
    const container = containerRef.current;
    if (mode !== 'fit' || !hasDocument || !container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(applyFit);
    observer.observe(container);
    const box = findPageBox(container, activePageKey);
    if (box) observer.observe(box);
    applyFit();
    return () => observer.disconnect();
  }, [mode, hasDocument, containerRef, activePageKey, applyFit]);

  const zoomIn = useCallback(() => {
    setMode('manual');
    setScale((s) => Math.min(MAX_SCALE, Number((s + STEP).toFixed(2))));
  }, []);

  const zoomOut = useCallback(() => {
    setMode('manual');
    setScale((s) => Math.max(MIN_SCALE, Number((s - STEP).toFixed(2))));
  }, []);

  const fitWidth = useCallback(() => {
    setMode('fit');
    applyFit();
  }, [applyFit]);

  return { scale, mode, zoomIn, zoomOut, fitWidth };
}
