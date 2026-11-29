// Cliente del banco: lo escribe la persona y usa el ProxyCli generado.
import { ProxyCli } from "./generated/client/ProxyCli.js";

let cli = new ProxyCli();

try {
  const ana = await cli.abrir("Ana", 500);
  const luis = await cli.abrir("Luis", 100.5);
  console.log(`Cuentas abiertas: ${ana} (Ana) y ${luis} (Luis)`);

  console.log(`depositar(${ana}, 250.75)  -> saldo`, await cli.depositar(ana, 250.75));
  console.log(`retirar(${ana}, 100)       -> saldo`, await cli.retirar(ana, 100));
  console.log(`transferir(${ana}, ${luis}, 300) ->`, await cli.transferir(ana, luis, 300), "(void)");
  console.log(`Saldos: Ana ${await cli.saldo(ana)}, Luis ${await cli.saldo(luis)}`);

  console.log(`Movimientos de ${luis}:`, await cli.movimientos(luis));
  console.log("Total de operaciones:", await cli.totalOperaciones());

  // Errores: de negocio (los lanza el B.O) y de contrato (los detecta el servidor antes)
  for (const [nombre, llamada] of [
    [`retirar(${luis}, 10000)`, () => cli.retirar(luis, 10000)],
    ["saldo(1)", () => cli.saldo(1)],
    [`depositar(${ana}, -5)`, () => cli.depositar(ana, -5)],
    [`depositar(${ana}, "50")`, () => cli.depositar(ana, "50")],
    ["abrir(\"Eva\")", () => cli.abrir("Eva")],
  ]) {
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
  await cli.disconnect();
}
