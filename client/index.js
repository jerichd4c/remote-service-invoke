// Client: el programa que escribe la persona (en rojo en el diagrama).
// Usa el cliente definitivo generado desde el SDL como si fuera un objeto local.
import { ProxyCli } from "../generated/client/ProxyCli.js";

let cli = new ProxyCli();

try {
  console.log(await cli.Sumar(3, 4));
  console.log(await cli.Restar(10, 4));
  console.log(await cli.Dividir(7, 2));
  await cli.showMessage("Hola desde el cliente");

  // Si la llamada no cumple el SDL, el servidor responde con un error
  try {
    await cli.Sumar(3);
  } catch (e) {
    console.log(`Error esperado -> ${e.code}: ${e.message}`);
  }
} catch (e) {
  console.error(`[client] ${e.code ?? "ERROR"}: ${e.message}`);
  process.exitCode = 1;
} finally {
  await cli.disconnect();
}
