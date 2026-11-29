// Cliente de utilidades: lo escribe la persona y usa el ProxyCli generado.
import { ProxyCli } from "./generated/client/ProxyCli.js";

let cli = new ProxyCli();

try {
  console.log("mayusculas(\"hola mundo\")         ->", await cli.mayusculas("hola mundo"));
  console.log("invertir(\"sistemas\")             ->", await cli.invertir("sistemas"));
  console.log("contarPalabras(\"uno  dos tres\")  ->", await cli.contarPalabras("uno  dos tres"));
  console.log("esPalindromo(\"Anita lava la tina\") ->", await cli.esPalindromo("Anita lava la tina"));
  console.log("esPalindromo(\"distribuidos\")     ->", await cli.esPalindromo("distribuidos"));
  console.log("celsiusAFahrenheit(36.6)          ->", await cli.celsiusAFahrenheit(36.6));
  console.log("kilometrosAMillas(42.195)         ->", await cli.kilometrosAMillas(42.195));

  // Errores: el servidor valida los tipos del SDL antes de ejecutar el B.O
  for (const [nombre, llamada] of [
    ["contarPalabras(123)", () => cli.contarPalabras(123)],
    ["celsiusAFahrenheit(\"36\")", () => cli.celsiusAFahrenheit("36")],
    ["kilometrosAMillas(-5)", () => cli.kilometrosAMillas(-5)],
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
