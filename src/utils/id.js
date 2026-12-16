/**
 * RFC 4122 v4 UUID. Used as a client-side run id so an upload can be retried
 * without creating duplicates on the backend. Math.random is fine here: the id
 * only has to be unique per user, not unguessable.
 */
export function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
