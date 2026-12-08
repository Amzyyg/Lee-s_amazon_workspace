// Minimal ambient surface for the HTTP listener and the raw client used by the Agent -> gateway seam check. Signatures
// follow Node's APIs. The raw client exists because undici (global fetch) always sets Sec-Fetch-Mode itself, so a
// non-"cors" mode can only be exercised below fetch.
declare module 'node:http' {
  interface IncomingHttpHeaders {
    [name: string]: string | string[] | undefined
  }
  interface IncomingMessage {
    url?: string
    headers: IncomingHttpHeaders
    statusCode?: number
    socket?: { remoteAddress?: string }
    on(event: 'data', listener: (chunk: { toString(encoding: string): string }) => void): IncomingMessage
    on(event: 'end', listener: () => void): IncomingMessage
    on(event: 'error', listener: (error: Error) => void): IncomingMessage
  }
  interface ServerResponse {
    statusCode: number
    setHeader(name: string, value: string): unknown
    end(chunk?: string): unknown
  }
  interface AddressInfo {
    address: string
    family: string
    port: number
  }
  interface Server {
    listen(port: number, host: string, callback?: () => void): Server
    address(): AddressInfo | string | null
    close(callback?: (error?: Error) => void): Server
  }
  interface ClientRequest {
    on(event: 'error', listener: (error: Error) => void): ClientRequest
    end(): void
  }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server
  export function request(options: {
    host: string
    port: number
    path: string
    method: string
    headers: Record<string, string>
  }, callback: (response: IncomingMessage) => void): ClientRequest
}
