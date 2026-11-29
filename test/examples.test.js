// Los ejemplos de examples/ se compilan con rsic y se prueban de punta a punta.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile } from "../compiler/rsic.js";
import { ErrorCodes } from "../runtime/protocol.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

async function rejectsWith(promise, code, message = /./) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    assert.match(err.message, message);
    return true;
  });
}

// Compila un ejemplo en una carpeta temporal, arranca su servidor en un puerto libre
// y devuelve un ProxyCli conectado a él.
function usarEjemplo(nombre) {
  const ctx = {};
  const exampleDir = path.join(ROOT, "examples", nombre);

  before(async () => {
    ctx.outDir = await mkdtemp(path.join(tmpdir(), `rsi-${nombre}-`));
    const { ast, warnings } = await compile(path.join(exampleDir, `${nombre}.sdl`), ctx.outDir, {
      boDir: path.join(exampleDir, "bo"),
    });
    assert.deepEqual(warnings, []);

    const load = (p) => import(pathToFileURL(p).href);
    const { ServerSocket } = await load(path.join(ctx.outDir, "server", "ServerSocket.js"));
    const { ProxyCli } = await load(path.join(ctx.outDir, "client", "ProxyCli.js"));

    const objects = {};
    for (const { name } of ast.classes) {
      const module = await load(path.join(exampleDir, "bo", `${name}.js`));
      objects[name] = new module[name]();
    }

    ctx.server = new ServerSocket({ port: 0, objects });
    await ctx.server.connect();
    ctx.cli = new ProxyCli({ port: ctx.server.port });
  });

  after(async () => {
    await ctx.cli?.disconnect();
    await ctx.server?.disconnect();
    await rm(ctx.outDir, { recursive: true, force: true });
  });

  return ctx;
}

describe("ejemplo biblioteca", () => {
  const ctx = usarEjemplo("biblioteca");

  test("agregar, buscar, prestar y devolver", async () => {
    const { cli } = ctx;
    const id = await cli.agregar("Rayuela", "Julio Cortázar");
    assert.equal(await cli.disponibles(), 1);
    assert.deepEqual(await cli.buscarPorAutor("cortázar"), [
      { id, titulo: "Rayuela", autor: "Julio Cortázar", disponible: true },
    ]);
    assert.equal(await cli.prestar(id, "ana"), true);
    assert.equal(await cli.prestar(id, "luis"), false);
    assert.deepEqual(await cli.prestadosA("ana"), ["Rayuela"]);
    assert.equal(await cli.disponibles(), 0);
    assert.equal(await cli.devolver(id), true);
    assert.equal(await cli.devolver(id), false);
  });

  test("errores del B.O y del contrato", async () => {
    await rejectsWith(ctx.cli.prestar(999, "ana"), ErrorCodes.INTERNAL_ERROR, /No existe el libro 999/);
    await rejectsWith(ctx.cli.prestar("1", "ana"), ErrorCodes.INVALID_PARAMS);
  });
});

describe("ejemplo banco", () => {
  const ctx = usarEjemplo("banco");

  test("abrir, depositar, retirar y transferir", async () => {
    const { cli } = ctx;
    const ana = await cli.abrir("Ana", 500);
    const luis = await cli.abrir("Luis", 100.5);
    assert.equal(await cli.depositar(ana, 250.75), 750.75);
    assert.equal(await cli.retirar(ana, 100), 650.75);
    assert.equal(await cli.transferir(ana, luis, 300), null); // void
    assert.equal(await cli.saldo(ana), 350.75);
    assert.equal(await cli.saldo(luis), 400.5);
    assert.equal((await cli.movimientos(luis)).length, 2);
    assert.equal(await cli.totalOperaciones(), 6);
  });

  test("errores de negocio y de contrato", async () => {
    const { cli } = ctx;
    const eva = await cli.abrir("Eva", 10);
    await rejectsWith(cli.retirar(eva, 50), ErrorCodes.INTERNAL_ERROR, /Saldo insuficiente/);
    await rejectsWith(cli.saldo(1), ErrorCodes.INTERNAL_ERROR, /No existe la cuenta 1/);
    await rejectsWith(cli.depositar(eva, -5), ErrorCodes.INTERNAL_ERROR, /mayor que 0/);
    await rejectsWith(cli.depositar(eva, "50"), ErrorCodes.INVALID_PARAMS);
    await rejectsWith(cli.transferir(eva, 999, 5), ErrorCodes.INTERNAL_ERROR, /No existe la cuenta 999/);
    assert.equal(await cli.saldo(eva), 10); // la transferencia fallida no tocó el origen
  });
});

describe("ejemplo texto", () => {
  const ctx = usarEjemplo("texto");

  test("string, int, bool y float", async () => {
    const { cli } = ctx;
    assert.equal(await cli.mayusculas("hola"), "HOLA");
    assert.equal(await cli.invertir("abc"), "cba");
    assert.equal(await cli.contarPalabras("  uno  dos tres "), 3);
    assert.equal(await cli.contarPalabras("   "), 0);
    assert.equal(await cli.esPalindromo("Anita lava la tina"), true);
    assert.equal(await cli.esPalindromo("distribuidos"), false);
    assert.equal(await cli.celsiusAFahrenheit(100), 212);
    assert.equal(await cli.kilometrosAMillas(10), 6.21);
  });

  test("tipos incorrectos y errores del B.O", async () => {
    await rejectsWith(ctx.cli.contarPalabras(123), ErrorCodes.INVALID_PARAMS);
    await rejectsWith(ctx.cli.celsiusAFahrenheit("36"), ErrorCodes.INVALID_PARAMS);
    await rejectsWith(ctx.cli.kilometrosAMillas(-5), ErrorCodes.INTERNAL_ERROR, /negativa/);
  });
});

describe("rsic --bo", () => {
  test("avisa con la ruta de la carpeta indicada", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "rsi-bo-"));
    try {
      const { warnings } = await compile(path.join(ROOT, "examples", "texto", "texto.sdl"), outDir, {
        boDir: path.join(ROOT, "examples", "banco", "bo"), // carpeta equivocada a propósito
      });
      assert.deepEqual(warnings, [
        "falta examples/banco/bo/Texto.js: el servidor no va a poder arrancar",
        "falta examples/banco/bo/Conversor.js: el servidor no va a poder arrancar",
      ]);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });
});
