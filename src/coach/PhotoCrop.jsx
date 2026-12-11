import { useEffect, useRef, useState } from 'react'
import EditorDialog from './EditorDialog'

export default function PhotoCrop({ file, banner, onApply, onCancel }) {
  const [image, setImage] = useState(null)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [x, setX] = useState(50)
  const [y, setY] = useState(50)
  const canvas = useRef(null)
  useEffect(() => {
    const source = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => setImage(img)
    img.onerror = () => setError('This image could not be opened.')
    img.src = source
    return () => { img.onload = null; img.onerror = null; URL.revokeObjectURL(source) }
  }, [file])
  useEffect(() => {
    if (!image) return
    const {width, height} = canvas.current
    const scale = Math.max(width / image.width, height / image.height) * zoom
    const w = image.width * scale, h = image.height * scale
    const context = canvas.current.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, (width - w) * x / 100, (height - h) * y / 100, w, h)
  }, [image, zoom, x, y])
  const apply = () => canvas.current.toBlob(blob => {
    if (!blob) { setError('Could not save this crop.'); return }
    onApply(new File([blob], 'photo.jpg', {type: 'image/jpeg'}))
    history.back()
  }, 'image/jpeg', 0.86)
  return <EditorDialog title={banner ? 'Adjust team banner' : 'Adjust profile photo'} onCancel={onCancel}>
    <canvas ref={canvas} width={banner ? 1200 : 512} height={banner ? 400 : 512} style={{width:'100%', maxHeight:'46vh', objectFit:'contain'}} />
    {[[ 'Zoom',zoom,setZoom,1,3,0.05 ],['Horizontal position',x,setX,0,100,1],['Vertical position',y,setY,0,100,1]].map(([label,value,set,min,max,step]) =>
      <label key={label} className="d-block my-2">{label}<input className="form-range" type="range" {...{value,min,max,step}} onChange={e => set(Number(e.target.value))} /></label>)}
    {error && <p role="alert">{error}</p>}
    <button type="button" className="btn btn-sa" disabled={!image} onClick={apply}>Apply and upload</button>
    <button type="button" className="btn btn-link" onClick={() => history.back()}>Cancel</button>
  </EditorDialog>
}
