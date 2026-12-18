import { useEffect, useState } from 'react'
import { requestPersistence } from './store/db'
import { Editor } from './ui/Editor'
import { Library } from './ui/Library'

export default function App() {
  const [openId, setOpenId] = useState<string | null>(null)
  const [libKey, setLibKey] = useState(0)

  useEffect(() => {
    void requestPersistence()
  }, [])

  if (openId)
    return (
      <Editor
        photoId={openId}
        onClose={() => {
          setOpenId(null)
          setLibKey((k) => k + 1)
        }}
      />
    )
  return <Library key={libKey} onOpen={setOpenId} />
}
