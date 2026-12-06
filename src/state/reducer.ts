import {
  type DocState,
  type FieldValue,
  type Overlay,
  type PageRef,
  type QuarterTurn,
  type SignatureAsset,
  type Source,
  type SourceId,
  createEmptyDocState,
} from './doc-state';
import { normalizeQuarterTurn } from '../geometry';

export type DocAction =
  | { type: 'ADD_SOURCE'; source: Source }
  | { type: 'SET_FIELD_VALUE'; sourceId: SourceId; fieldName: string; value: FieldValue }
  | { type: 'ADD_OVERLAY'; pageKey: string; overlay: Overlay }
  | { type: 'UPDATE_OVERLAY'; pageKey: string; overlayId: string; updater: (o: Overlay) => Overlay }
  | { type: 'REMOVE_OVERLAY'; pageKey: string; overlayId: string }
  | { type: 'ROTATE_PAGE'; pageKey: string; delta: 90 | 270 }
  | { type: 'DELETE_PAGE'; pageKey: string }
  | { type: 'REORDER_PAGES'; fromIndex: number; toIndex: number }
  | { type: 'ADD_SIGNATURE'; asset: SignatureAsset }
  | { type: 'REMOVE_SIGNATURE'; signatureId: string }
  | { type: 'WIPE_SIGNATURES' }
  | { type: 'HYDRATE_SIGNATURES'; assets: SignatureAsset[] }
  | { type: 'CLEAR_DOCUMENT' };

function makePageKey(sourceId: SourceId, pageIndex: number): string {
  return `${sourceId}:p${pageIndex}:${crypto.randomUUID().slice(0, 8)}`;
}

function createFieldMap(entries?: Record<string, FieldValue>): Record<string, FieldValue> {
  const map: Record<string, FieldValue> = Object.create(null);
  if (entries) {
    for (const key of Object.keys(entries)) {
      Object.defineProperty(map, key, {
        value: entries[key],
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return map;
}

function setOwnField(
  map: Record<string, FieldValue>,
  key: string,
  value: FieldValue,
): void {
  Object.defineProperty(map, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export function docReducer(state: DocState, action: DocAction): DocState {
  switch (action.type) {
    case 'ADD_SOURCE': {
      const { source } = action;
      const newPages: PageRef[] = Array.from({ length: source.pageCount }, (_, idx) => ({
        key: makePageKey(source.id, idx),
        sourceId: source.id,
        sourcePageIndex: idx,
        extraRotation: 0 as QuarterTurn,
        overlays: [],
      }));

      const initialFields = createFieldMap();
      for (const f of source.fields) {
        setOwnField(initialFields, f.name, f.initialValue);
      }

      return {
        ...state,
        sources: { ...state.sources, [source.id]: source },
        pages: [...state.pages, ...newPages],
        fieldValues: {
          ...state.fieldValues,
          [source.id]: initialFields,
        },
      };
    }

    case 'SET_FIELD_VALUE': {
      const existing = state.fieldValues[action.sourceId];
      if (
        existing &&
        Object.hasOwn(existing, action.fieldName) &&
        existing[action.fieldName] === action.value
      ) {
        return state;
      }
      const nextFields = createFieldMap(existing);
      setOwnField(nextFields, action.fieldName, action.value);
      return {
        ...state,
        fieldValues: {
          ...state.fieldValues,
          [action.sourceId]: nextFields,
        },
      };
    }

    case 'ADD_OVERLAY': {
      return {
        ...state,
        pages: state.pages.map((p) =>
          p.key === action.pageKey
            ? { ...p, overlays: [...p.overlays, action.overlay] }
            : p,
        ),
      };
    }

    case 'UPDATE_OVERLAY': {
      return {
        ...state,
        pages: state.pages.map((p) =>
          p.key === action.pageKey
            ? {
                ...p,
                overlays: p.overlays.map((o) =>
                  o.id === action.overlayId ? action.updater(o) : o,
                ),
              }
            : p,
        ),
      };
    }

    case 'REMOVE_OVERLAY': {
      return {
        ...state,
        pages: state.pages.map((p) =>
          p.key === action.pageKey
            ? { ...p, overlays: p.overlays.filter((o) => o.id !== action.overlayId) }
            : p,
        ),
      };
    }

    case 'ROTATE_PAGE': {
      return {
        ...state,
        pages: state.pages.map((p) =>
          p.key === action.pageKey
            ? { ...p, extraRotation: normalizeQuarterTurn(p.extraRotation + action.delta) }
            : p,
        ),
      };
    }

    case 'DELETE_PAGE': {
      if (state.pages.length <= 1) return state;
      return {
        ...state,
        pages: state.pages.filter((p) => p.key !== action.pageKey),
      };
    }

    case 'REORDER_PAGES': {
      const { fromIndex, toIndex } = action;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.pages.length ||
        toIndex >= state.pages.length
      ) {
        return state;
      }
      const next = [...state.pages];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...state, pages: next };
    }

    case 'ADD_SIGNATURE': {
      return {
        ...state,
        signatures: {
          ...state.signatures,
          [action.asset.id]: action.asset,
        },
      };
    }

    case 'REMOVE_SIGNATURE': {
      if (!Object.hasOwn(state.signatures, action.signatureId)) return state;
      const nextSigs = { ...state.signatures };
      delete nextSigs[action.signatureId];
      return {
        ...state,
        signatures: nextSigs,
      };
    }

    case 'WIPE_SIGNATURES': {
      if (Object.keys(state.signatures).length === 0) return state;
      return {
        ...state,
        signatures: {},
      };
    }

    case 'HYDRATE_SIGNATURES': {
      const nextSigs = { ...state.signatures };
      for (const a of action.assets) {
        nextSigs[a.id] = a;
      }
      return { ...state, signatures: nextSigs };
    }

    case 'CLEAR_DOCUMENT': {
      return createEmptyDocState();
    }
  }
}
