import type { DocState, SourceId } from '../doc-state';
import type { HistoryState } from '../history';

export function collectReferencedSourceIds(history: HistoryState): Set<SourceId> {
  const ids = new Set<SourceId>();
  for (const state of [...history.past, history.present, ...history.future]) {
    for (const page of state.pages) {
      ids.add(page.sourceId);
    }
  }
  return ids;
}

export function deriveDocMetadata(docState: DocState): {
  docTitle: string;
  defaultExportName: string;
} {
  const sourceList = Object.values(docState.sources);
  const docTitle =
    sourceList.length === 0
      ? 'PDF Libre'
      : sourceList.length === 1
        ? sourceList[0].name
        : `${sourceList[0].name} + ${sourceList.length - 1} more`;

  const defaultExportName =
    sourceList.length === 1
      ? `${sourceList[0].name.replace(/\.pdf$/i, '')}-edited.pdf`
      : 'merged-document.pdf';

  return { docTitle, defaultExportName };
}
