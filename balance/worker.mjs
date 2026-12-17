// Worker thread entry point for parallel balance jobs.
import { parentPort } from 'node:worker_threads'
import { runMatch } from './runner.mjs'

parentPort.on('message', ({ index, job }) => {
  try {
    parentPort.postMessage({ index, result: runMatch(job) })
  } catch (error) {
    parentPort.postMessage({ index, error: error?.stack ?? String(error) })
  }
})
