import { ServerSocket } from "../runtime/ServerSocket.js";
import { host, port, contract } from "../generated/server/config.js";
import { Operaciones } from "./bo/Operaciones.js";
import { Message } from "./bo/Message.js";

// El host, el puerto y el contrato salen del SDL (los genera `npm run compile`).
// Los Business Objects se registran a mano: son el código real del servidor.
const server = new ServerSocket({
  host,
  port,
  contract,
  objects: {
    Operaciones: new Operaciones(),
    Message: new Message(),
  },
});

try {
  await server.connect();
  console.log(`[server] escuchando en ${host}:${port} (Ctrl+C para salir)`);
  console.log(`[server] objetos registrados: ${[...server.objects.keys()].join(", ")}`);
} catch (err) {
  console.error(`[server] no se pudo iniciar: ${err.message}`);
  process.exit(1);
}

process.on("SIGINT", async () => {
  console.log("\n[server] cerrando...");
  await server.disconnect();
  process.exit(0);
});
