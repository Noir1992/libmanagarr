export const connectionRevisionHeader = 'X-Connection-Revision';

export function webhookOptions(revision?: string) {
  return revision ? { headers: { [connectionRevisionHeader]: revision } } : {};
}
