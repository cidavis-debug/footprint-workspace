/** Google Drive picker for files and folders (drive.file scope: Footprint only sees what the user picks). */
type G = { picker: any } // eslint-disable-line @typescript-eslint/no-explicit-any
let loading: Promise<G> | null = null

function loadPicker(): Promise<G> {
  loading ??= new Promise<G>((resolve, reject) => {
    const done = () => { const w = window as unknown as { gapi: { load: (n: string, cb: () => void) => void }; google: G }; w.gapi.load('picker', () => resolve(w.google)) }
    if ((window as unknown as { gapi?: unknown }).gapi) return done()
    const s = document.createElement('script'); s.src = 'https://apis.google.com/js/api.js'; s.async = true
    s.onload = done; s.onerror = () => { loading = null; reject(new Error('Could not load Google Picker.')) }
    document.head.appendChild(s)
  })
  return loading
}

export type DrivePick = { id: string; name: string; isFolder: boolean }

export async function pickDriveFolders(accessToken: string): Promise<DrivePick[]> {
  const key = (import.meta.env['VITE_GOOGLE_API_KEY'] as string | undefined) ?? 'AIzaSyCCkAWxf_wasSidAa9v-fVr2i8Z2RuD9Bo' // public browser key, restricted to the Picker API
  const appId = (import.meta.env['VITE_GOOGLE_APP_ID'] as string | undefined) ?? '287902525256'
  if (!key || !appId) throw new Error('Google Drive is not set up for this site yet.')
  const g = await loadPicker()
  return new Promise(resolve => {
    const view = new g.picker.DocsView(g.picker.ViewId.DOCS).setSelectFolderEnabled(true).setIncludeFolders(true) // files and folders
    new g.picker.PickerBuilder().addView(view).setOAuthToken(accessToken).setDeveloperKey(key).setAppId(appId).enableFeature(g.picker.Feature.MULTISELECT_ENABLED)
      .setCallback((r: { action: string; docs?: { id: string; name: string; mimeType?: string }[] }) => {
        if (r.action === 'picked') resolve((r.docs ?? []).map(d => ({ id: d.id, name: d.name, isFolder: d.mimeType === 'application/vnd.google-apps.folder' })))
        else if (r.action === 'cancel') resolve([])
      }).build().setVisible(true)
  })
}
