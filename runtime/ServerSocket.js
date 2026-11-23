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
// (reflexión sobre los Business Objects registrados) y responde.
export class ServerSocket {
  // objects: { NombreDeClase: instanciaDelBusinessObject, ... }
  constructor({ host = "localhost", port = 2000, objects = {} } = {}) {
    this.host = host;
    this.port = port;
    this.objects = new Map(Object.entries(objects)); // registro: nombre -> instancia
    this.server = null;
    this.connections = new Set();
  }

  // Empieza a escuchar en host:port.
  connect() {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => this.#handleConnection(socket));
      this.server.once("error", reject); // ej. EADDRINUSE: el puerto ya está ocupado
      this.server.listen(this.port, this.host, () => {
        this.port = this.server.address().port; // por si se pidió el puerto 0 (aleatorio)
        resolve();
      });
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

  // Reflexión: con los nombres que llegan como texto se busca el objeto y el
  // método en tiempo de ejecución, y se invoca con los params.
  async toProcess({ nameObject, nameMethod, params }) {
    // 1. Buscar el objeto en el registro (un Map: "toString" o "__proto__" no existen ahí)
    const target = this.objects.get(nameObject);
    if (!target) {
      throw new RsiError(ErrorCodes.OBJECT_NOT_FOUND, `No existe el objeto '${nameObject}'`);
    }

    // 2. Buscar el método: sólo los declarados en la propia clase del B.O,
    //    nunca "constructor" ni lo heredado de Object (toString, __proto__, ...)
    const prototype = Object.getPrototypeOf(target);
    const method = prototype[nameMethod];
    if (nameMethod === "constructor" || !Object.hasOwn(prototype, nameMethod) || typeof method !== "function") {
      throw new RsiError(
        ErrorCodes.METHOD_NOT_FOUND,
        `La clase '${nameObject}' no tiene el método '${nameMethod}'`,
      );
    }

    // 3. Revisar la cantidad de parámetros (los tipos se validan contra el SDL en la Fase 6)
    if (params.length !== method.length) {
      throw new RsiError(
        ErrorCodes.INVALID_PARAMS,
        `'${nameMethod}' espera ${method.length} parámetro(s) y recibió ${params.length}`,
      );
    }

    // 4. Invocar: equivale a target.Sumar(3, 4)
    return method.apply(target, params);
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
