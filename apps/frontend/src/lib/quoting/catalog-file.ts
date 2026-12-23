import { catalogCsvToRows, catalogRowsToCsv, rowsToXlsx, xlsxToRows } from './xlsx';

// Fisierele de preturi (CSV / Excel), la fel pentru catalogul firmei si pentru catalogul comun din Admin.
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_ACCEPT = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** exportul serverului (CSV), salvat ca atare sau ca Excel */
export function saveCatalogExport(file: { fileName: string; content: string }, kind: 'csv' | 'xlsx') {
  if (kind === 'csv') return saveBlob(new Blob([file.content], { type: 'text/csv;charset=utf-8' }), file.fileName);
  saveBlob(
    new Blob([new Uint8Array(rowsToXlsx(catalogCsvToRows(file.content)))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    file.fileName.replace(/\.csv$/i, '') + '.xlsx',
  );
}

// citirea fisierului ales: Blob.text / arrayBuffer unde exista, altfel FileReader (browsere mai vechi)
function readFile(file: Blob, as: 'text'): Promise<string>;
function readFile(file: Blob, as: 'buffer'): Promise<ArrayBuffer>;
function readFile(file: Blob, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> {
  if (as === 'text' && typeof file.text === 'function') return file.text();
  if (as === 'buffer' && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string | ArrayBuffer);
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    if (as === 'text') r.readAsText(file, 'utf-8');
    else r.readAsArrayBuffer(file);
  });
}

export async function importFileToCsv(file: File): Promise<string> {
  if (/\.xlsx$/i.test(file.name)) return catalogRowsToCsv(await xlsxToRows(await readFile(file, 'buffer')));
  return (await readFile(file, 'text')).replace(/^\uFEFF/, '');
}
