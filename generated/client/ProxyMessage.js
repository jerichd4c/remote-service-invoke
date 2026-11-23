import { SocketClient } from "../../runtime/SocketClient.js";

// Proxy (stub) de la clase Message del SDL.
// Fase 3: escrito a mano. En la Fase 5 lo genera el compilador.
export class ProxyMessage extends SocketClient {
  constructor(options = {}) {
    super({ host: "localhost", port: 2000, ...options });
  }

  showMessage(m) {
    return this.send({ nameObject: "Message", nameMethod: "showMessage", params: [m] });
  }
}
