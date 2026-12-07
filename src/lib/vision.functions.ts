import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware'
import { readWithGemini, VISION_MAX_BYTES, VISION_MIMES, type VisionResult } from './vision-core'

/** Reads text from a scanned PDF or an image with Gemini vision. Document content is never logged. */
export const readScannedFile = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(d => z.object({ mime: z.enum(VISION_MIMES), data: z.string().min(1).max(Math.ceil(VISION_MAX_BYTES * 1.37)) }).parse(d))
  .handler(async ({ data }): Promise<VisionResult> => {
    const key = process.env['GEMINI_API_KEY']
    if (!key) return { text: '', error: 'AI is not configured.' }
    return readWithGemini({ key, mime: data.mime, base64: data.data })
  })
