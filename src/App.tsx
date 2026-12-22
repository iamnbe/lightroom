import { flushSync } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { listPhotos, requestPersistence, type PhotoRecord } from './store/db'
import { Editor } from './ui/Editor'
import { Library, type OpenSource } from './ui/Library'
import { swapScreen } from './ui/viewTransition'

export default function App() {
  const [photos, setPhotos] = useState<PhotoRecord[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  /** Which picture on the home page the editor grew out of, so it can shrink back into it. */
  const [shared, setShared] = useState<{ id: string; from: OpenSource } | null>(null)
  const scrollTop = useRef(0)

  const refresh = useCallback(async () => setPhotos(await listPhotos()), [])

  useEffect(() => {
    void requestPersistence()
    void refresh()
  }, [refresh])

  const open = (id: string, from: OpenSource) => {
    if (from === 'hero') scrollTop.current = 0
    // the tapped picture must carry the shared name before the browser takes its snapshot
    flushSync(() => setShared({ id, from }))
    swapScreen(() => setOpenId(id))
  }

  const close = async () => {
    await refresh()
    swapScreen(() => setOpenId(null))
  }

  const openPhoto = photos?.find((p) => p.id === openId)
  if (openId) return <Editor key={openId} photoId={openId} preview={openPhoto} onClose={() => void close()} />
  return <Library photos={photos} refresh={refresh} shared={shared} scrollTopRef={scrollTop} onOpen={open} />
}
