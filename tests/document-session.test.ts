import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  asSourceId,
  type QuarterTurn,
  type SignatureAsset,
  type Source,
} from '../src/state/doc-state';
import {
  createDocumentSession,
  type RenderProxyLike,
  type SessionPdfEngine,
  type SignatureVaultAdapter,
} from '../src/state/document-session';
import { isValidSignatureAsset } from '../src/state/signature-store';
import type { InspectResult } from '../src/compile/inspect';
import type { SanitizedImage } from '../src/media/image-sanitizer';
import type { ExportPipeline, ExportResult } from '../src/export/export-pipeline';

interface FakeProxy extends RenderProxyLike {
  id: string;
  destroyed: boolean;
  destroy: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

function makeFakeProxy(id: string): FakeProxy {
  const proxy: FakeProxy = {
    id,
    destroyed: false,
    destroy: vi.fn(async () => {
      proxy.destroyed = true;
    }),
  };
  return proxy;
}

function makeSource(name: string, pageCount = 1, id?: string): Source {
  return {
    id: asSourceId(id ?? `src_${name.replace(/[^a-z0-9]/gi, '_')}_${Math.random().toString(36).slice(2, 6)}`),
    name,
    bytes: new Uint8Array([37, 80, 68, 70]), // %PDF
    password: '',
    pageCount,
    pageRotations: Array<QuarterTurn>(pageCount).fill(0),
    fields: [],
    hasXfa: false,
    isDynamicXfa: false,
  };
}

function makeFile(name: string, type: string, bytes: Uint8Array = new Uint8Array([1, 2, 3])): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], name, { type });
}

function makeTextSig(id: string, text = 'Jane Doe'): SignatureAsset {
  return {
    id,
    label: text,
    kind: 'text',
    text,
    color: '#111111',
    createdAt: 1_700_000_000_000,
  };
}

function makePngSig(id: string): SignatureAsset {
  return {
    id,
    label: 'Drawn signature',
    kind: 'png',
    bytes: new Uint8Array([137, 80, 78, 71]),
    width: 180,
    height: 60,
    createdAt: 1_700_000_000_001,
  };
}

function makeInMemoryVault(initial: SignatureAsset[] = []) {
  const store = new Map<string, SignatureAsset>(initial.map((a) => [a.id, a]));
  const vault: SignatureVaultAdapter = {
    load: vi.fn(async () => Array.from(store.values())),
    save: vi.fn(async (asset: SignatureAsset) => {
      store.set(asset.id, asset);
    }),
    remove: vi.fn(async (id: string) => {
      store.delete(id);
    }),
    wipeAll: vi.fn(async () => {
      store.clear();
    }),
  };
  return { store, vault };
}

function makeMockEngine(overrides: Partial<SessionPdfEngine> = {}): SessionPdfEngine {
  return {
    inspectPdf: vi.fn(async (name: string): Promise<InspectResult> => ({
      ok: true,
      source: makeSource(name, 1),
    })),
    buildPdfFromImages: vi.fn(async () => new Uint8Array([37, 80, 68, 70, 45])),
    createSamplePdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70, 33])),
    ...overrides,
  };
}

describe('DocumentSession', () => {
  it('accumulates unsupported-file errors across multi-file drops while still loading valid PDFs', async () => {
    const proxies: FakeProxy[] = [];
    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => {
        const p = makeFakeProxy(`proxy-${proxies.length + 1}`);
        proxies.push(p);
        return p;
      }),
      signatureVault: makeInMemoryVault().vault,
    });

    const badSvg = makeFile('xss.svg', 'image/svg+xml');
    const goodPdf = makeFile('good.pdf', 'application/pdf');

    const result = await session.ingestFiles([badSvg, goodPdf]);
    const snap = session.getSnapshot();

    expect(result.loadedCount).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(snap.docState.pages).toHaveLength(1);
    expect(snap.docTitle).toBe('good.pdf');
    expect(snap.defaultExportName).toBe('good-edited.pdf');
    expect(snap.loadError).toContain('xss.svg');
    expect(snap.loadError).toContain('SVG is blocked');
  });

  it('queues encrypted PDFs FIFO without clobbering pendingEncrypted when plain PDFs load', async () => {
    const engine = makeMockEngine({
      inspectPdf: vi.fn(async (name: string, _bytes: Uint8Array, password = ''): Promise<InspectResult> => {
        if (name === 'enc1.pdf') {
          if (password === 'pass1') return { ok: true, source: makeSource(name, 1, 'src_enc1') };
          return {
            ok: false,
            needsPassword: true,
            error: password ? 'Incorrect password.' : 'Password required.',
          };
        }
        if (name === 'enc2.pdf') {
          if (password === 'pass2') return { ok: true, source: makeSource(name, 1, 'src_enc2') };
          return {
            ok: false,
            needsPassword: true,
            error: password ? 'Incorrect password.' : 'Password required.',
          };
        }
        return { ok: true, source: makeSource(name, 1, 'src_plain') };
      }),
    });

    const session = createDocumentSession<FakeProxy>({
      engine,
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: makeInMemoryVault().vault,
    });

    // Drop [enc1.pdf, plain.pdf, enc2.pdf]
    const res = await session.ingestFiles([
      makeFile('enc1.pdf', 'application/pdf'),
      makeFile('plain.pdf', 'application/pdf'),
      makeFile('enc2.pdf', 'application/pdf'),
    ]);

    expect(res.loadedCount).toBe(1);
    expect(res.queuedEncrypted).toBe(2);
    expect(session.getSnapshot().docState.pages).toHaveLength(1);
    expect(session.getSnapshot().pendingEncrypted?.name).toBe('enc1.pdf');
    expect(session.getSnapshot().encryptedQueueLength).toBe(2);

    // Wrong password keeps enc1.pdf at head with error
    expect(await session.submitPassword('wrong')).toBe(false);
    expect(session.getSnapshot().pendingEncrypted?.name).toBe('enc1.pdf');
    expect(session.getSnapshot().pendingEncrypted?.error).toBe('Incorrect password.');

    // Correct password unlocks enc1.pdf and advances FIFO to enc2.pdf
    expect(await session.submitPassword('pass1')).toBe(true);
    expect(session.getSnapshot().docState.pages).toHaveLength(2);
    expect(session.getSnapshot().pendingEncrypted?.name).toBe('enc2.pdf');
    expect(session.getSnapshot().encryptedQueueLength).toBe(1);

    // Correct password unlocks enc2.pdf and empties queue
    expect(await session.submitPassword('pass2')).toBe(true);
    expect(session.getSnapshot().docState.pages).toHaveLength(3);
    expect(session.getSnapshot().pendingEncrypted).toBeNull();
    expect(session.getSnapshot().encryptedQueueLength).toBe(0);
  });

  it('converts dropped images via buildPdfFromImages without ever calling inspectPdf', async () => {
    const inspectPdf = vi.fn();
    const buildPdfFromImages = vi.fn(async () => new Uint8Array([37, 80, 68, 70]));
    const sanitizeImage = vi.fn(
      async (): Promise<SanitizedImage> => ({
        bytes: new Uint8Array([1, 2, 3, 4]),
        kind: 'png',
        width: 800,
        height: 600,
      }),
    );
    const openRenderProxy = vi.fn(async () => makeFakeProxy('img-proxy'));

    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine({ inspectPdf, buildPdfFromImages }),
      openRenderProxy,
      sanitizeImage,
      signatureVault: makeInMemoryVault().vault,
    });

    const result = await session.ingestFiles([
      makeFile('scan-1.png', 'image/png'),
      makeFile('scan-2.jpg', 'image/jpeg'),
    ]);

    expect(result.loadedCount).toBe(1);
    expect(sanitizeImage).toHaveBeenCalledTimes(2);
    expect(buildPdfFromImages).toHaveBeenCalledTimes(1);
    expect(inspectPdf).not.toHaveBeenCalled();
    expect(openRenderProxy).toHaveBeenCalledTimes(1);

    const snap = session.getSnapshot();
    expect(snap.docState.pages).toHaveLength(2);
    const src = Object.values(snap.docState.sources)[0];
    expect(src.name).toBe('images-to-pdf.pdf');
    expect(src.pageCount).toBe(2);
    expect(src.pageRotations).toEqual([0, 0]);
    expect(src.fields).toEqual([]);
    expect(src.hasXfa).toBe(false);
    expect(src.isDynamicXfa).toBe(false);
  });

  it('destroys orphaned PDFDocumentProxy when redo branch is dropped and destroys all on dispose', async () => {
    const proxyA = makeFakeProxy('A');
    const proxyB = makeFakeProxy('B');
    const proxyQueue = [proxyA, proxyB];

    const engine = makeMockEngine({
      inspectPdf: vi.fn(async (name: string): Promise<InspectResult> => ({
        ok: true,
        source: makeSource(name, 1, name === 'a.pdf' ? 'src_A' : 'src_B'),
      })),
    });

    const session = createDocumentSession<FakeProxy>({
      engine,
      openRenderProxy: vi.fn(async () => proxyQueue.shift()!),
      signatureVault: makeInMemoryVault().vault,
    });

    await session.ingestFiles([makeFile('a.pdf', 'application/pdf')]);
    await session.ingestFiles([makeFile('b.pdf', 'application/pdf')]);

    expect(Object.keys(session.getSnapshot().pdfDocs)).toEqual(['src_A', 'src_B']);
    expect(session.getSnapshot().docTitle).toBe('a.pdf + 1 more');
    expect(session.getSnapshot().defaultExportName).toBe('merged-document.pdf');

    // Undo keeps proxyB alive while B is still reachable in future (redo stack)
    session.undo();
    expect(session.getSnapshot().docState.pages).toHaveLength(1);
    expect(proxyB.destroy).not.toHaveBeenCalled();
    expect(session.getSnapshot().canRedo).toBe(true);

    // Making a new edit drops future -> src_B is now unreachable -> proxyB destroyed!
    const pageAKey = session.getSnapshot().docState.pages[0].key;
    session.rotatePage(pageAKey, 90);

    expect(session.getSnapshot().canRedo).toBe(false);
    expect(proxyB.destroy).toHaveBeenCalledTimes(1);
    expect(proxyB.destroyed).toBe(true);
    expect(proxyA.destroy).not.toHaveBeenCalled();
    expect(Object.keys(session.getSnapshot().pdfDocs)).toEqual(['src_A']);

    // dispose() destroys all remaining proxies
    session.dispose();
    expect(proxyA.destroy).toHaveBeenCalledTimes(1);
    expect(proxyA.destroyed).toBe(true);
  });

  it('preserves device-saved signatures across closeDocument while scrubbing RAM-only ones, and wipeSavedSignatures scrubs all history + vault', async () => {
    const preSaved = makeTextSig('sig_saved_init', 'Initial Saved');
    const { store, vault } = makeInMemoryVault([preSaved]);

    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: vault,
    });

    await session.init();
    await session.ingestFiles([makeFile('doc1.pdf', 'application/pdf')]);

    const ramSig = makeTextSig('sig_ram', 'Session Only');
    const newSavedSig = makePngSig('sig_saved_new');

    await session.saveSignature(ramSig, false);
    await session.saveSignature(newSavedSig, true);

    expect(Object.keys(session.getSnapshot().docState.signatures).sort()).toEqual([
      'sig_ram',
      'sig_saved_init',
      'sig_saved_new',
    ]);

    // closeDocument clears document & RAM-only sig, preserves device-saved sigs
    session.closeDocument();
    const afterClose = session.getSnapshot();
    expect(afterClose.docState.pages).toHaveLength(0);
    expect(Object.keys(afterClose.docState.signatures).sort()).toEqual([
      'sig_saved_init',
      'sig_saved_new',
    ]);
    expect(afterClose.activeTool).toBe('select');

    // Open a second PDF -> device-saved signatures are still ready!
    await session.ingestFiles([makeFile('doc2.pdf', 'application/pdf')]);
    await session.saveSignature(makeTextSig('sig_ram_2', 'Temp'), false);
    expect(session.getSnapshot().activeTool).toBe('signature');

    // wipeSavedSignatures scrubs across undo/redo history + wipes IndexedDB vault + resets tool
    const wipeResult = await session.wipeSavedSignatures();
    expect(wipeResult.ok).toBe(true);
    expect(vault.wipeAll).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
    expect(Object.keys(session.getSnapshot().docState.signatures)).toHaveLength(0);
    expect(session.getSnapshot().activeSignatureId).toBeNull();
    expect(session.getSnapshot().activeTool).toBe('select');

    // Undo cannot resurrect wiped signatures
    session.undo();
    expect(Object.keys(session.getSnapshot().docState.signatures)).toHaveLength(0);
  });

  it('reports honest error feedback when signatureVault.save fails instead of falsely claiming saved', async () => {
    const { vault } = makeInMemoryVault();
    vault.save = vi.fn(async () => {
      throw new Error('QuotaExceededError');
    });

    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: vault,
    });

    const sig = makeTextSig('sig_fail', 'Alice');
    const result = await session.saveSignature(sig, true);

    expect(result.ok).toBe(false);
    expect(result.persisted).toBe(false);
    expect(result.error).toContain('QuotaExceededError');

    const topToast = session.getSnapshot().toasts[0];
    expect(topToast.tone).toBe('warning');
    expect(topToast.detail).not.toContain('Saved locally');
    expect(topToast.detail).toContain('Could not save');

    // Because persistence failed, closeDocument treats it honestly as RAM-only
    session.closeDocument();
    expect(Object.keys(session.getSnapshot().docState.signatures)).toHaveLength(0);
  });

  it('prunes selectedPageKeys and selectedOverlayId on page deletion and undo/redo', async () => {
    const engine = makeMockEngine({
      inspectPdf: vi.fn(async (name: string): Promise<InspectResult> => ({
        ok: true,
        source: makeSource(name, 2, 'src_2pg'),
      })),
    });

    const session = createDocumentSession<FakeProxy>({
      engine,
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: makeInMemoryVault().vault,
    });

    await session.ingestFiles([makeFile('two.pdf', 'application/pdf')]);
    const [page1, page2] = session.getSnapshot().docState.pages;

    session.togglePageSelection(page1.key);
    session.togglePageSelection(page2.key);
    expect(session.getSnapshot().selectedPageKeys.has(page2.key)).toBe(true);

    session.addOverlay(page1.key, {
      id: 'ov_1',
      kind: 'text',
      at: { x: 20, y: 20 },
      rotation: 0,
      text: 'Hello',
      size: 12,
      color: '#111111',
    });
    session.setSelectedOverlayId('ov_1');
    expect(session.getSnapshot().selectedOverlayId).toBe('ov_1');

    // Undoing ADD_OVERLAY prunes selectedOverlayId automatically
    session.undo();
    expect(session.getSnapshot().selectedOverlayId).toBeNull();

    // Redo restores overlay, then deleting page2 prunes page2 from selectedPageKeys
    session.redo();
    session.deletePage(page2.key);
    expect(session.getSnapshot().selectedPageKeys.has(page2.key)).toBe(false);
    expect(session.getSnapshot().selectedPageKeys.has(page1.key)).toBe(true);
  });

  it('loads sample PDF via engine.createSamplePdf and runs export via injected pipeline', async () => {
    const engine = makeMockEngine();
    const downloadFile = vi.fn();
    const exportPipeline: ExportPipeline = {
      run: vi.fn(async (): Promise<ExportResult> => ({
        bytes: new Uint8Array([1, 2, 3]),
        filename: 'makerspace-waiver-sample-edited.pdf',
        mimeType: 'application/pdf',
        baselineBytes: 100,
        savedPercent: 0,
        toastMessage: { title: 'PDF exported', detail: 'makerspace-waiver-sample-edited.pdf · 3 B' },
      })),
    };

    const session = createDocumentSession<FakeProxy>({
      engine,
      openRenderProxy: vi.fn(async () => makeFakeProxy('sample')),
      signatureVault: makeInMemoryVault().vault,
      exportPipeline,
      downloadFile,
    });

    expect(await session.loadSample()).toBe(true);
    expect(engine.createSamplePdf).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().docTitle).toBe('makerspace-waiver-sample.pdf');

    const ok = await session.runExport({
      format: 'pdf',
      filename: 'makerspace-waiver-sample-edited.pdf',
      compression: 'standard',
      opts: { keepFillable: true, stripMetadata: true },
    });
    expect(ok).toBe(true);
    expect(downloadFile).toHaveBeenCalledWith(
      new Uint8Array([1, 2, 3]),
      'makerspace-waiver-sample-edited.pdf',
      'application/pdf',
    );
    expect(session.getSnapshot().exportStatus).toBe('done');
    session.dispose();
  });

  it('guards submitPassword against cancel mid-unlock and double-submit without clobbering queued PDFs', async () => {
    let resolveEnc1!: (res: InspectResult) => void;
    const enc1Promise = new Promise<InspectResult>((resolve) => {
      resolveEnc1 = resolve;
    });
    let inspectCallCount = 0;

    const engine = makeMockEngine({
      inspectPdf: vi.fn(async (name: string, _bytes: Uint8Array, password = ''): Promise<InspectResult> => {
        if (!password) {
          return { ok: false, needsPassword: true, error: 'Password required.' };
        }
        inspectCallCount += 1;
        if (name === 'enc1.pdf') return enc1Promise;
        return { ok: true, source: makeSource(name, 1, 'src_enc2') };
      }),
    });

    const openedProxies: FakeProxy[] = [];
    const session = createDocumentSession<FakeProxy>({
      engine,
      openRenderProxy: vi.fn(async () => {
        const p = makeFakeProxy(`p${openedProxies.length + 1}`);
        openedProxies.push(p);
        return p;
      }),
      signatureVault: makeInMemoryVault().vault,
    });

    await session.ingestFiles([
      makeFile('enc1.pdf', 'application/pdf'),
      makeFile('enc2.pdf', 'application/pdf'),
    ]);
    expect(session.getSnapshot().pendingEncrypted?.name).toBe('enc1.pdf');

    // Start unlock for enc1 and double-submit immediately — second call must be rejected
    const firstUnlock = session.submitPassword('pw1');
    const duplicateUnlock = await session.submitPassword('pw1');
    expect(duplicateUnlock).toBe(false);
    expect(inspectCallCount).toBe(1);

    // Cancel enc1 while unlock is still in-flight -> queue advances to enc2
    session.cancelEncrypted();
    expect(session.getSnapshot().pendingEncrypted?.name).toBe('enc2.pdf');

    // Now enc1's inspect resolves: must NOT attach enc1 and must NOT drop enc2
    resolveEnc1({ ok: true, source: makeSource('enc1.pdf', 1, 'src_enc1') });
    expect(await firstUnlock).toBe(false);
    expect(session.getSnapshot().docState.pages).toHaveLength(0);
    expect(session.getSnapshot().pendingEncrypted?.name).toBe('enc2.pdf');
    expect(openedProxies).toHaveLength(0);

    // Now enc2 unlocks cleanly
    expect(await session.submitPassword('pw2')).toBe(true);
    expect(session.getSnapshot().docState.pages).toHaveLength(1);
    expect(session.getSnapshot().pendingEncrypted).toBeNull();
  });

  it('prevents deleted or wiped signatures from resurrecting when saveSignature is in-flight', async () => {
    let releaseSave1!: () => void;
    let releaseSave2!: () => void;
    const save1Gate = new Promise<void>((r) => {
      releaseSave1 = r;
    });
    const save2Gate = new Promise<void>((r) => {
      releaseSave2 = r;
    });

    const { store, vault } = makeInMemoryVault();
    vault.save = vi.fn(async (asset: SignatureAsset) => {
      if (asset.id === 'sig_race_del') await save1Gate;
      if (asset.id === 'sig_race_wipe') await save2Gate;
      store.set(asset.id, asset);
    });

    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: vault,
    });

    // Race 1: deleteSignature while saveSignature is in-flight
    const saveDelPromise = session.saveSignature(makeTextSig('sig_race_del', 'Del Me'), true);
    const delPromise = session.deleteSignature('sig_race_del');
    releaseSave1();

    const [saveDelRes, delRes] = await Promise.all([saveDelPromise, delPromise]);
    expect(saveDelRes.persisted).toBe(false);
    expect(delRes.ok).toBe(true);
    expect(vault.remove).toHaveBeenCalledWith('sig_race_del');
    expect(store.has('sig_race_del')).toBe(false);
    expect(
      session.getSnapshot().toasts.some((t) => t.detail === 'Saved locally on this device'),
    ).toBe(false);

    // Race 2: wipeSavedSignatures while saveSignature is in-flight
    const saveWipePromise = session.saveSignature(makeTextSig('sig_race_wipe', 'Wipe Me'), true);
    const wipePromise = session.wipeSavedSignatures();
    releaseSave2();

    const [saveWipeRes, wipeRes] = await Promise.all([saveWipePromise, wipePromise]);
    expect(saveWipeRes.persisted).toBe(false);
    expect(wipeRes.ok).toBe(true);
    expect(vault.wipeAll).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
    expect(Object.keys(session.getSnapshot().docState.signatures)).toHaveLength(0);
    expect(
      session.getSnapshot().toasts.some((t) => t.detail === 'Saved locally on this device'),
    ).toBe(false);
  });

  it('aborts in-flight runExport on closeDocument and rejects overlapping runExport calls', async () => {
    let resolveExport!: (res: ExportResult) => void;
    const exportPromise = new Promise<ExportResult>((resolve) => {
      resolveExport = resolve;
    });
    const downloadFile = vi.fn();
    const runSpy = vi.fn(() => exportPromise);

    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: makeInMemoryVault().vault,
      exportPipeline: { run: runSpy },
      downloadFile,
    });

    await session.ingestFiles([makeFile('doc.pdf', 'application/pdf')]);

    const req = {
      format: 'pdf' as const,
      filename: 'doc-edited.pdf',
      compression: 'standard' as const,
      opts: { keepFillable: true, stripMetadata: true },
    };

    const firstExport = session.runExport(req);
    // Overlapping export call is rejected immediately
    expect(await session.runExport(req)).toBe(false);
    expect(runSpy).toHaveBeenCalledTimes(1);

    // Close document while export is in-flight
    session.closeDocument();
    expect(session.getSnapshot().exportStatus).toBe('idle');
    expect(session.getSnapshot().exportError).toBeNull();

    // Resolving the stale export must NOT trigger downloadFile or emit a success toast
    resolveExport({
      bytes: new Uint8Array([1, 2, 3]),
      filename: 'doc-edited.pdf',
      mimeType: 'application/pdf',
      baselineBytes: 100,
      savedPercent: 0,
      toastMessage: { title: 'PDF exported', detail: 'doc-edited.pdf · 3 B' },
    });

    expect(await firstExport).toBe(false);
    expect(downloadFile).not.toHaveBeenCalled();
    expect(session.getSnapshot().exportStatus).toBe('idle');
    expect(session.getSnapshot().toasts[0]?.title).toBe('Document closed');
  });
});

describe('isValidSignatureAsset', () => {
  it('accepts valid text and png signature assets', () => {
    expect(isValidSignatureAsset(makeTextSig('sig_ok'))).toBe(true);
    expect(isValidSignatureAsset(makePngSig('sig_png'))).toBe(true);
  });

  it('rejects malformed, oversized, zero-dimension, and prototype-polluted records', () => {
    expect(isValidSignatureAsset(null)).toBe(false);
    expect(isValidSignatureAsset('sig')).toBe(false);
    expect(isValidSignatureAsset([])).toBe(false);
    expect(isValidSignatureAsset({ ...makeTextSig(''), id: '' })).toBe(false);
    expect(isValidSignatureAsset({ ...makeTextSig('__proto__') })).toBe(false);
    expect(isValidSignatureAsset({ ...makeTextSig('constructor') })).toBe(false);
    expect(isValidSignatureAsset({ ...makeTextSig('prototype') })).toBe(false);

    // Prototype-polluted JSON payload carrying own __proto__ key
    const polluted = JSON.parse(
      '{"__proto__":{"isAdmin":true},"id":"sig_1","label":"x","kind":"text","text":"Hi","color":"#000","createdAt":1}',
    );
    expect(isValidSignatureAsset(polluted)).toBe(false);

    // Oversized (> 5 MB) PNG signature
    expect(
      isValidSignatureAsset({
        ...makePngSig('sig_big'),
        bytes: new Uint8Array(5 * 1024 * 1024 + 1),
      }),
    ).toBe(false);

    // Empty bytes or invalid dimensions
    expect(
      isValidSignatureAsset({ ...makePngSig('sig_empty'), bytes: new Uint8Array(0) }),
    ).toBe(false);
    expect(isValidSignatureAsset({ ...makePngSig('sig_zero_w'), width: 0 })).toBe(false);
    expect(isValidSignatureAsset({ ...makePngSig('sig_nan'), height: Number.NaN })).toBe(false);
    expect(isValidSignatureAsset({ ...makeTextSig('sig_inf'), createdAt: Infinity })).toBe(false);
    expect(isValidSignatureAsset({ ...makeTextSig('sig_bad_kind'), kind: 'svg' })).toBe(false);
  });
});

const MB = 1024 * 1024;

interface FakeBigFile {
  file: File;
  arrayBuffer: ReturnType<typeof vi.fn<() => Promise<ArrayBuffer>>>;
}

/** File-like object that reports a size without allocating it; counts byte reads. */
function makeSizedFile(name: string, sizeBytes: number, type = 'application/pdf'): FakeBigFile {
  const arrayBuffer = vi.fn(async () => new Uint8Array([37, 80, 68, 70]).buffer);
  const file = { name, type, size: sizeBytes, arrayBuffer } as unknown as File;
  return { file, arrayBuffer };
}

function makeLimitSession(engine = makeMockEngine()) {
  return createDocumentSession<FakeProxy>({
    engine,
    openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
    signatureVault: makeInMemoryVault().vault,
  });
}

describe('DocumentSession file size ceiling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects an over-limit file without reading its bytes', async () => {
    const engine = makeMockEngine();
    const session = makeLimitSession(engine);
    const big = makeSizedFile('huge.pdf', 501 * MB);

    const result = await session.ingestFiles([big.file]);

    expect(big.arrayBuffer).not.toHaveBeenCalled();
    expect(engine.inspectPdf).not.toHaveBeenCalled();
    expect(result.loadedCount).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('huge.pdf');
    expect(result.errors[0]).toContain('500 MB');
    expect(session.getSnapshot().loadError).toContain('huge.pdf');
    expect(session.getSnapshot().docState.pages).toHaveLength(0);
  });

  it('still loads a file under the limit', async () => {
    const session = makeLimitSession();
    const ok = makeSizedFile('fine.pdf', 120 * MB);

    const result = await session.ingestFiles([ok.file]);

    expect(ok.arrayBuffer).toHaveBeenCalledTimes(1);
    expect(result.loadedCount).toBe(1);
    expect(result.errors).toEqual([]);
    expect(session.getSnapshot().docState.pages).toHaveLength(1);
    expect(session.getSnapshot().warningBanner).toBeNull();
  });

  it('applies the limit to the running total of one drop', async () => {
    const session = makeLimitSession();
    const first = makeSizedFile('a.pdf', 300 * MB);
    const second = makeSizedFile('b.pdf', 300 * MB);

    const result = await session.ingestFiles([first.file, second.file]);

    expect(first.arrayBuffer).toHaveBeenCalledTimes(1);
    expect(second.arrayBuffer).not.toHaveBeenCalled();
    expect(result.loadedCount).toBe(1);
    expect(result.errors[0]).toContain('b.pdf');
    expect(result.errors[0]).toContain('total limit');
  });

  it('counts already-open sources toward the total', async () => {
    vi.stubGlobal('navigator', { deviceMemory: 4 });
    const heavySource = { ...makeSource('open.pdf', 1), bytes: new Uint8Array(120 * MB) };
    const engine = makeMockEngine({
      inspectPdf: vi.fn(async (): Promise<InspectResult> => ({ ok: true, source: heavySource })),
    });
    const session = makeLimitSession(engine);

    expect((await session.ingestFiles([makeSizedFile('open.pdf', 10 * MB).file])).loadedCount).toBe(1);
    const next = makeSizedFile('more.pdf', 100 * MB);
    const result = await session.ingestFiles([next.file]);

    expect(next.arrayBuffer).not.toHaveBeenCalled();
    expect(result.loadedCount).toBe(0);
    expect(result.errors[0]).toContain('total limit');
  });

  it('still counts a source removed by undo while the redo stack holds it', async () => {
    vi.stubGlobal('navigator', { deviceMemory: 4 });
    const engine = makeMockEngine({
      inspectPdf: vi.fn(async (name: string): Promise<InspectResult> => ({
        ok: true,
        source: { ...makeSource(name, 1), bytes: new Uint8Array(60 * MB) },
      })),
    });
    const session = makeLimitSession(engine);

    expect((await session.ingestFiles([makeSizedFile('a.pdf', 10 * MB).file])).loadedCount).toBe(1);
    expect((await session.ingestFiles([makeSizedFile('b.pdf', 10 * MB).file])).loadedCount).toBe(1);
    session.undo();
    expect(session.getSnapshot().docState.pages).toHaveLength(1);

    const next = makeSizedFile('b.pdf', 100 * MB);
    const result = await session.ingestFiles([next.file]);

    expect(next.arrayBuffer).not.toHaveBeenCalled();
    expect(result.errors[0]).toContain('Close the document');
  });

  it('lowers the limit to 200 MB when deviceMemory is 4 GB or less', async () => {
    vi.stubGlobal('navigator', { deviceMemory: 4 });
    const session = makeLimitSession();
    const big = makeSizedFile('mid.pdf', 250 * MB);

    const result = await session.ingestFiles([big.file]);

    expect(big.arrayBuffer).not.toHaveBeenCalled();
    expect(result.errors[0]).toContain('200 MB');
  });

  it('keeps the 500 MB limit when deviceMemory is above 4 GB', async () => {
    vi.stubGlobal('navigator', { deviceMemory: 8 });
    const session = makeLimitSession();
    const mid = makeSizedFile('mid.pdf', 250 * MB);

    const result = await session.ingestFiles([mid.file]);

    expect(mid.arrayBuffer).toHaveBeenCalledTimes(1);
    expect(result.loadedCount).toBe(1);
  });
});

describe('DocumentSession export progress and cancel', () => {
  const req = {
    format: 'pdf' as const,
    filename: 'doc-edited.pdf',
    compression: 'balanced' as const,
    opts: { keepFillable: false, stripMetadata: true },
  };
  const okResult: ExportResult = {
    bytes: new Uint8Array([1, 2, 3]),
    filename: 'doc-edited.pdf',
    mimeType: 'application/pdf',
    baselineBytes: 100,
    savedPercent: 0,
    toastMessage: { title: 'PDF exported', detail: 'doc-edited.pdf · 3 B' },
  };

  async function setup(run: ExportPipeline['run']) {
    const downloadFile = vi.fn();
    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: makeInMemoryVault().vault,
      exportPipeline: { run },
      downloadFile,
    });
    await session.ingestFiles([makeFile('doc.pdf', 'application/pdf')]);
    return { session, downloadFile };
  }

  it('publishes pipeline progress in the snapshot and clears it when done', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { session } = await setup(async (_state, _req, options) => {
      options?.onProgress?.({ phase: 'render', done: 3, total: 10 });
      await gate;
      return okResult;
    });

    const pending = session.runExport(req);
    expect(session.getSnapshot().exportProgress).toEqual({ phase: 'render', done: 3, total: 10 });
    release();
    expect(await pending).toBe(true);
    expect(session.getSnapshot().exportProgress).toBeNull();
  });

  it('cancelExport stops cleanly: no error, no download, neutral toast, late result discarded', async () => {
    let resolveRun!: (res: ExportResult) => void;
    let seenSignal: AbortSignal | undefined;
    const { session, downloadFile } = await setup((_state, _req, options) => {
      seenSignal = options?.signal;
      return new Promise<ExportResult>((resolve) => {
        resolveRun = resolve;
      });
    });

    const pending = session.runExport(req);
    expect(session.getSnapshot().exporting).toBe(true);

    session.cancelExport();
    const snap = session.getSnapshot();
    expect(seenSignal?.aborted).toBe(true);
    expect(snap.exporting).toBe(false);
    expect(snap.exportStatus).toBe('idle');
    expect(snap.exportError).toBeNull();
    expect(snap.exportProgress).toBeNull();
    expect(snap.toasts[0]).toMatchObject({ title: 'Export cancelled', tone: 'neutral' });

    resolveRun(okResult);
    expect(await pending).toBe(false);
    expect(downloadFile).not.toHaveBeenCalled();
    expect(session.getSnapshot().exportStatus).toBe('idle');
    expect(session.getSnapshot().toasts.some((t) => t.tone === 'success')).toBe(false);
  });

  it('treats an AbortError rejection after cancel as a cancel, not a failure', async () => {
    const { session, downloadFile } = await setup(
      (_state, _req, options) =>
        new Promise<ExportResult>((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Export cancelled', 'AbortError')),
          );
        }),
    );

    const pending = session.runExport(req);
    session.cancelExport();

    expect(await pending).toBe(false);
    expect(session.getSnapshot().exportError).toBeNull();
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it('allows a new export after cancel and ignores the old run finishing later', async () => {
    const resolvers: Array<(res: ExportResult) => void> = [];
    const { session, downloadFile } = await setup(
      () =>
        new Promise<ExportResult>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const first = session.runExport(req);
    session.cancelExport();
    const second = session.runExport(req);
    expect(session.getSnapshot().exporting).toBe(true);

    resolvers[0](okResult);
    expect(await first).toBe(false);
    expect(session.getSnapshot().exporting).toBe(true);

    resolvers[1](okResult);
    expect(await second).toBe(true);
    expect(downloadFile).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().exporting).toBe(false);
  });

  it('cancelExport is a no-op when nothing is running', async () => {
    const { session } = await setup(async () => okResult);
    const before = session.getSnapshot();
    session.cancelExport();
    expect(session.getSnapshot()).toBe(before);
  });

  it('closeDocument and dispose abort the in-flight export', async () => {
    const signals: AbortSignal[] = [];
    const never = (_s: unknown, _r: unknown, options?: { signal?: AbortSignal }) => {
      if (options?.signal) signals.push(options.signal);
      return new Promise<ExportResult>(() => {});
    };
    const first = await setup(never);
    void first.session.runExport(req);
    first.session.closeDocument();
    expect(signals[0].aborted).toBe(true);
    expect(first.session.getSnapshot().exporting).toBe(false);

    const second = await setup(never);
    void second.session.runExport(req);
    second.session.dispose();
    expect(signals[1].aborted).toBe(true);
  });
});

describe('DocumentSession cancel then retry', () => {
  const req = {
    format: 'pdf' as const,
    filename: 'doc-edited.pdf',
    compression: 'balanced' as const,
    opts: { keepFillable: false, stripMetadata: true },
  };
  const okResult: ExportResult = {
    bytes: new Uint8Array([1, 2, 3]),
    filename: 'doc-edited.pdf',
    mimeType: 'application/pdf',
    baselineBytes: 100,
    savedPercent: 0,
    toastMessage: { title: 'PDF exported', detail: 'doc-edited.pdf · 3 B' },
  };

  async function setup(run: ExportPipeline['run']) {
    const downloadFile = vi.fn();
    const session = createDocumentSession<FakeProxy>({
      engine: makeMockEngine(),
      openRenderProxy: vi.fn(async () => makeFakeProxy('p')),
      signatureVault: makeInMemoryVault().vault,
      exportPipeline: { run },
      downloadFile,
    });
    await session.ingestFiles([makeFile('doc.pdf', 'application/pdf')]);
    return { session, downloadFile };
  }

  it('does not start the next pipeline run until the cancelled one settles', async () => {
    const resolvers: Array<(res: ExportResult) => void> = [];
    const run = vi.fn(
      () =>
        new Promise<ExportResult>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const { session, downloadFile } = await setup(run);

    const first = session.runExport(req);
    session.cancelExport();
    const second = session.runExport(req);

    expect(session.getSnapshot().exporting).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(run).toHaveBeenCalledTimes(1);

    resolvers[0](okResult);
    expect(await first).toBe(false);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));

    resolvers[1](okResult);
    expect(await second).toBe(true);
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });

  it('waits out a failing cancelled run and ignores its error', async () => {
    const rejecters: Array<(err: Error) => void> = [];
    const resolvers: Array<(res: ExportResult) => void> = [];
    const run = vi.fn(
      () =>
        new Promise<ExportResult>((resolve, reject) => {
          resolvers.push(resolve);
          rejecters.push(reject);
        }),
    );
    const { session } = await setup(run);

    const first = session.runExport(req);
    session.cancelExport();
    const second = session.runExport(req);
    rejecters[0](new Error('worker crashed'));
    await first;
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    resolvers[1](okResult);

    expect(await second).toBe(true);
    expect(session.getSnapshot().exportError).toBeNull();
  });

  it('a retry waiting on a cancelled run never starts once the document is closed', async () => {
    let resolveFirst!: (res: ExportResult) => void;
    const run = vi.fn(
      () =>
        new Promise<ExportResult>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const { session, downloadFile } = await setup(run);

    void session.runExport(req);
    session.cancelExport();
    const second = session.runExport(req);
    session.closeDocument();
    expect(session.getSnapshot().exporting).toBe(false);

    resolveFirst(okResult);
    expect(await second).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
    expect(downloadFile).not.toHaveBeenCalled();
  });
});
