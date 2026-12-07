import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FOCUSABLE_SELECTOR,
  createDialogStack,
  dialogStack,
  getFocusableElements,
  hasOpenDialog,
  resolveTabTrapTarget,
  type DialogEventTarget,
  type FocusableContainer,
  type FocusableElement,
} from '../src/ui/dialog-scope';

function makeElement(overrides: Partial<FocusableElement> = {}): FocusableElement {
  return {
    focus: vi.fn(),
    ...overrides,
  };
}

function makeContainer(
  elements: unknown[],
  opts: { focusable?: boolean } = {},
): FocusableContainer & { lastSelector?: string } {
  const container: FocusableContainer & { lastSelector?: string } = {
    querySelectorAll: (selector: string) => {
      container.lastSelector = selector;
      return elements;
    },
    ...(opts.focusable === false ? {} : { focus: vi.fn() }),
  };
  return container;
}

function makeMockEventTarget() {
  const listeners: Array<{
    type: string;
    listener: (event: Event) => void;
    capture: boolean;
  }> = [];
  const addSpy = vi.fn(
    (
      type: string,
      listener: (event: Event) => void,
      options?: boolean | AddEventListenerOptions,
    ) => {
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
      listeners.push({ type, listener, capture });
    },
  );
  const removeSpy = vi.fn(
    (
      type: string,
      listener: (event: Event) => void,
      options?: boolean | EventListenerOptions,
    ) => {
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
      const idx = listeners.findIndex(
        (entry) => entry.type === type && entry.listener === listener && entry.capture === capture,
      );
      if (idx !== -1) listeners.splice(idx, 1);
    },
  );

  const eventTarget: DialogEventTarget = {
    addEventListener: addSpy,
    removeEventListener: removeSpy,
  };

  const dispatchKey = (key: string, extra: { repeat?: boolean; isComposing?: boolean } = {}) => {
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    const evt = {
      key,
      repeat: extra.repeat ?? false,
      isComposing: extra.isComposing ?? false,
      preventDefault,
      stopPropagation,
    } as unknown as KeyboardEvent;

    for (const entry of [...listeners]) {
      if (entry.type === 'keydown') {
        entry.listener(evt);
      }
    }
    return { preventDefault, stopPropagation };
  };

  return { eventTarget, listeners, addSpy, removeSpy, dispatchKey };
}

describe('dialog-scope core: createDialogStack', () => {
  afterEach(() => {
    dialogStack.clear();
  });

  it('invokes ONLY the topmost entry on Escape (LIFO order)', () => {
    const stack = createDialogStack({ eventTarget: null });
    const closeFirst = vi.fn();
    const closeSecond = vi.fn();
    const closeThird = vi.fn();

    const unregFirst = stack.register({ id: 'first', onClose: closeFirst });
    const unregSecond = stack.register({ id: 'second', onClose: closeSecond });
    const unregThird = stack.register({ id: 'third', onClose: closeThird });

    expect(stack.hasOpenDialog()).toBe(true);
    expect(stack.size()).toBe(3);
    expect(stack.top()?.id).toBe('third');
    expect(stack.isTop('third')).toBe(true);
    expect(stack.isTop('first')).toBe(false);

    expect(stack.handleEscape()).toBe(true);
    expect(closeThird).toHaveBeenCalledTimes(1);
    expect(closeSecond).not.toHaveBeenCalled();
    expect(closeFirst).not.toHaveBeenCalled();

    unregThird();
    expect(stack.top()?.id).toBe('second');
    expect(stack.handleEscape()).toBe(true);
    expect(closeSecond).toHaveBeenCalledTimes(1);
    expect(closeFirst).not.toHaveBeenCalled();

    unregSecond();
    expect(stack.handleEscape()).toBe(true);
    expect(closeFirst).toHaveBeenCalledTimes(1);

    unregFirst();
    expect(stack.hasOpenDialog()).toBe(false);
    expect(stack.size()).toBe(0);
    expect(stack.handleEscape()).toBe(false);
  });

  it('tracks hasOpenDialog() accurately across nested dialogs, popovers, and out-of-order unregisters', () => {
    const stack = createDialogStack({ eventTarget: null });
    const closePopover = vi.fn();
    const closeModal = vi.fn();
    const closePalette = vi.fn();

    expect(stack.hasOpenDialog()).toBe(false);

    const unregPopover = stack.register({ id: 'privacy-popover', onClose: closePopover });
    const unregModal = stack.register({ id: 'export-modal', onClose: closeModal });
    const unregPalette = stack.register({ id: 'command-palette', onClose: closePalette });

    expect(stack.hasOpenDialog()).toBe(true);
    expect(stack.size()).toBe(3);

    // Unregister middle entry out of order
    unregModal();
    expect(stack.hasOpenDialog()).toBe(true);
    expect(stack.size()).toBe(2);
    expect(stack.top()?.id).toBe('command-palette');

    // Escape still hits topmost entry
    stack.handleEscape();
    expect(closePalette).toHaveBeenCalledTimes(1);
    expect(closeModal).not.toHaveBeenCalled();
    expect(closePopover).not.toHaveBeenCalled();

    // Unregister bottom entry while top remains open
    unregPopover();
    expect(stack.hasOpenDialog()).toBe(true);
    expect(stack.size()).toBe(1);
    expect(stack.top()?.id).toBe('command-palette');

    unregPalette();
    expect(stack.hasOpenDialog()).toBe(false);
    expect(stack.size()).toBe(0);
    expect(stack.top()).toBeUndefined();
  });

  it('provides duplicate-close safety for repeated unregisters, stale tokens, re-registration, and re-entrancy', () => {
    const stack = createDialogStack({ eventTarget: null });
    const closeA1 = vi.fn();
    const closeA2 = vi.fn();
    const closeB = vi.fn();

    const unregA1 = stack.register({ id: 'a', onClose: closeA1 });
    const unregB = stack.register({ id: 'b', onClose: closeB });

    // Re-registering same id deduplicates and promotes to top without growing stack
    const unregA2 = stack.register({ id: 'a', onClose: closeA2 });
    expect(stack.size()).toBe(2);
    expect(stack.top()?.id).toBe('a');

    // Calling stale unregister from earlier registration must NOT remove the newer 'a'
    unregA1();
    unregA1();
    expect(stack.size()).toBe(2);
    expect(stack.top()?.id).toBe('a');

    // Calling unregister twice on 'b' does not disturb 'a'
    unregB();
    unregB();
    stack.unregister('non-existent');
    expect(stack.size()).toBe(1);
    expect(stack.top()?.id).toBe('a');

    // Re-entrant handleEscape inside onClose must not double-invoke the same entry
    let nestedResult: boolean | undefined;
    const reentrantClose = vi.fn(() => {
      nestedResult = stack.handleEscape();
    });
    stack.register({ id: 'reentrant', onClose: reentrantClose });
    expect(stack.handleEscape()).toBe(true);
    expect(reentrantClose).toHaveBeenCalledTimes(1);
    expect(nestedResult).toBe(false);

    unregA2();
    stack.unregister('reentrant');
    expect(stack.hasOpenDialog()).toBe(false);
  });

  it('attaches a single capture-phase Escape listener that prevents default and stops propagation', () => {
    const { eventTarget, listeners, addSpy, removeSpy, dispatchKey } = makeMockEventTarget();
    const stack = createDialogStack({ eventTarget });
    const closeA = vi.fn();
    const closeB = vi.fn();

    const unregA = stack.register({ id: 'a', onClose: closeA });
    const unregB = stack.register({ id: 'b', onClose: closeB });

    // Exactly one capture-phase keydown listener regardless of stack depth
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(listeners).toHaveLength(1);
    expect(listeners[0].type).toBe('keydown');
    expect(listeners[0].capture).toBe(true);

    // Non-Escape keys and IME composition Escape pass through untouched
    const tabRes = dispatchKey('Tab');
    expect(tabRes.preventDefault).not.toHaveBeenCalled();
    expect(tabRes.stopPropagation).not.toHaveBeenCalled();

    const imeRes = dispatchKey('Escape', { isComposing: true });
    expect(imeRes.preventDefault).not.toHaveBeenCalled();
    expect(imeRes.stopPropagation).not.toHaveBeenCalled();
    expect(closeB).not.toHaveBeenCalled();

    // Repeated Escape is absorbed without double-closing
    const repeatRes = dispatchKey('Escape', { repeat: true });
    expect(repeatRes.preventDefault).toHaveBeenCalledTimes(1);
    expect(repeatRes.stopPropagation).toHaveBeenCalledTimes(1);
    expect(closeB).not.toHaveBeenCalled();

    // Normal Escape absorbs event and closes ONLY topmost entry
    const escRes = dispatchKey('Escape');
    expect(escRes.preventDefault).toHaveBeenCalledTimes(1);
    expect(escRes.stopPropagation).toHaveBeenCalledTimes(1);
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();

    // Listener remains attached until last entry unregisters
    unregB();
    expect(removeSpy).not.toHaveBeenCalled();

    unregA();
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(listeners).toHaveLength(0);
  });

  it('supports ref-stabilized dismissal callbacks without re-registering or resetting stack order', () => {
    const { eventTarget, addSpy, removeSpy } = makeMockEventTarget();
    const stack = createDialogStack({ eventTarget });

    const closeV1 = vi.fn();
    const closeV2 = vi.fn();
    const closeOverlay = vi.fn();

    // Mirrors useDialogScope's ref-stabilized onClose pattern
    const onCloseRef = { current: closeV1 };
    const unregBase = stack.register({
      id: 'command-palette',
      onClose: () => onCloseRef.current(),
    });
    const unregOverlay = stack.register({
      id: 'confirm-popover',
      onClose: closeOverlay,
    });

    // Simulate parent re-render replacing onClose reference while open
    onCloseRef.current = closeV2;

    // Stack order and listener registration are untouched
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(stack.top()?.id).toBe('confirm-popover');
    expect(stack.size()).toBe(2);

    // Topmost still closes first
    stack.handleEscape();
    expect(closeOverlay).toHaveBeenCalledTimes(1);
    expect(closeV1).not.toHaveBeenCalled();
    expect(closeV2).not.toHaveBeenCalled();

    // Next Escape invokes the LATEST callback (closeV2), never stale closeV1
    unregOverlay();
    stack.handleEscape();
    expect(closeV1).not.toHaveBeenCalled();
    expect(closeV2).toHaveBeenCalledTimes(1);

    // updateOnClose also swaps callback in place without changing order
    const closeV3 = vi.fn();
    stack.register({ id: 'upper', onClose: closeOverlay });
    stack.updateOnClose('command-palette', closeV3);
    expect(stack.top()?.id).toBe('upper');

    stack.unregister('upper');
    stack.handleEscape();
    expect(closeV3).toHaveBeenCalledTimes(1);

    unregBase();
  });

  it('exposes module singleton hasOpenDialog() backed by dialogStack', () => {
    expect(hasOpenDialog()).toBe(false);
    const unreg = dialogStack.register({ id: 'singleton-modal', onClose: vi.fn() });
    expect(hasOpenDialog()).toBe(true);
    unreg();
    expect(hasOpenDialog()).toBe(false);
  });
});

describe('dialog-scope core: getFocusableElements & resolveTabTrapTarget', () => {
  it('queries with the canonical selector and excludes hidden or disabled elements', () => {
    const visibleBtn = makeElement({ tagName: 'BUTTON' });
    const hiddenAttr = makeElement({ tagName: 'BUTTON', hidden: true });
    const ariaHidden = makeElement({
      tagName: 'BUTTON',
      getAttribute: (name) => (name === 'aria-hidden' ? 'true' : null),
    });
    const hiddenInput = makeElement({ tagName: 'INPUT', type: 'hidden' });
    const displayNone = makeElement({ tagName: 'A', style: { display: 'none' } });
    const visibilityHidden = makeElement({ tagName: 'BUTTON', style: { visibility: 'hidden' } });
    const disabledBtn = makeElement({ tagName: 'BUTTON', disabled: true });
    const inertAncestor = makeElement({
      tagName: 'BUTTON',
      closest: (sel) => (sel.includes('[inert]') ? {} : null),
    });
    const visibleInput = makeElement({ tagName: 'INPUT', type: 'text' });

    const container = makeContainer([
      visibleBtn,
      hiddenAttr,
      ariaHidden,
      hiddenInput,
      displayNone,
      visibilityHidden,
      disabledBtn,
      inertAncestor,
      visibleInput,
    ]);

    const result = getFocusableElements(container);
    expect(container.lastSelector).toBe(FOCUSABLE_SELECTOR);
    expect(result).toEqual([visibleBtn, visibleInput]);
  });

  it('handles activeElement === container for both Tab (first) and Shift+Tab (last)', () => {
    const first = makeElement();
    const middle = makeElement();
    const last = makeElement();
    const container = makeContainer([first, middle, last]);

    expect(resolveTabTrapTarget(container, container, false)).toBe(first);
    expect(resolveTabTrapTarget(container, container, true)).toBe(last);
  });

  it('wraps first + Shift+Tab -> last and last + Tab -> first', () => {
    const first = makeElement();
    const middle = makeElement();
    const last = makeElement();
    const container = makeContainer([first, middle, last]);

    expect(resolveTabTrapTarget(container, first, true)).toBe(last);
    expect(resolveTabTrapTarget(container, last, false)).toBe(first);
  });

  it('returns null for middle elements and non-boundary edges to allow native tabbing', () => {
    const first = makeElement();
    const middle = makeElement();
    const last = makeElement();
    const container = makeContainer([first, middle, last]);

    expect(resolveTabTrapTarget(container, first, false)).toBeNull();
    expect(resolveTabTrapTarget(container, middle, false)).toBeNull();
    expect(resolveTabTrapTarget(container, middle, true)).toBeNull();
    expect(resolveTabTrapTarget(container, last, true)).toBeNull();
  });

  it('pulls outside or null activeElement back inside the container', () => {
    const first = makeElement();
    const last = makeElement();
    const outside = makeElement();
    const container = makeContainer([first, last]);

    expect(resolveTabTrapTarget(container, outside, false)).toBe(first);
    expect(resolveTabTrapTarget(container, outside, true)).toBe(last);
    expect(resolveTabTrapTarget(container, null, false)).toBe(first);
    expect(resolveTabTrapTarget(container, null, true)).toBe(last);
  });

  it('traps focus on single focusable child in both directions', () => {
    const only = makeElement();
    const container = makeContainer([only]);

    expect(resolveTabTrapTarget(container, only, false)).toBe(only);
    expect(resolveTabTrapTarget(container, only, true)).toBe(only);
  });

  it('returns container itself when container has no focusable elements', () => {
    const emptyContainer = makeContainer([]);
    expect(resolveTabTrapTarget(emptyContainer, emptyContainer, false)).toBe(emptyContainer);
    expect(resolveTabTrapTarget(emptyContainer, emptyContainer, true)).toBe(emptyContainer);

    const nonFocusableEmpty = makeContainer([], { focusable: false });
    expect(resolveTabTrapTarget(nonFocusableEmpty, null, false)).toBeNull();
  });
});
