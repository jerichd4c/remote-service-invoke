import { ServerSocket } from "../runtime/ServerSocket.js";

// Fase 2: host y puerto fijos. En la Fase 5 saldrán del SDL (generated/server/config.js).
const HOST = "localhost";
const PORT = 2000;

const server = new ServerSocket({ host: HOST, port: PORT });

try {
  await server.connect();
  console.log(`[server] escuchando en ${HOST}:${PORT} (Ctrl+C para salir)`);
} catch (err) {
  console.error(`[server] no se pudo iniciar: ${err.message}`);
  process.exit(1);
}

process.on("SIGINT", async () => {
  console.log("\n[server] cerrando...");
  await server.disconnect();
  process.exit(0);
});
