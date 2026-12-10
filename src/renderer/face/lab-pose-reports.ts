export interface LocalPoseReportApi {
  library: readonly { id: string; label: string }[];
  /** Return the original in the same crop and aspect ratio as match(id). */
  source(id: string): Promise<HTMLImageElement>;
  /** Return the actual fixed-dot rendering of that library pose. */
  match(id: string): Promise<HTMLCanvasElement>;
  midpoints: readonly {
    label: string;
    available: boolean;
    capture(level: number): Promise<HTMLCanvasElement>;
  }[];
  combos: readonly {
    label: string;
    available: boolean;
    capture(): Promise<HTMLCanvasElement>;
  }[];
}

type ReportKind = 'match' | 'midpoint' | 'combo';
type Frame = HTMLImageElement | HTMLCanvasElement;
type Panel = { caption: string; capture(): Promise<Frame> };
type Entry = { label: string; id?: string; available: boolean; panels: readonly Panel[] };
type Report = {
  title: string;
  subtitle: string;
  columns: number;
  panelsPerEntry: number;
  entries: readonly Entry[];
};

const LEVELS = [0, 0.25, 0.5, 0.75, 1] as const;
const THEME = {
  background: '#1b232d', panel: '#131a22', border: '#384852',
  text: '#e8efef', muted: '#a4b7bd', accent: '#98d8d1', warning: '#f2c38f',
};
const MARGIN = 20;
const HEADER_HEIGHT = 92;
const GROUP_GAP = 16;
const PANEL_GAP = 6;
const PANEL_WIDTH = 132;
const PANEL_HEIGHT = 144;
const PANEL_TOP = 60;
const ROW_HEIGHT = PANEL_TOP + PANEL_HEIGHT + GROUP_GAP;
// The full pose library fits on one page; cap larger lists before allocating a canvas.
const MAX_CANVAS_EDGE = 4096;
const MAX_CANVAS_PIXELS = 12_000_000;
const ONE_PAGE = 1;
const PROGRESS_INTERVAL = 6;
const YIELD_MS = 0;
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

function makeReport(kind: ReportKind, api: LocalPoseReportApi): Report {
  switch (kind) {
    case 'match':
      return {
        title: 'Library match test', subtitle: 'Original | fixed-dot match, in library order',
        columns: 6, panelsPerEntry: 2,
        entries: api.library.map(({ id, label }) => ({
          id, label, available: true,
          panels: [
            { caption: 'Original', capture: () => api.source(id) },
            { caption: 'Dots', capture: () => api.match(id) },
          ],
        })),
      };
    case 'midpoint':
      return {
        title: 'Midpoint test', subtitle: 'Fixed-dot captures at five blend levels',
        columns: 1, panelsPerEntry: LEVELS.length,
        entries: api.midpoints.map((row) => ({
          label: row.label, available: row.available,
          panels: LEVELS.map((level) => ({ caption: String(level), capture: () => row.capture(level) })),
        })),
      };
    case 'combo':
      return {
        title: 'Combo test', subtitle: 'Fixed-dot captures of combined poses',
        columns: 5, panelsPerEntry: 1,
        entries: api.combos.map((row) => ({
          label: row.label, available: row.available,
          panels: [{ caption: 'Dots', capture: () => row.capture() }],
        })),
      };
  }
}

function text(
  ctx: CanvasRenderingContext2D, value: string, x: number, y: number,
  maxWidth: number, color: string, size: number, weight = 400,
): void {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color;
  if (ctx.measureText(value).width > maxWidth) {
    const chars = Array.from(value);
    do {
      chars.pop();
      value = `${chars.join('')}…`;
    } while (chars.length && ctx.measureText(value).width > maxWidth);
  }
  ctx.fillText(value, x, y);
}

function drawEntryLabel(ctx: CanvasRenderingContext2D, entry: Entry, x: number, y: number, width: number): void {
  let label = entry.label.trim();
  if (!entry.id) {
    // Narrow combo tiles have room for a second label line above the panel caption.
    ctx.font = '600 14px "Segoe UI", system-ui, sans-serif';
    const start = 0;
    if (ctx.measureText(label).width > width) {
      let split = label.lastIndexOf(' ');
      while (split > start && ctx.measureText(label.slice(start, split)).width > width) {
        split = label.lastIndexOf(' ', split - 1);
      }
      if (split > start) {
        text(ctx, label.slice(split + 1), x, y + 33, width, THEME.text, 14, 600);
        label = label.slice(start, split);
      }
    }
  }
  text(ctx, label, x, y + 16, width, THEME.text, 14, 600);
  if (entry.id) text(ctx, entry.id, x, y + 33, width, THEME.muted, 11);
}

function panelBackground(ctx: CanvasRenderingContext2D, x: number, y: number, width: number): void {
  ctx.fillStyle = THEME.panel;
  ctx.fillRect(x, y, width, PANEL_HEIGHT);
  ctx.strokeStyle = THEME.border;
  ctx.strokeRect(x + 0.5, y + 0.5, width - 1, PANEL_HEIGHT - 1);
}

function drawFrame(ctx: CanvasRenderingContext2D, frame: Frame, x: number, y: number): void {
  const width = 'naturalWidth' in frame ? frame.naturalWidth : frame.width;
  const height = 'naturalHeight' in frame ? frame.naturalHeight : frame.height;
  if (!width || !height) throw new Error('Empty capture');
  // Fit rather than crop: identical source/capture aspect ratios get identical bounds.
  const scale = Math.min((PANEL_WIDTH - 2) / width, (PANEL_HEIGHT - 2) / height);
  const w = width * scale;
  const h = height * scale;
  ctx.drawImage(frame, x + (PANEL_WIDTH - w) / 2, y + (PANEL_HEIGHT - h) / 2, w, h);
}

function downloadPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The report canvas could not be encoded as PNG.'));
    }, 'image/png');
  }).then((blob) => {
    const doc = canvas.ownerDocument;
    const link = doc.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename;
    link.hidden = true;
    try {
      doc.body.append(link);
      link.click();
    } finally {
      link.remove();
      // Allow time for the browser to start reading the download before revoking the URL.
      setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
    }
  });
}

async function saveReport(doc: Document, kind: ReportKind, report: Report, status: HTMLElement): Promise<void> {
  const { entries, columns, panelsPerEntry } = report;
  const groupWidth = panelsPerEntry * PANEL_WIDTH + (panelsPerEntry - 1) * PANEL_GAP;
  const width = MARGIN * 2 + columns * groupWidth + (columns - 1) * GROUP_GAP;
  const maxHeight = Math.min(MAX_CANVAS_EDGE, Math.floor(MAX_CANVAS_PIXELS / width));
  const rowsPerPage = Math.floor((maxHeight - HEADER_HEIGHT - MARGIN) / ROW_HEIGHT);
  const entriesPerPage = rowsPerPage * columns;
  const pages = Math.max(1, Math.ceil(entries.length / entriesPerPage));
  let unavailable = 0;
  let captureErrors = 0;
  const showProgress = (completed: number): void => {
    status.textContent = `Preparing ${kind} test: ${completed} / ${entries.length} entries…`;
  };
  showProgress(0);

  for (let page = 0; page < pages; page++) {
    const start = page * entriesPerPage;
    const end = Math.min(start + entriesPerPage, entries.length);
    const canvas = doc.createElement('canvas');
    canvas.width = width;
    canvas.height = HEADER_HEIGHT + Math.max(1, Math.ceil((end - start) / columns)) * ROW_HEIGHT + MARGIN;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('A 2D report canvas is not available.');
    ctx.fillStyle = THEME.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    const headerWidth = width - MARGIN * 2;
    text(ctx, 'STUDIO / FACE LAB', MARGIN, 23, headerWidth, THEME.accent, 12, 600);
    text(ctx, report.title, MARGIN, 49, headerWidth, THEME.text, 24, 600);
    const pageInfo = pages === ONE_PAGE ? '' : `  ·  Page ${page + 1} / ${pages}`;
    text(ctx, `${report.subtitle}  ·  ${entries.length} entries${pageInfo}`, MARGIN, 72, headerWidth, THEME.muted, 13);
    if (!entries.length) text(ctx, 'No entries supplied.', MARGIN, HEADER_HEIGHT + 20, headerWidth, THEME.muted, 15);

    try {
      for (let index = start; index < end; index++) {
        const entry = entries[index];
        const slot = index - start;
        const x = MARGIN + (slot % columns) * (groupWidth + GROUP_GAP);
        const y = HEADER_HEIGHT + Math.floor(slot / columns) * ROW_HEIGHT;
        const panelY = y + PANEL_TOP;
        drawEntryLabel(ctx, entry, x, y, groupWidth);
        for (const [panelIndex, panel] of entry.panels.entries()) {
          const panelX = x + panelIndex * (PANEL_WIDTH + PANEL_GAP);
          text(ctx, panel.caption, panelX, panelY - 7, PANEL_WIDTH, THEME.accent, 12);
          if (!entry.available) continue;
          panelBackground(ctx, panelX, panelY, PANEL_WIDTH);
          try {
            // Captures may reuse one renderer/canvas; draw before calling the next one.
            drawFrame(ctx, await panel.capture(), panelX, panelY);
          } catch {
            captureErrors++;
            text(ctx, 'Capture failed', panelX + 8, panelY + PANEL_HEIGHT / 2, PANEL_WIDTH - 16, THEME.warning, 12);
          }
        }
        if (!entry.available) {
          unavailable++;
          panelBackground(ctx, x, panelY, groupWidth);
          text(ctx, 'Unavailable', x + 8, panelY + PANEL_HEIGHT / 2, groupWidth - 16, THEME.warning, 12);
        }
        if (!((index + 1) % PROGRESS_INTERVAL) || index + 1 === end) {
          showProgress(index + 1);
          await new Promise<void>((resolve) => setTimeout(resolve, YIELD_MS));
        }
      }
      const suffix = pages === ONE_PAGE ? '' : `-${page + 1}-of-${pages}`;
      await downloadPng(canvas, `face-lab-${kind}-test${suffix}.png`);
      status.dataset.files = String(page + 1);
    } finally {
      // Release the backing store before rendering the next page.
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  status.dataset.unavailable = String(unavailable);
  status.dataset.captureErrors = String(captureErrors);
  const notes = [unavailable ? `${unavailable} unavailable` : '', captureErrors ? `${captureErrors} capture errors` : ''].filter(Boolean);
  status.textContent = `Download requested: ${pages} PNG${pages === ONE_PAGE ? '' : 's'} for the ${kind} test${notes.length ? ` (${notes.join(', ')})` : ''}.`;
}

/** Mount the three report controls. Captures run sequentially and are copied immediately.
 * For automation, status.dataset.state is idle, running, complete, or error. On complete,
 * dataset.report identifies the report; files, unavailable, and captureErrors are counts.
 * Complete means downloads were requested, not that the browser confirmed a disk write.
 */
export function buildLocalPoseReports(parent: HTMLElement, api: LocalPoseReportApi) {
  const doc = parent.ownerDocument;
  const controls = doc.createElement('div');
  controls.className = 'controls';
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.dataset.state = 'idle';
  status.textContent = 'Pose reports ready.';
  const button = (kind: ReportKind): HTMLButtonElement => {
    const element = doc.createElement('button');
    element.type = 'button';
    element.textContent = `Save ${kind} test`;
    element.addEventListener('click', () => { if (status.dataset.state !== 'running') void run(kind); });
    return element;
  };
  const buttons = { match: button('match'), midpoint: button('midpoint'), combo: button('combo') };
  const reportButtons = Object.values(buttons);

  async function run(kind: ReportKind): Promise<void> {
    if (status.dataset.state === 'running') throw new Error('Another picture report is already running.');
    status.dataset.state = 'running';
    status.dataset.report = kind;
    status.dataset.files = '0';
    delete status.dataset.unavailable;
    delete status.dataset.captureErrors;
    for (const element of reportButtons) element.disabled = true;
    try {
      await saveReport(doc, kind, makeReport(kind, api), status);
      status.dataset.state = 'complete';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      status.textContent = `Could not finish the ${kind} test: ${message}`;
      status.dataset.state = 'error';
    } finally {
      for (const element of reportButtons) element.disabled = false;
    }
  }

  controls.append(...reportButtons);
  parent.append(controls, status);
  return { buttons, status, run };
}
