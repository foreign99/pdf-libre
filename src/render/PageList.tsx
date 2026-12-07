import React from 'react';
import type { DocState, SourceId, ToolMode } from '../state/doc-state';
import type { DocumentSession } from '../state/document-session';
import type { RenderDocument } from './pdfjs';
import type { SearchMatch } from './pdf-search';
import { PageCanvas } from './PageCanvas';

interface PageListProps {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  docState: DocState;
  pdfDocs: Record<SourceId, RenderDocument>;
  pngUrls: Record<string, string>;
  matchesByPage: Map<string, SearchMatch[]>;
  activeSearchMatchId: string | null;
  scale: number;
  activeTool: ToolMode;
  activeSignatureId: string | null;
  inkColor: string;
  textSize: number;
  selectedOverlayId: string | null;
  session: Pick<
    DocumentSession,
    'setSelectedOverlayId' | 'setFieldValue' | 'addOverlay' | 'updateOverlay' | 'removeOverlay'
  >;
  onNeedSignature: () => void;
}

export const PageList: React.FC<PageListProps> = ({
  scrollContainerRef,
  docState,
  pdfDocs,
  pngUrls,
  matchesByPage,
  activeSearchMatchId,
  scale,
  activeTool,
  activeSignatureId,
  inkColor,
  textSize,
  selectedOverlayId,
  session,
  onNeedSignature,
}) => (
  // Pointer-only convenience: clicking the empty canvas area deselects the overlay.
  // Keyboard users deselect with Escape (global shortcut), so no key handler is needed here.
  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
  <main
    ref={scrollContainerRef}
    className="flex-1 overflow-auto px-6 py-8 pb-24"
    onClick={(e) => {
      if (e.target === e.currentTarget) session.setSelectedOverlayId(null);
    }}
  >
    {docState.pages.map((pageRef, index) => {
      const src = docState.sources[pageRef.sourceId];
      if (!src) return null;
      return (
        <PageCanvas
          key={pageRef.key}
          pageRef={pageRef}
          pageNumber={index + 1}
          pdfDoc={pdfDocs[pageRef.sourceId]}
          sourceRotation={src.pageRotations[pageRef.sourcePageIndex] ?? 0}
          fields={src.fields}
          fieldValues={docState.fieldValues[pageRef.sourceId] ?? {}}
          signatures={docState.signatures}
          pngUrls={pngUrls}
          searchMatches={matchesByPage.get(pageRef.key)}
          activeSearchMatchId={activeSearchMatchId}
          scale={scale}
          activeTool={activeTool}
          activeSignatureId={activeSignatureId}
          inkColor={inkColor}
          textSize={textSize}
          selectedOverlayId={selectedOverlayId}
          onSelectOverlay={session.setSelectedOverlayId}
          onFieldChange={(fieldName, value) => session.setFieldValue(pageRef.sourceId, fieldName, value)}
          onAddOverlay={(overlay) => session.addOverlay(pageRef.key, overlay)}
          onUpdateOverlay={(overlayId, updater) => session.updateOverlay(pageRef.key, overlayId, updater)}
          onRemoveOverlay={(overlayId) => session.removeOverlay(pageRef.key, overlayId)}
          onNeedSignature={onNeedSignature}
        />
      );
    })}
  </main>
);
