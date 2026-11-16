import { SocketClient } from "../runtime/SocketClient.js";

// Fase 2: se usa SocketClient directo para probar la red.
// En la Fase 3 esto se reemplaza por `new ProxyOperaciones()`.
const client = new SocketClient({ host: "localhost", port: 2000 });

try {
  await client.connect();
  console.log("[client] conectado");

  // 1. Una solicitud
  const r1 = await client.send({ nameObject: "Operaciones", nameMethod: "Sumar", params: [3, 4] });
  console.log("[client] respuesta 1:", JSON.stringify(r1));

  // 2. Dos solicitudes a la vez: cada respuesta llega a su Promise gracias al id
  const [r2, r3] = await Promise.all([
    client.send({ nameObject: "Operaciones", nameMethod: "Restar", params: [10, 4] }),
    client.send({ nameObject: "Message", nameMethod: "showMessage", params: ["hola"] }),
  ]);
  console.log("[client] respuesta 2:", JSON.stringify(r2));
  console.log("[client] respuesta 3:", JSON.stringify(r3));

  // 3. Solicitud inválida: el servidor responde INVALID_REQUEST y se lanza una excepción
  try {
    await client.send({ nameObject: "Operaciones", nameMethod: "Sumar", params: "no es array" });
  } catch (e) {
    console.log(`[client] error esperado -> ${e.code}: ${e.message}`);
  }
} catch (e) {
  console.error(`[client] ${e.code ?? "ERROR"}: ${e.message}`);
  process.exitCode = 1;
} finally {
  await client.disconnect();
  console.log("[client] desconectado");
}
