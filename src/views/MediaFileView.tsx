import { ChevronLeft, ChevronRight, Download, ExternalLink, RotateCw, ZoomIn, ZoomOut } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DriveItem } from '../../shared/types.js';
import { api, formatBytes } from '../lib/api.js';

interface Props {
  item: DriveItem;
  onBack: () => void;
}

function isPdfItem(item: DriveItem): boolean {
  return item.mimeType === 'application/pdf' || /\.pdf$/i.test(item.name);
}

function isImageItem(item: DriveItem): boolean {
  return item.mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(item.name);
}

export function MediaFileView({ item, onBack }: Props) {
  const isPdf = isPdfItem(item);
  const isImage = isImageItem(item);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);

  // Image / PDF viewer state
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [pageNum, setPageNum] = useState(1);

  const pdfDocRef = useRef<unknown>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  async function loadContent() {
    setLoading(true);
    setError('');
    try {
      if (isPdf || isImage) {
        const { blob } = await api.fetchDriveBlob(item.id);
        const url = URL.createObjectURL(blob);
        setBlobUrl(url);

        if (isPdf) {
          const buf = await blob.arrayBuffer();
          const [pdfjs, workerMod] = await Promise.all([
            import('pdfjs-dist'),
            import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          ]);
          pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
          const doc = await pdfjs.getDocument({ data: buf }).promise;
          pdfDocRef.current = doc;
          setPageCount(doc.numPages);
          setPageNum(1);
        }
      } else {
        const res = await api.previewDriveFile(item.id);
        setTextContent(res.content);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load file');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setTextContent(null);
    setPageCount(0);
    setPageNum(1);
    setZoom(1);
    setRotation(0);
    pdfDocRef.current = null;

    void loadContent();
    return () => {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [item.id]);

  // Render current PDF page onto canvas whenever page, zoom, or rotation changes
  useEffect(() => {
    if (!isPdf || !pdfDocRef.current || !canvasRef.current) return;
    let cancelled = false;

    async function renderPage() {
      const doc = pdfDocRef.current as {
        getPage: (n: number) => Promise<{
          getViewport: (opts: { scale: number; rotation: number }) => { width: number; height: number };
          render: (ctx: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }) => {
            promise: Promise<void>;
          };
        }>;
      };
      const page = await doc.getPage(pageNum);
      if (cancelled || !canvasRef.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: 1.35 * zoom * dpr, rotation });
      const canvas = canvasRef.current;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.round(viewport.height / dpr)}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [isPdf, pageCount, pageNum, zoom, rotation]);

  return (
    <div class="editor-shell">
      <div class="og-toolbar" style={{ justifyContent: 'space-between' }}>
        <div class="row">
          <button type="button" class="tb-btn" onClick={onBack}>
            ← Drive
          </button>
          <strong class="editor-title">{item.name}</strong>
          {item.sizeBytes && <span class="badge">{formatBytes(item.sizeBytes)}</span>}
        </div>

        <div class="row">
          {(isPdf || isImage) && blobUrl && (
            <>
              {isPdf && pageCount > 0 && (
                <div class="row" style={{ gap: '4px' }}>
                  <button
                    type="button"
                    class="tb-btn"
                    disabled={pageNum <= 1}
                    onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span class="muted">
                    {pageNum} / {pageCount}
                  </span>
                  <button
                    type="button"
                    class="tb-btn"
                    disabled={pageNum >= pageCount}
                    onClick={() => setPageNum((p) => Math.min(pageCount, p + 1))}
                  >
                    <ChevronRight size={14} />
                  </button>
                  <span class="sep" />
                </div>
              )}

              <button type="button" class="tb-btn" onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))}>
                <ZoomOut size={14} />
              </button>
              <span class="muted">{Math.round(zoom * 100)}%</span>
              <button type="button" class="tb-btn" onClick={() => setZoom((z) => Math.min(3, z + 0.2))}>
                <ZoomIn size={14} />
              </button>
              <button type="button" class="tb-btn" onClick={() => setRotation((r) => (r + 90) % 360)}>
                <RotateCw size={14} />
              </button>
              <a href={blobUrl} download={item.name}>
                <button type="button" class="tb-btn">
                  <Download size={14} /> Download
                </button>
              </a>
            </>
          )}

          {item.webViewLink && (
            <a href={item.webViewLink} target="_blank" rel="noopener noreferrer">
              <button type="button" class="tb-btn">
                <ExternalLink size={14} /> Drive
              </button>
            </a>
          )}
        </div>
      </div>

      <div class="media-stage">
        {error && <div class="alert error">{error}</div>}
        {loading && <div class="loading-note">Loading {item.name}...</div>}

        {isImage && blobUrl && (
          <img
            src={blobUrl}
            alt={item.name}
            style={{
              maxWidth: '100%',
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
              transformOrigin: 'center center',
              transition: 'transform 0.15s ease',
              borderRadius: '6px',
              boxShadow: 'var(--shadow-md)',
            }}
          />
        )}

        {isPdf && pageCount > 0 && (
          <canvas ref={canvasRef} class="pdf-page-canvas" />
        )}

        {textContent !== null && (
          <div class="doc-page" style={{ width: '100%' }}>
            <pre
              style={{
                margin: 0,
                fontFamily: 'ui-monospace, monospace',
                fontSize: '13px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {textContent}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
