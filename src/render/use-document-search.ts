import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { PageRef, SourceId } from '../state/doc-state';
import type { RenderDocument } from './pdfjs';
import {
  extractSearchTextItems,
  findSearchMatches,
  type PageTextRecord,
  type SearchMatch,
  type SearchTextItem,
} from './pdf-search';

/** Publish the text index to React every N newly indexed pages so matches appear while indexing runs. */
const PUBLISH_EVERY_PAGES = 10;

export interface DocumentSearch {
  open: boolean;
  query: string;
  setQuery: (query: string) => void;
  matches: SearchMatch[];
  matchesByPage: Map<string, SearchMatch[]>;
  activeMatch: SearchMatch | null;
  activeMatchIndex: number;
  indexing: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  openBar: () => void;
  closeBar: () => void;
  step: (delta: 1 | -1) => void;
}

export function useDocumentSearch(
  pages: PageRef[],
  pdfDocs: Record<SourceId, RenderDocument>,
): DocumentSearch {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [indexing, setIndexing] = useState(false);
  const [textIndex, setTextIndex] = useState<Map<string, SearchTextItem[]>>(() => new Map());

  const inputRef = useRef<HTMLInputElement>(null);
  const pageTextCacheRef = useRef<Map<string, SearchTextItem[]>>(new Map());

  const openBar = useCallback(() => {
    setOpen(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, []);

  const closeBar = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActiveMatchIndex(0);
  }, []);

  // Reset search state and cached text items when document closes.
  useEffect(() => {
    if (pages.length === 0) {
      pageTextCacheRef.current.clear();
      setTextIndex(new Map());
      setOpen(false);
      setQuery('');
      setActiveMatchIndex(0);
      setIndexing(false);
    }
  }, [pages.length]);

  const pageOrderKey = useMemo(
    () => pages.map((p) => `${p.sourceId}:${p.sourcePageIndex}:${p.key}`).join('|'),
    [pages],
  );

  // Lazily index PDF text content only when the Find bar is open.
  useEffect(() => {
    if (!open || pages.length === 0) return;
    let cancelled = false;
    const cache = pageTextCacheRef.current;

    const missing = pages.filter((page) => {
      const cacheKey = `${page.sourceId}:${page.sourcePageIndex}`;
      return !cache.has(cacheKey) && Boolean(pdfDocs[page.sourceId]);
    });
    if (missing.length === 0) return;

    setIndexing(true);
    (async () => {
      const seen = new Set<string>();
      let sincePublish = 0;
      for (const page of missing) {
        if (cancelled) return;
        const cacheKey = `${page.sourceId}:${page.sourcePageIndex}`;
        if (seen.has(cacheKey)) continue;
        seen.add(cacheKey);
        const pdfDoc = pdfDocs[page.sourceId];
        if (!pdfDoc) continue;
        try {
          const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
          if (cancelled) return;
          const content = await pdfPage.getTextContent();
          if (cancelled) return;
          cache.set(cacheKey, extractSearchTextItems(content.items));
        } catch {
          cache.set(cacheKey, []);
        }
        sincePublish += 1;
        if (sincePublish >= PUBLISH_EVERY_PAGES) {
          sincePublish = 0;
          setTextIndex(new Map(cache));
        }
      }
      if (!cancelled) {
        setIndexing(false);
        setTextIndex(new Map(cache));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, pageOrderKey, pdfDocs, pages]);

  const matches = useMemo<SearchMatch[]>(() => {
    if (!open || !query.trim()) return [];
    const records: PageTextRecord[] = pages.map((page, pageIndex) => ({
      pageKey: page.key,
      pageIndex,
      items: textIndex.get(`${page.sourceId}:${page.sourcePageIndex}`) ?? [],
    }));
    return findSearchMatches(records, query);
  }, [open, query, pages, textIndex]);

  const matchesByPage = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const match of matches) {
      const list = map.get(match.pageKey);
      if (list) list.push(match);
      else map.set(match.pageKey, [match]);
    }
    return map;
  }, [matches]);

  // Only a new query restarts at match 1; matches growing while indexing must not move the user.
  useEffect(() => {
    setActiveMatchIndex(0);
  }, [query]);

  const activeMatch = matches.length > 0 ? matches[activeMatchIndex % matches.length] : null;

  const activeMatchId = activeMatch?.id ?? null;
  const activeMatchPageKey = activeMatch?.pageKey ?? null;
  useEffect(() => {
    if (activeMatchId === null || activeMatchPageKey === null) return;
    requestAnimationFrame(() => {
      const activeEl = document.querySelector('[data-active-search-match="true"]');
      if (activeEl instanceof HTMLElement) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        document
          .getElementById(`page-${activeMatchPageKey}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }, [activeMatchId, activeMatchPageKey]);

  const step = useCallback(
    (delta: 1 | -1) => {
      if (matches.length === 0) return;
      setActiveMatchIndex((prev) => (prev + delta + matches.length) % matches.length);
    },
    [matches.length],
  );

  return {
    open,
    query,
    setQuery,
    matches,
    matchesByPage,
    activeMatch,
    activeMatchIndex,
    indexing,
    inputRef,
    openBar,
    closeBar,
    step,
  };
}
