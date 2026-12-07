export interface ToastItem {
  id: string;
  title: string;
  detail?: string;
  tone?: 'neutral' | 'success' | 'warning';
  durationMs?: number;
}

export type ExportVisualState = 'idle' | 'exporting' | 'done';
