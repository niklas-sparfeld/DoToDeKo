// Camera and minimap pose persistence. Client owns the view, page lifecycle
// listeners and frame loop; this owner throttles and remembers stored poses.
import {
  applyCameraView, cameraScope, captureCameraView, captureMinimapView,
  readCameraView, readMinimapView, writeCameraView, writeMinimapView,
} from './camera.js'

export function createCameraPersistence({ view, app, storage }) {
  const storedCamera = readCameraView(storage)
  const storedMinimapView = readMinimapView(storage)
  let savedCamera = storedCamera
  let savedCameraKey = savedCamera ? JSON.stringify(savedCamera) : ''
  let savedMinimapKey = JSON.stringify(storedMinimapView)
  let lastCameraSave = -Infinity
  const CAMERA_SAVE_INTERVAL = 200

  function persistCamera(now = performance.now(), force = false) {
    if (!force && now - lastCameraSave < CAMERA_SAVE_INTERVAL) return
    lastCameraSave = now
    if (app.g) {
      const pose = captureCameraView(view, cameraScope(app.g))
      const key = pose ? JSON.stringify(pose) : ''
      if (pose && key !== savedCameraKey) {
        savedCamera = pose
        savedCameraKey = key
        writeCameraView(storage, pose)
      }
    }
    const minimapView = captureMinimapView(app.miniView)
    const minimapKey = JSON.stringify(minimapView)
    if (minimapKey !== savedMinimapKey) {
      savedMinimapKey = minimapKey
      writeMinimapView(storage, minimapView)
    }
  }

  function restoreCamera(pose) {
    if (!pose) return false
    const applied = applyCameraView(view, pose)
    if (applied) view.cancelGuide()
    return applied
  }

  return { storedCamera, storedMinimapView, persistCamera, restoreCamera, savedCamera: () => savedCamera }
}
