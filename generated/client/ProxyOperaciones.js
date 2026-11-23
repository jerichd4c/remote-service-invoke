import { SocketClient } from "../../runtime/SocketClient.js";

// Proxy (stub) de la clase Operaciones del SDL.
// Fase 3: escrito a mano. En la Fase 5 lo genera el compilador.
export class ProxyOperaciones extends SocketClient {
  constructor(options = {}) {
    super({ host: "localhost", port: 2000, ...options });
  }

  Sumar(x, y) {
    return this.send({ nameObject: "Operaciones", nameMethod: "Sumar", params: [x, y] });
  }

  Restar(x, y) {
    return this.send({ nameObject: "Operaciones", nameMethod: "Restar", params: [x, y] });
  }
}
