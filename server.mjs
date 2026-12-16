import { configure, rules } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fresh, act, step, depart } from './public/game.js'
function sendCatalog(client) {
  client.write('event: catalog\ndata: ' + JSON.stringify(rules) + '\n\n')
}
const clients = new Map(),
  game = fresh('journey')
const seats = new Map()
let serial = 0
function broadcast() {
  if (!clients.size) return
  const message = 'data: ' + JSON.stringify({ ...game, players: clients.size }) + '\n\n'
  for (const client of clients.values()) {
    if (!client.writableNeedDrain) client.write(message)
  }
}
setInterval(() => {
  if (!clients.size || game.reward || game.paused || game.phase === 'lost' || !game.party.length) return
  step(game)
  broadcast()
}, 50)

const files = {
  '/': 'index.html',
  '/config.js': 'config.js',
  '/combat.js': 'combat.js',
  '/choices.js': 'choices.js',
  '/world.js': 'world.js',
  '/scene.js': 'scene.js',
  '/voxels.js': 'voxels.js',
  '/land.js': 'land.js',
  '/vendor/three.module.min.js': 'vendor/three.module.min.js',
  '/vendor/three.core.min.js': 'vendor/three.core.min.js',
  '/lane.js': 'lane.js',
  '/game.js': 'game.js',
  '/camera.js': 'camera.js',
  '/art.js': 'art.js',
  '/client.js': 'client.js',
  '/style.css': 'style.css',
}
createServer(async (req, res) => {
  const reply = (status, msg) => {
    res.writeHead(status)
    res.end(msg)
  }
  if (req.method === 'GET' && req.url === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    const token = randomUUID()
    clients.set(token, res)
    const seat = ++serial
    seats.set(token, seat)
    res.write('event: seat\ndata: ' + seat + '\n\n')
    res.write('event: session\ndata: ' + token + '\n\n')
    sendCatalog(res)
    res.on('close', () => {
      clients.delete(token)
      seats.delete(token)
      depart(game, seat)
      broadcast()
    })
    return broadcast()
  }
  if (req.method === 'POST' && req.url === '/action') {
    if (
      req.headers.origin !== 'http://' + req.headers.host ||
      req.headers['content-type'] !== 'application/json'
    )
      return reply(403, 'Forbidden')
    let body = ''
    try {
      for await (const chunk of req) {
        body += chunk
        if (body.length > 8192) return reply(413, 'Too large')
      }
      const command = JSON.parse(body)
      const { token, kind } = command
      if (!clients.has(token)) return reply(403, 'Reconnect to play')
      if (kind === 'camera') return reply(204, '')
      if (kind === 'reset' && game.phase === 'lost') {
        try {
          configure(readCatalog())
        } catch (error) {
          console.warn(error.message)
          for (const client of clients.values())
            client.write('event: warning\ndata: Config rejected · Keeping previous rules\n\n')
        }
        for (const client of clients.values()) sendCatalog(client)
      }
      const error = act(game, command, undefined, seats.get(token))
      if (error) return reply(409, error)
      broadcast()
      return reply(204, '')
    } catch {
      return reply(400, 'Bad request')
    }
  }
  if (!Object.hasOwn(files, req.url)) return reply(404, 'Missing')
  const file = files[req.url]
  res.setHeader(
    'Content-Type',
    file.endsWith('js') ? 'text/javascript' : file.endsWith('css') ? 'text/css' : 'text/html',
  )
  res.end(await readFile(new URL('./public/' + file, import.meta.url)))
}).listen(8080, process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1', () =>
  console.log('Bramblewatch at http://127.0.0.1:8080'),
)
