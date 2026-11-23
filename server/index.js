import { ServerSocket } from "../runtime/ServerSocket.js";
import { Operaciones } from "./bo/Operaciones.js";
import { Message } from "./bo/Message.js";

// Fase 3: host, puerto y registro escritos a mano.
// En la Fase 5 saldrán del SDL (generated/server/config.js).
const HOST = "localhost";
const PORT = 2000;

const server = new ServerSocket({
  host: HOST,
  port: PORT,
  objects: {
    Operaciones: new Operaciones(),
    Message: new Message(),
  },
});

try {
  await server.connect();
  console.log(`[server] escuchando en ${HOST}:${PORT} (Ctrl+C para salir)`);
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
