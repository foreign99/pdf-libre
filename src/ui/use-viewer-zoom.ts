import { useCallback, useState } from 'react';

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 2.2;
export const STEP = 0.15;
export const DEFAULT_SCALE = 1.15;

export function useViewerZoom(): { scale: number; zoomIn: () => void; zoomOut: () => void } {
  const [scale, setScale] = useState(DEFAULT_SCALE);

  const zoomIn = useCallback(() => {
    setScale((s) => Math.min(MAX_SCALE, Number((s + STEP).toFixed(2))));
  }, []);

  const zoomOut = useCallback(() => {
    setScale((s) => Math.max(MIN_SCALE, Number((s - STEP).toFixed(2))));
  }, []);

  return { scale, zoomIn, zoomOut };
}
