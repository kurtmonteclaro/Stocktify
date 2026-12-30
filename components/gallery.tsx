'use client'
import {useEffect,useState} from 'react'
import {Copy,Download,ImagePlus,Trash2,Upload} from 'lucide-react'
import {Dialog} from './ui/dialog'
import {Button} from './ui/button'
import {type Ctx,type Row,Empty,upload} from './shared'

export async function copyImageToClipboard(url: string, toast: (m: string) => void, label = 'Image') {
  try {
    const res = await fetch(url)
    const blob = await res.blob()
    let pngBlob = blob
    if (blob.type !== 'image/png') {
      const bitmap = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx2d = canvas.getContext('2d')
      if (ctx2d) {
        ctx2d.drawImage(bitmap, 0, 0)
        const converted = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (converted) pngBlob = converted
      }
    }
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
      toast(`${label} copied — paste directly in chat (Ctrl+V)`)
      return
    }
  } catch {
    // Fallback to URL copy below
  }
  await navigator.clipboard.writeText(url)
  toast(`${label} link copied`)
}

export function ItemGalleryDialog({
  product,
  d,
  act,
  toast,
  close,
}: {
  product: { id: string; name: string }
  d: Ctx['d']
  act: Ctx['act']
  toast: Ctx['toast']
  close: () => void
}) {
  const images = (d.gallery || []).filter((g: Row) => g.product_id === product.id)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    async function load() {
      const next: Record<string, string> = {}
      for (const img of images) {
        const res = await fetch('/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'galleryImageUrl', input: { id: img.id } }),
        })
        if (res.ok) {
          const data = await res.json()
          next[img.id] = data.url
        }
      }
      if (live) setUrls(next)
    }
    load().catch(() => {})
    return () => {
      live = false
    }
  }, [images.length, product.id])

  async function handleFile(file: File) {
    setBusy(true)
    try {
      const path = await upload(file, 'gallery')
      await act('saveGalleryImage', { product: product.id, path, caption: caption.trim() }, 'Reference image saved to gallery')
      setCaption('')
    } catch (e: any) {
      toast(e.message || 'Could not upload image')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={`Reference gallery · ${product.name}`} close={close} wide>
      <div
        onPaste={async (e) => {
          const file = Array.from(e.clipboardData.files || []).find((f) => f.type.startsWith('image/'))
          if (file && !busy) {
            e.preventDefault()
            await handleFile(file)
          }
        }}
      >
        <p style={{ marginBottom: 12, color: 'var(--muted)', fontSize: 13 }}>
          Save screenshots or skin previews for <b>{product.name}</b> so you can copy &amp; paste them in 1 click during customer negotiation. You can also press <b>Ctrl+V</b> anywhere here to upload a screenshot directly.
        </p>

        <div className="gallery-upload">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Optional label (e.g., In-game preview, Skin bundle)…"
            disabled={busy}
          />
          <label className="btn default" style={{ cursor: busy ? 'wait' : 'pointer' }}>
            <Upload size={14} /> {busy ? 'Uploading…' : 'Upload image'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void handleFile(f)
                e.currentTarget.value = ''
              }}
            />
          </label>
        </div>

        {images.length > 0 ? (
          <div className="gallerygrid">
            {images.map((img: Row) => (
              <div className="gallerycard" key={img.id}>
                <div className="gallerythumb">
                  {urls[img.id] ? (
                    <img src={urls[img.id]} alt={img.caption || product.name} />
                  ) : (
                    <small style={{ color: 'var(--muted)' }}>Loading…</small>
                  )}
                </div>
                {img.caption && <small className="gallerycaption">{img.caption}</small>}
                <div className="actions" style={{ marginTop: 'auto' }}>
                  <Button
                    size="sm"
                    variant="default"
                    disabled={!urls[img.id]}
                    onClick={() => copyImageToClipboard(urls[img.id], toast, img.caption || 'Reference image')}
                  >
                    <Copy size={12} /> Copy image
                  </Button>
                  {urls[img.id] && (
                    <a className="btn outline sm" href={urls[img.id]} download={`${product.name.replace(/\W+/g, '-')}.png`}>
                      <Download size={12} />
                    </a>
                  )}
                  <Button
                    size="sm"
                    onClick={() => act('deleteGalleryImage', { id: img.id }, 'Image removed')}
                    aria-label="Delete image"
                  >
                    <Trash2 size={12} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty>
            <ImagePlus size={18} style={{ display: 'inline', marginRight: 6 }} />
            No reference images saved yet. Upload or paste (Ctrl+V) images for {product.name}.
          </Empty>
        )}
      </div>
    </Dialog>
  )
}
