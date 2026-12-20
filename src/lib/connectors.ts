/** Source connectors the app lists on the Connect sources screen. `live` stays false until the app is wired to a running connector service. */
export type ConnectorInfo = { id: string; name: string; brings: string; live: boolean }

export const CONNECTORS: ConnectorInfo[] = [
  { id: 'gdrive', name: 'Google Drive', brings: 'Docs, Sheets, Slides, PDFs and Office files from chosen folders', live: false },
  { id: 'graph', name: 'Microsoft Teams / SharePoint', brings: 'Files and channel messages from chosen sites and teams', live: false },
  { id: 'slack', name: 'Slack', brings: 'Messages and files from chosen channels', live: false },
  { id: 'jira', name: 'Jira and Confluence', brings: 'Issues, change requests and wiki pages from chosen projects', live: false },
  { id: 'mail', name: 'Gmail', brings: 'Add emails and their attachments to your workspace. We only read your mail, never change it.', live: false },
]
