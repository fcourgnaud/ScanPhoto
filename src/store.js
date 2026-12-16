// Stockage des scans dans le navigateur (IndexedDB).
// Chaque scan : { id, createdAt, original: Blob, retouched: Blob, found, w, h }

const DB = 'scan-photo';
const STORE = 'scans';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result.result ?? result);
    t.onerror = () => reject(t.error);
  });
}

export const addScan = (scan) => tx('readwrite', (s) => s.add(scan));
export const deleteScan = (id) => tx('readwrite', (s) => s.delete(id));
export const clearScans = () => tx('readwrite', (s) => s.clear());
export const listScans = () => tx('readonly', (s) => s.getAll());
export const putScan = (scan) => tx('readwrite', (s) => s.put(scan));
