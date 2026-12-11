import { createPortal } from 'react-dom'
import { useEffect, useRef } from 'react'

// Keep a browser history entry while an editor is open so Back cancels its draft.
export default function EditorDialog({ title, onCancel, children }) {
  const ref = useRef(null)
  const cancel = useRef(onCancel)
  cancel.current = onCancel
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    if (!history.state?.coachEditor) history.pushState({ ...history.state, coachEditor: true }, '')
    const back = () => { if (!history.state?.coachEditor) cancel.current() }
    window.addEventListener('popstate', back)
    return () => { dialog.close(); window.removeEventListener('popstate', back) }
  }, [])
  return createPortal(<dialog ref={ref} className="sa-card sa-editor-dialog" aria-label={title}
    onCancel={e => { e.preventDefault(); history.back() }}>
    <h2 className="h5">{title}</h2>{children}
  </dialog>, document.querySelector('.coach-app') || document.body)
}

