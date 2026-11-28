import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { parseSdl } from "../compiler/parser.js";
import { generate, GeneratorError } from "../compiler/generator.js";
import { compile } from "../compiler/rsic.js";
import { Operaciones } from "../server/bo/Operaciones.js";
import { Message } from "../server/bo/Message.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SDL_FILE = path.join(ROOT, "contracts", "operations.sdl");
const RSIC = path.join(ROOT, "compiler", "rsic.js");

const sdl = (...lines) => lines.join("\n");

describe("generate (AST -> código, sin tocar el disco)", () => {
  const ast = parseSdl(sdl(
    "@host:localhost", "@port:2000",
    "@class Operaciones", "@method", "Sumar(int x, int y) : integer", "Restar(int x, int y) : integer", "@endClass",
    "@class Message", "@method", "showMessage(m)", "Ping()", "@endClass",
    "@endHost",
  ));
  const files = generate(ast, { source: "operations.sdl" });
  const content = (p) => files.find((f) => f.path === p).content;

  test("genera todo lo verde del diagrama", () => {
    assert.deepEqual(files.map((f) => f.path), [
      "client/SocketClient.js",
      "client/ProxyOperaciones.js",
      "client/ProxyMessage.js",
      "client/ProxyCli.js",
      "server/ServerSocket.js",
      "server/main.js",
    ]);
  });

  test("SocketClient: la plantilla con el host y el puerto del SDL", () => {
    const code = content("client/SocketClient.js");
    assert.match(code, /^\/\/ Generado automáticamente .* desde operations\.sdl/);
    assert.match(code, /export const SDL_HOST = "localhost";/);
    assert.match(code, /export const SDL_PORT = 2000;/);
    assert.match(code, /export class SocketClient \{/);
    assert.match(code, /from "\.\.\/\.\.\/runtime\/protocol\.js";/);
    assert.doesNotMatch(code, /\{\{/); // no quedan huecos sin rellenar
  });

  test("Proxy<Clase>: hereda de SocketClient y arma el jsonData", () => {
    const proxy = content("client/ProxyOperaciones.js");
    assert.match(proxy, /import \{ SocketClient \} from "\.\/SocketClient\.js";/);
    assert.match(proxy, /export class ProxyOperaciones extends SocketClient \{/);
    assert.match(proxy, /\/\/ Sumar\(int x, int y\) : int\n  Sumar\(x, y\) \{/);
    assert.match(proxy, /nameObject: "Operaciones", nameMethod: "Sumar", params: \[x, y\]/);
    assert.match(content("client/ProxyMessage.js"), /nameMethod: "Ping", params: \[\]/);
  });

  test("ProxyCli: los métodos de todas las clases en una sola", () => {
    const cli = content("client/ProxyCli.js");
    assert.match(cli, /export class ProxyCli extends SocketClient \{/);
    assert.match(cli, /\/\/ Operaciones\.Sumar\(int x, int y\) : int/);
    assert.match(cli, /nameObject: "Operaciones", nameMethod: "Restar"/);
    assert.match(cli, /nameObject: "Message", nameMethod: "showMessage", params: \[m\]/);
  });

  test("ServerSocket: la plantilla con el contrato del SDL", () => {
    const code = content("server/ServerSocket.js");
    assert.match(code, /export const SDL_PORT = 2000;/);
    assert.match(code, /export const SDL_CONTRACT = \{/);
    assert.match(code, /"Sumar": \{/);
    assert.match(code, /async toProcess\(/);
    assert.doesNotMatch(code, /\{\{/);
  });

  test("main.js: importa y registra un B.O por cada @class", () => {
    const main = content("server/main.js");
    assert.match(main, /import \{ Operaciones \} from "\.\.\/\.\.\/server\/bo\/Operaciones\.js";/);
    assert.match(main, /import \{ Message \} from "\.\.\/\.\.\/server\/bo\/Message\.js";/);
    assert.match(main, /Operaciones: new Operaciones\(\),/);
    assert.match(main, /await server\.connect\(\);/);
  });

  test("rechaza métodos que chocan con SocketClient", () => {
    for (const name of ["send", "connect", "disconnect"]) {
      const bad = parseSdl(sdl("@host:h", "@port:1", "@class A", "@method", `${name}()`, "@endClass", "@endHost"));
      assert.throws(() => generate(bad), GeneratorError);
    }
  });

  test("rechaza el mismo método en dos clases (ProxyCli no sabría a cuál llamar)", () => {
    const bad = parseSdl(sdl(
      "@host:h", "@port:1",
      "@class A", "@method", "f()", "@endClass",
      "@class B", "@method", "f()", "@endClass",
      "@endHost",
    ));
    assert.throws(() => generate(bad), /'f' está en 'A' y en 'B'/);
  });

  test("rechaza nombres de clase que chocan con lo generado", () => {
    for (const name of ["Cli", "ServerSocket", "SocketClient"]) {
      const bad = parseSdl(sdl("@host:h", "@port:1", `@class ${name}`, "@method", "f()", "@endClass", "@endHost"));
      assert.throws(() => generate(bad), /nombre reservado/);
    }
  });
});

describe("rsic (compilar a disco)", () => {
  let outDir;

  before(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), "rsic-test-"));
    await compile(SDL_FILE, outDir);
  });

  after(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  test("el ServerSocket y el ProxyCli generados se comunican", async () => {
    const load = (p) => import(pathToFileURL(path.join(outDir, p)).href);
    const { ServerSocket } = await load("server/ServerSocket.js");
    const { ProxyCli } = await load("client/ProxyCli.js");

    const server = new ServerSocket({ port: 0, objects: { Operaciones: new Operaciones(), Message: new Message() } });
    await server.connect();
    const cli = new ProxyCli({ port: server.port });
    try {
      assert.equal(await cli.Sumar(3, 4), 7);
      assert.equal(await cli.Dividir(7, 2), 3.5);
      assert.equal(await cli.showMessage("hola"), null);
    } finally {
      await cli.disconnect();
      await server.disconnect();
    }
  });

  test("el ServerSocket generado trae el contrato del SDL", async () => {
    const { SDL_HOST, SDL_PORT, SDL_CONTRACT } = await import(pathToFileURL(path.join(outDir, "server", "ServerSocket.js")).href);
    assert.equal(SDL_HOST, "localhost");
    assert.equal(SDL_PORT, 2000);
    assert.deepEqual(Object.keys(SDL_CONTRACT), ["Operaciones", "Message"]);
    assert.deepEqual(SDL_CONTRACT.Operaciones.Sumar, {
      params: [{ name: "x", type: "int" }, { name: "y", type: "int" }],
      returns: "int",
    });
  });

  test("borra lo generado antes, pero no toca archivos escritos a mano", async () => {
    const client = path.join(outDir, "client");
    await writeFile(path.join(client, "ProxyViejo.js"), "// Generado automáticamente por compiler/rsic.js desde viejo.sdl.\n");
    await writeFile(path.join(client, "MiArchivo.js"), "// escrito a mano\n");
    await compile(SDL_FILE, outDir);
    assert.deepEqual((await readdir(client)).sort(), [
      "MiArchivo.js",
      "ProxyCli.js",
      "ProxyMessage.js",
      "ProxyOperaciones.js",
      "SocketClient.js",
    ]);
  });

  test("avisa si falta el Business Object de una clase", async () => {
    const sdlFile = path.join(outDir, "extra.sdl");
    await writeFile(sdlFile, sdl("@host:h", "@port:1", "@class Inexistente", "@method", "f()", "@endClass", "@endHost"));
    const { warnings } = await compile(sdlFile, path.join(outDir, "extra"));
    assert.deepEqual(warnings, ["falta server/bo/Inexistente.js: el servidor no va a poder arrancar"]);
  });

  test("CLI: un SDL con error termina con código 1 e indica la línea", async () => {
    const bad = path.join(outDir, "malo.sdl");
    await writeFile(bad, "@host:localhost\n@port:abc\n");
    const run = spawnSync(process.execPath, [RSIC, bad, "--out", outDir], { encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Línea 2/);
  });

  test("CLI: sin argumentos muestra el uso", () => {
    const run = spawnSync(process.execPath, [RSIC], { encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Uso: node compiler\/rsic\.js/);
  });
});
