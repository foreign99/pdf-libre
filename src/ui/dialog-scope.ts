import { useEffect, useId, useRef, type RefObject } from 'react';

export const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export interface FocusableElement {
  focus: () => void;
  hidden?: boolean;
  disabled?: boolean;
  tagName?: string;
  type?: string;
  style?: { display?: string; visibility?: string };
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export interface FocusableContainer {
  querySelectorAll: (selector: string) => ArrayLike<unknown>;
  focus?: () => void;
}

export interface DialogEntry {
  id: string;
  onClose: () => void;
}

export interface DialogEventTarget {
  addEventListener: (
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  removeEventListener: (
    type: string,
    listener: (event: Event) => void,
    options?: boolean | EventListenerOptions,
  ) => void;
}

export interface DialogStackOptions {
  eventTarget?: DialogEventTarget | null;
}

export interface DialogStack {
  register: (entry: DialogEntry) => () => void;
  updateOnClose: (id: string, onClose: () => void) => void;
  unregister: (id: string) => void;
  hasOpenDialog: () => boolean;
  top: () => DialogEntry | undefined;
  isTop: (id: string) => boolean;
  size: () => number;
  handleEscape: () => boolean;
  clear: () => void;
}

export interface UseDialogScopeOptions {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  trapFocus?: boolean;
  closeOnOutsideClick?: boolean;
}

interface StackRecord {
  id: string;
  onClose: () => void;
  closing: boolean;
}

function isFocusableElement(value: unknown): value is FocusableElement {
  return typeof value === 'object' && value !== null && typeof (value as FocusableElement).focus === 'function';
}

function isElementHidden(el: FocusableElement, boundary?: FocusableContainer): boolean {
  if (el.hidden || el.disabled) return true;
  if (el.getAttribute?.('aria-hidden') === 'true') return true;
  if (el.tagName?.toUpperCase() === 'INPUT' && el.type === 'hidden') return true;
  if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return true;
  if (typeof el.closest === 'function' && el.closest('[hidden], [inert]')) return true;

  if (
    typeof window !== 'undefined' &&
    typeof window.getComputedStyle === 'function' &&
    typeof Element !== 'undefined' &&
    el instanceof Element
  ) {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return true;
    let parent = el.parentElement;
    while (parent && parent !== (boundary as unknown)) {
      if (window.getComputedStyle(parent).display === 'none') return true;
      parent = parent.parentElement;
    }
  }

  return false;
}

export function getFocusableElements(container: FocusableContainer): FocusableElement[] {
  const nodes = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
  return nodes.filter(
    (node): node is FocusableElement => isFocusableElement(node) && !isElementHidden(node, container),
  );
}

export function resolveTabTrapTarget(
  container: FocusableContainer,
  activeElement: unknown,
  shiftKey: boolean,
): FocusableElement | null {
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    return isFocusableElement(container) ? container : null;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const activeIndex = focusables.indexOf(activeElement as FocusableElement);

  if (activeElement === container || activeIndex === -1) {
    return shiftKey ? last : first;
  }

  if (shiftKey && activeIndex === 0) return last;
  if (!shiftKey && activeIndex === focusables.length - 1) return first;
  return null;
}

export function createDialogStack(options: DialogStackOptions = {}): DialogStack {
  const target: DialogEventTarget | null =
    options.eventTarget !== undefined
      ? options.eventTarget
      : typeof window !== 'undefined'
        ? window
        : null;

  const entries: StackRecord[] = [];
  let listenerAttached = false;

  const handleEscape = (): boolean => {
    const current = entries[entries.length - 1];
    if (!current || current.closing) return false;

    current.closing = true;
    try {
      current.onClose();
    } finally {
      current.closing = false;
    }
    return true;
  };

  // Single capture-phase Escape listener so topmost dialog absorbs Escape before App shortcuts.
  const onKeyDown = (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== 'Escape' || keyEvent.isComposing || entries.length === 0) return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    if (keyEvent.repeat) return;
    handleEscape();
  };

  const syncListener = () => {
    if (!target) return;
    if (entries.length > 0 && !listenerAttached) {
      target.addEventListener('keydown', onKeyDown, true);
      listenerAttached = true;
    } else if (entries.length === 0 && listenerAttached) {
      target.removeEventListener('keydown', onKeyDown, true);
      listenerAttached = false;
    }
  };

  const removeRecord = (record: StackRecord) => {
    const idx = entries.indexOf(record);
    if (idx === -1) return;
    entries.splice(idx, 1);
    syncListener();
  };

  const unregister = (id: string) => {
    const idx = entries.findIndex((entry) => entry.id === id);
    if (idx === -1) return;
    entries.splice(idx, 1);
    syncListener();
  };

  const register = (entry: DialogEntry): (() => void) => {
    const existingIdx = entries.findIndex((item) => item.id === entry.id);
    if (existingIdx !== -1) {
      entries.splice(existingIdx, 1);
    }

    const record: StackRecord = {
      id: entry.id,
      onClose: entry.onClose,
      closing: false,
    };
    entries.push(record);
    syncListener();

    return () => removeRecord(record);
  };

  const updateOnClose = (id: string, onClose: () => void) => {
    const record = entries.find((entry) => entry.id === id);
    if (record) {
      record.onClose = onClose;
    }
  };

  const top = (): DialogEntry | undefined => {
    const current = entries[entries.length - 1];
    return current ? { id: current.id, onClose: current.onClose } : undefined;
  };

  const clear = () => {
    entries.length = 0;
    syncListener();
  };

  return {
    register,
    updateOnClose,
    unregister,
    hasOpenDialog: () => entries.length > 0,
    top,
    isTop: (id: string) => entries.length > 0 && entries[entries.length - 1].id === id,
    size: () => entries.length,
    handleEscape,
    clear,
  };
}

export const dialogStack = createDialogStack();

export function hasOpenDialog(): boolean {
  return dialogStack.hasOpenDialog();
}

export function useDialogScope({
  open,
  containerRef,
  initialFocusRef,
  onClose,
  trapFocus = true,
  closeOnOutsideClick = false,
}: UseDialogScopeOptions): void {
  const id = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let dismissedByOutsideClick = false;

    const unregister = dialogStack.register({
      id,
      onClose: () => onCloseRef.current(),
    });

    const rafId = requestAnimationFrame(() => {
      const explicitTarget = initialFocusRef?.current;
      if (explicitTarget) {
        explicitTarget.focus();
        return;
      }
      const container = containerRef.current;
      if (container && !container.contains(document.activeElement)) {
        container.focus();
      }
    });

    const onTabKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogStack.isTop(id)) return;
      const container = containerRef.current;
      if (!container) return;
      const target = resolveTabTrapTarget(container, document.activeElement, e.shiftKey);
      if (target) {
        e.preventDefault();
        target.focus();
      }
    };

    const onOutsideMouseDown = (e: MouseEvent) => {
      if (!dialogStack.isTop(id)) return;
      const container = containerRef.current;
      if (container && e.target instanceof Node && !container.contains(e.target)) {
        dismissedByOutsideClick = true;
        onCloseRef.current();
      }
    };

    if (trapFocus) {
      window.addEventListener('keydown', onTabKeyDown, true);
    }
    if (closeOnOutsideClick) {
      window.addEventListener('mousedown', onOutsideMouseDown);
    }

    return () => {
      cancelAnimationFrame(rafId);
      unregister();
      if (trapFocus) {
        window.removeEventListener('keydown', onTabKeyDown, true);
      }
      if (closeOnOutsideClick) {
        window.removeEventListener('mousedown', onOutsideMouseDown);
      }
      if (!dismissedByOutsideClick && previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open, id, trapFocus, closeOnOutsideClick]);
}
