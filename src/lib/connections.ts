/** Contract between the Connect sources screen and the connector backend. The backend (OAuth start/callback, token storage, sync worker) is specified by the connectors work; until it exists, `notWiredApi` reports nothing configured and the screen shows "Not available yet". */
export type ConnectionStatus = 'active' | 'syncing' | 'needs_reauth' | 'error'

export type Connection = {
  id: string
  provider: string
  /** The connected account, e.g. an email address. */
  account: string
  status: ConnectionStatus
  /** Names of the folders or sites chosen for syncing. */
  scope: string[]
  lastSync: string | null
  files: number
}

export type MailRow = { id: string; from: string; subject: string; date: string; snippet: string; attachments: number }

export type ConnectionsApi = {
  /** Provider ids the server has credentials for, plus the user's existing connections. */
  list(): Promise<{ configured: string[]; connections: Connection[] }>
  /** Starts sign-in and approval for a provider; resolves to the provider's consent page URL. */
  start(provider: string): Promise<string>
  /** Lets the user choose what to bring in (Google: the Drive folder picker). Returns how many were added. */
  chooseFolders(connectionId: string): Promise<number>
  /** Pulls new and changed files from the connected account and returns them for import. */
  /** Gmail: the labels (and their refs) the user can pick from. */
  /** Gmail: a page of emails for the picker. */
  messages?(connectionId: string, o: { label?: string; q?: string; page?: string }): Promise<{ items: MailRow[]; next: string }>
  browse?(connectionId: string): Promise<{ ref: string; name: string }[]>
  /** Gmail: saves chosen labels or searches as sources to sync; returns how many were added. */
  addSources?(connectionId: string, items: { ref: string; name: string; kind?: string }[]): Promise<number>
  syncAndFetch(connectionId: string): Promise<File[]>
  disconnect(id: string): Promise<void>
}

export const notWiredApi: ConnectionsApi = {
  list: async () => ({ configured: [], connections: [] }),
  start: async () => { throw new Error('Not available yet.') },
  chooseFolders: async () => 0,
  syncAndFetch: async () => [],
  disconnect: async () => {},
}

export const STATUS_LABEL: Record<ConnectionStatus, string> = { active: 'Connected', syncing: 'Syncing…', needs_reauth: 'Sign in again', error: 'Sync problem' }
