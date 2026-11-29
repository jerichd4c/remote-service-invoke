// Cliente de la biblioteca: lo escribe la persona y usa el ProxyCli generado.
import { ProxyCli } from "./generated/client/ProxyCli.js";

let cli = new ProxyCli();

try {
  const cien = await cli.agregar("Cien años de soledad", "Gabriel García Márquez");
  const amor = await cli.agregar("El amor en los tiempos del cólera", "Gabriel García Márquez");
  await cli.agregar("Rayuela", "Julio Cortázar");
  console.log(`Libros agregados (ids ${cien} y ${amor}). Disponibles: ${await cli.disponibles()}`);

  console.log("Buscar 'garcía':", await cli.buscarPorAutor("garcía"));

  console.log(`prestar(${cien}, "ana")  ->`, await cli.prestar(cien, "ana"));
  console.log(`prestar(${cien}, "luis") ->`, await cli.prestar(cien, "luis"), "(ya estaba prestado)");
  console.log("Prestados a ana:", await cli.prestadosA("ana"));
  console.log("Disponibles:", await cli.disponibles());

  console.log(`devolver(${cien}) ->`, await cli.devolver(cien));
  console.log("Disponibles:", await cli.disponibles());

  // Errores: uno del B.O (libro inexistente) y uno del contrato (tipo incorrecto)
  for (const [nombre, llamada] of [
    ["prestar(999, \"ana\")", () => cli.prestar(999, "ana")],
    ["prestar(\"1\", \"ana\")", () => cli.prestar("1", "ana")],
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
