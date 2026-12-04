import { supabase } from './supabase'

const MAX = 8 * 1024 * 1024
export const isImage = (f: File) => /^image\/(png|jpe?g|gif|webp|avif)$/.test(f.type)

/** Shrink big photos before upload: long edge 1800px, re-encoded. GIFs and small files pass through. */
async function shrink(file: File): Promise<Blob> {
  if (file.type === 'image/gif' || file.size < 600 * 1024) return file
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.86))
    return out && out.size < file.size ? out : file
  } catch {
    return file
  }
}

/** Upload to the idea-images bucket and return its public URL. */
export async function uploadNoteImage(file: File, userId: string): Promise<string> {
  if (!isImage(file)) throw new Error('Only PNG, JPG, GIF, WebP or AVIF images.')
  const blob = await shrink(file)
  if (blob.size > MAX) throw new Error('That image is over 8 MB.')
  const ext = blob.type === 'image/webp' ? 'webp' : (file.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg')
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await supabase.storage.from('idea-images').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
  if (error) throw new Error(error.message)
  return supabase.storage.from('idea-images').getPublicUrl(path).data.publicUrl
}
