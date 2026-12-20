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

export type ConnectionsApi = {
  /** Provider ids the server has credentials for, plus the user's existing connections. */
  list(): Promise<{ configured: string[]; connections: Connection[] }>
  /** Where the browser goes to start sign-in and approval for a provider. */
  startUrl(provider: string): string
  disconnect(id: string): Promise<void>
}

export const notWiredApi: ConnectionsApi = {
  list: async () => ({ configured: [], connections: [] }),
  startUrl: provider => `/connect/${provider}/start`,
  disconnect: async () => {},
}

export const STATUS_LABEL: Record<ConnectionStatus, string> = { active: 'Connected', syncing: 'Syncing…', needs_reauth: 'Sign in again', error: 'Sync problem' }
