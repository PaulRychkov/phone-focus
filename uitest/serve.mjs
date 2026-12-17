import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const port = Number(process.env.UITEST_PORT ?? 18197)
const page = resolve(process.env.UITEST_WEB ?? '../android/app/src/main/assets', 'index.html')

createServer(async (_request, response) => {
  try {
    const body = await readFile(page)
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(body)
  } catch {
    response.writeHead(404)
    response.end()
  }
}).listen(port, '127.0.0.1')
