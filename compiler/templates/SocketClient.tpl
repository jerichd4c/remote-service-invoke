{{HEADER}}

import net from "node:net";
import { encode, createLineDecoder, RsiError, ErrorCodes } from {{PROTOCOL_IMPORT}};

// Dirección del servidor declarada en el SDL (@host / @port)
export const SDL_HOST = {{HOST}};
export const SDL_PORT = {{PORT}};

// Clase base del cliente. Sólo sabe de red: conectar, enviar y recibir.
// Los proxies generados (Proxy<Clase> y ProxyCli) heredan de esta clase.
export class SocketClient {
  constructor({ host = SDL_HOST, port = SDL_PORT, timeout = 5000 } = {}) {
    this.host = host;
    this.port = port;
    this.timeout = timeout;
    this.socket = null;      // socket ya conectado
    this.connecting = null;  // Promise de la conexión en curso
    this.nextId = 1;         // contador de ids de solicitud
    this.pending = new Map(); // id -> { resolve, reject, timer }
  }

  connect() {
    // Si ya hay una conexión (o se está conectando), se reutiliza.
    if (this.connecting) return this.connecting;

    this.connecting = new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      socket.setEncoding("utf8");

      socket.on("connect", () => {
        this.socket = socket;
        resolve();
      });

      socket.on("error", (err) => {
        // Antes de conectar: la conexión falló. Después de conectar,
        // el evento "close" se encarga de rechazar lo pendiente.
        if (!this.socket) {
          reject(new RsiError(
            ErrorCodes.CONNECTION_ERROR,
            `No se pudo conectar a ${this.host}:${this.port} (${err.code})`,
          ));
        }
      });

      socket.on("data", createLineDecoder((line) => this.#handleLine(line)));
      socket.on("close", () => this.#handleClose());
    });

    return this.connecting;
  }

  disconnect() {
    return new Promise((resolve) => {
      if (!this.socket) return resolve();
      this.socket.once("close", resolve);
      this.socket.end();
    });
  }

  // Envía {nameObject, nameMethod, params} y retorna una Promise con el resultado.
  async send(jsonData) {
    await this.connect();
    const id = this.nextId++;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RsiError(
          ErrorCodes.TIMEOUT,
          `Sin respuesta para la solicitud ${id} después de ${this.timeout} ms`,
        ));
      }, this.timeout);

      this.pending.set(id, { resolve, reject, timer });
      this.socket.write(encode({ id, ...jsonData }));
    });
  }

  // Llega una respuesta: se busca su solicitud por id y se resuelve su Promise.
  #handleLine(line) {
    let response;
    try {
      response = JSON.parse(line);
    } catch {
      return; // respuesta corrupta: se ignora
    }

    const entry = this.pending.get(response.id);
    if (!entry) return; // id desconocido o que ya expiró por timeout

    clearTimeout(entry.timer);
    this.pending.delete(response.id);

    if (response.error) {
      entry.reject(new RsiError(response.error.code, response.error.message));
    } else {
      entry.resolve(response.result);
    }
  }

  // Se cerró la conexión: todo lo pendiente falla con CONNECTION_ERROR.
  #handleClose() {
    this.socket = null;
    this.connecting = null;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new RsiError(
        ErrorCodes.CONNECTION_ERROR,
        `La conexión se cerró antes de recibir la respuesta ${id}`,
      ));
    }
    this.pending.clear();
  }
}
