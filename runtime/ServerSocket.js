import net from "node:net";
import {
  encode,
  createLineDecoder,
  validateRequest,
  successResponse,
  errorResponse,
  RsiError,
  ErrorCodes,
} from "./protocol.js";

// Servidor del diagrama: recibe solicitudes, las procesa con toProcess()
// y responde. En la Fase 2 toProcess() sólo hace eco.
export class ServerSocket {
  constructor({ host = "localhost", port = 2000 } = {}) {
    this.host = host;
    this.port = port;
    this.server = null;
    this.connections = new Set();
  }

  // Empieza a escuchar en host:port.
  connect() {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => this.#handleConnection(socket));
      this.server.once("error", reject); // ej. EADDRINUSE: el puerto ya está ocupado
      this.server.listen(this.port, this.host, resolve);
    });
  }

  // Deja de escuchar y cierra las conexiones abiertas.
  disconnect() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      for (const socket of this.connections) socket.destroy();
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }

  // Fase 2: eco. En la Fase 3 aquí va la reflexión sobre los Business Objects.
  async toProcess(request) {
    return { echo: request };
  }

  #handleConnection(socket) {
    const label = `${socket.remoteAddress}:${socket.remotePort}`;
    this.connections.add(socket);
    socket.setEncoding("utf8");
    console.log(`[server] cliente conectado ${label}`);

    socket.on("data", createLineDecoder(async (line) => {
      const response = await this.#handleLine(line);
      if (!socket.destroyed) socket.write(encode(response));
    }));

    socket.on("error", (err) => console.error(`[server] error en ${label}: ${err.message}`));

    socket.on("close", () => {
      this.connections.delete(socket);
      console.log(`[server] cliente desconectado ${label}`);
    });
  }

  // Convierte una línea recibida en la respuesta que hay que devolver.
  async #handleLine(line) {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      return errorResponse(null, ErrorCodes.PARSE_ERROR, "La solicitud no es JSON válido");
    }

    const problem = validateRequest(request);
    if (problem) {
      const id = Number.isInteger(request?.id) ? request.id : null;
      return errorResponse(id, ErrorCodes.INVALID_REQUEST, problem);
    }

    try {
      const result = await this.toProcess(request);
      return successResponse(request.id, result);
    } catch (err) {
      if (err instanceof RsiError) return errorResponse(request.id, err.code, err.message);
      return errorResponse(request.id, ErrorCodes.INTERNAL_ERROR, err.message);
    }
  }
}
