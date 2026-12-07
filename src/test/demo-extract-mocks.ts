/**
 * Test-only helpers to run the app's extractor on the demo files outside a browser. extract-text.ts is unchanged;
 * the test only swaps the entry points of its parsing libraries for their Node builds.
 */
import { File as NodeFile } from 'node:buffer'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const demoPath = (name: string) => path.resolve('public/demo/atlas', name)
export const demoFile = (name: string) => new NodeFile([readFileSync(demoPath(name))], path.basename(name)) as unknown as File
export const pdfWorkerUrl = () => pathToFileURL(path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs')).href
