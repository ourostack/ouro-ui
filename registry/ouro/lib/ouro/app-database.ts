const OPEN_MS = 10_000;

/**
 * A request's answer.
 *
 * @internal
 */
export function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Opens the store an app keeps its own data in. Everything of the app's that saves on this device uses this one.
 *
 * @internal
 */
export function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(`ouro-app:${name}`, 1);
    let late = false;
    // An open that another page blocks says nothing, and the app would wait on it with no page to show.
    const timer = setTimeout(() => {
      late = true;
      reject(new Error("The browser didn't open the app's store"));
    }, OPEN_MS);
    opening.onupgradeneeded = () => opening.result.createObjectStore("data");
    opening.onsuccess = () => {
      clearTimeout(timer);
      if (late) opening.result.close();
      else resolve(opening.result);
    };
    opening.onerror = () => {
      clearTimeout(timer);
      reject(opening.error);
    };
  });
}
