export class PreviewBlockedError extends Error {
  constructor() {
    super('Allow pop-ups for RMV to open the preview.');
  }
}

/** Open synchronously from the click so the browser allows the preview tab. */
export async function openExportPreview(
  title: string,
  fetchFile: () => Promise<Blob>,
  render: (tab: Window, file: Blob) => void | Promise<void>,
) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) throw new PreviewBlockedError();

  try {
    tab.opener = null;
    tab.document.title = title;
    tab.document.body.textContent = 'Preparing preview…';

    const file = await fetchFile();
    if (!tab.closed) await render(tab, file);
  } catch (error) {
    tab.close();
    throw error;
  }
}

function createPreviewUrl(tab: Window, file: Blob) {
  const url = URL.createObjectURL(file);
  const checkClosed = window.setInterval(() => {
    if (tab.closed) {
      window.clearInterval(checkClosed);
      URL.revokeObjectURL(url);
    }
  }, 5000);
  return url;
}

export function showPdfPreview(tab: Window, file: Blob) {
  // The browser's PDF viewer supplies the Print and Download controls.
  tab.location.replace(createPreviewUrl(tab, file));
}

export function parseExportCsv(text: string): string[][] {
  const csv = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let record: string[] = [];
  let value = '';
  let quoted = false;

  for (let index = 0; index < csv.length; index++) {
    const character = csv[index];
    if (character === '"') {
      if (quoted && csv[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (character === ',' || character === '\r' || character === '\n')) {
      record.push(value);
      value = '';
      if (character !== ',') {
        records.push(record);
        record = [];
        if (character === '\r' && csv[index + 1] === '\n') index++;
      }
    } else {
      value += character;
    }
  }

  if (record.length || value || csv.endsWith('"')) records.push([...record, value]);
  return records;
}

export async function showCsvPreview(tab: Window, file: Blob, fileName: string) {
  const [headers = [], ...records] = parseExportCsv(await file.text());
  if (tab.closed) return;
  const doc = tab.document;
  doc.documentElement.lang = 'en';

  const viewport = doc.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  const style = doc.createElement('style');
  style.textContent = `
    body { margin: 20px; color: #172033; background: white; font: 14px system-ui, sans-serif; }
    header { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    h1 { margin: 0 auto 0 0; font-size: 21px; }
    button, a { border: 1px solid #d4ab42; border-radius: 6px; padding: 8px 12px; background: #ffd36b;
      color: #172033; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
    main { overflow: auto; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; }
    td { white-space: pre-wrap; overflow-wrap: anywhere; }
    @media screen { table { min-width: 960px; } }
    @media print {
      @page { size: landscape; margin: 10mm; }
      body { margin: 0; }
      header button, header a { display: none; }
      main { overflow: visible; }
      table { table-layout: fixed; font-size: 8pt; }
      th, td { padding: 3px 4px; overflow-wrap: anywhere; }
      tr { break-inside: avoid; }
    }
  `;
  doc.head.append(viewport, style);

  const header = doc.createElement('header');
  const title = doc.createElement('h1');
  title.textContent = 'Transaction History';
  const print = doc.createElement('button');
  print.type = 'button';
  print.textContent = 'Print';
  print.addEventListener('click', () => tab.print());
  const download = doc.createElement('a');
  download.textContent = 'Download CSV';
  download.href = createPreviewUrl(tab, file);
  download.download = fileName;
  header.append(title, print, download);

  const main = doc.createElement('main');
  const table = doc.createElement('table');
  const headings = table.createTHead().insertRow();
  for (const label of headers) {
    const cell = doc.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    headings.appendChild(cell);
  }
  const body = table.createTBody();
  for (const record of records) {
    const row = body.insertRow();
    for (const value of record) row.insertCell().textContent = value;
  }
  main.appendChild(table);
  doc.body.replaceChildren(header, main);
}
