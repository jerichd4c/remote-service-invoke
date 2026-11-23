import { ProxyOperaciones } from "../generated/client/ProxyOperaciones.js";
import { ProxyMessage } from "../generated/client/ProxyMessage.js";

// El cliente usa los proxies como si fueran objetos locales.
const cli = new ProxyOperaciones();
const msg = new ProxyMessage();

try {
  console.log("Sumar(3, 4)   =", await cli.Sumar(3, 4));
  console.log("Restar(10, 4) =", await cli.Restar(10, 4));
  console.log("showMessage   =", await msg.showMessage("Hola desde el cliente"));

  // Errores esperados: el servidor responde con un código y el proxy lanza una excepción
  const casosDeError = [
    ["Sumar con 1 parámetro", () => cli.send({ nameObject: "Operaciones", nameMethod: "Sumar", params: [3] })],
    ["Multiplicar(2, 3)", () => cli.send({ nameObject: "Operaciones", nameMethod: "Multiplicar", params: [2, 3] })],
    ["Calculadora.Sumar(1, 2)", () => cli.send({ nameObject: "Calculadora", nameMethod: "Sumar", params: [1, 2] })],
  ];

  for (const [nombre, llamada] of casosDeError) {
    try {
      await llamada();
    } catch (e) {
      console.log(`${nombre} -> ${e.code}: ${e.message}`);
    }
  }
} catch (e) {
  console.error(`[client] ${e.code ?? "ERROR"}: ${e.message}`);
  process.exitCode = 1;
} finally {
  await Promise.all([cli.disconnect(), msg.disconnect()]);
}
