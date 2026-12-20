import { z } from 'zod'

/** Reads the footprint-harness export (`fh export` / `POST /extract`): `{source, claims[], skipped_rejected}`.
 *  Claim rows already use the app's column names; the extra evidence columns need the harness_columns migration. */
const CLAIM_TYPES = ['interface', 'requirement', 'decision', 'constraint', 'assumption'] as const
const CLAIM_STATUS = ['proposed', 'preferred', 'approved', 'superseded', 'unknown'] as const

const claimRow = z.object({
  type: z.enum(CLAIM_TYPES),
  subject: z.string().trim().min(1).max(200),
  attribute: z.string().trim().min(1).max(200),
  value: z.string().trim().min(1).max(1000),
  unit: z.string().trim().max(50).nullable().optional(),
  status: z.enum(CLAIM_STATUS).catch('unknown'),
  evidence_excerpt: z.string().trim().max(1000).default(''),
  confidence: z.number().min(0).max(1).catch(0.5),
  harness_claim_id: z.string().max(200).nullable().optional(),
  page: z.number().int().nullable().optional(),
  region: z.array(z.number()).max(4).default([]),
  significance: z.enum(['high', 'medium', 'low']).nullable().catch(null).optional(),
  check_status: z.enum(['passed_checks', 'needs_review']).nullable().catch(null).optional(),
  checks: z.array(z.unknown()).default([]),
  tags: z.array(z.string()).default([]),
})
export type HarnessClaim = z.infer<typeof claimRow> & { affected_systems: string[] }

const sourceInfo = z.object({
  role: z.string().nullable().optional(), revision: z.string().nullable().optional(),
  doc_status: z.string().nullable().optional(), status: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]), summary: z.string().max(2000).optional(),
}).partial({ tags: true })

export type HarnessExport = { summary: string; claims: HarnessClaim[]; skippedInvalid: number; source: { role: string | null; revision: string | null; doc_status: string | null; tags: string[] } }

/** Validates an export. Rows that break the app's constraints are counted and dropped, never repaired. */
export function parseHarnessExport(raw: unknown): HarnessExport {
  const o = z.object({ source: sourceInfo.default({ tags: [] }), claims: z.array(z.unknown()) }).parse(raw)
  const claims: HarnessClaim[] = []
  let skippedInvalid = 0
  for (const c of o.claims) {
    const r = claimRow.safeParse(c)
    if (r.success) claims.push({ ...r.data, affected_systems: [] }); else skippedInvalid++
  }
  const s = o.source
  return { summary: s.summary ?? '', claims, skippedInvalid, source: { role: s.role ?? null, revision: s.revision ?? null, doc_status: s.doc_status ?? s.status ?? null, tags: s.tags ?? [] } }
}

/** Calls the harness service. The shared secret travels server to server only; the file is sent by short-lived signed URL. */
export async function extractWithHarness(baseUrl: string, secret: string | undefined, fileUrl: string, fileName: string): Promise<HarnessExport> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/extract`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret ? { 'x-harness-secret': secret } : {}) },
    body: JSON.stringify({ file_url: fileUrl, file_name: fileName }),
  })
  if (!res.ok) throw new Error(`Harness ${res.status}`)
  return parseHarnessExport(await res.json())
}
