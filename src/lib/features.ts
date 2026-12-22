/**
 * Off for now so that opening the app never spends AI credit on its own. Set to true to turn back on:
 * - linking a newly uploaded file to its earlier version,
 * - checking files that were never checked as soon as a workspace opens,
 * - bringing in new and changed files from connected apps when the app opens.
 * Manual uploads are still checked, and Ask works as before.
 */
export const AUTO_UPDATES: boolean = false
