export const connectionRevisionHeader = 'X-Connection-Revision';

export function connectionOptions(revision?: string) {
  return revision ? { headers: { [connectionRevisionHeader]: revision } } : {};
}
