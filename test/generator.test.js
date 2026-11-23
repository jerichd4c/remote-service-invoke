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
import { ServerSocket } from "../runtime/ServerSocket.js";
import { Operaciones } from "../server/bo/Operaciones.js";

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

  test("genera un proxy por clase más la config del servidor", () => {
    assert.deepEqual(files.map((f) => f.path), [
      "client/ProxyOperaciones.js",
      "client/ProxyMessage.js",
      "server/config.js",
    ]);
  });

  test("el proxy hereda de SocketClient y apunta al host y puerto del SDL", () => {
    const proxy = content("client/ProxyOperaciones.js");
    assert.match(proxy, /^\/\/ Generado automáticamente .* desde operations\.sdl/);
    assert.match(proxy, /import \{ SocketClient \} from "\.\.\/\.\.\/runtime\/SocketClient\.js";/);
    assert.match(proxy, /export class ProxyOperaciones extends SocketClient \{/);
    assert.match(proxy, /super\(\{ host: "localhost", port: 2000, \.\.\.options \}\);/);
  });

  test("cada método del SDL se convierte en un método que arma el jsonData", () => {
    const proxy = content("client/ProxyOperaciones.js");
    assert.match(proxy, /\/\/ Sumar\(int x, int y\) : int\n  Sumar\(x, y\) \{/);
    assert.match(proxy, /nameObject: "Operaciones", nameMethod: "Sumar", params: \[x, y\]/);
    assert.match(proxy, /nameObject: "Operaciones", nameMethod: "Restar", params: \[x, y\]/);
  });

  test("métodos sin tipos y sin parámetros", () => {
    const proxy = content("client/ProxyMessage.js");
    assert.match(proxy, /\/\/ showMessage\(m\)\n  showMessage\(m\) \{/);
    assert.match(proxy, /nameMethod: "Ping", params: \[\]/);
  });

  test("rechaza métodos que chocan con SocketClient", () => {
    for (const name of ["send", "connect", "disconnect"]) {
      const bad = parseSdl(sdl("@host:h", "@port:1", "@class A", "@method", `${name}()`, "@endClass", "@endHost"));
      assert.throws(() => generate(bad), GeneratorError);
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

  test("el proxy generado funciona contra un servidor real", async () => {
    const { ProxyOperaciones } = await import(pathToFileURL(path.join(outDir, "client", "ProxyOperaciones.js")).href);
    const server = new ServerSocket({ port: 0, objects: { Operaciones: new Operaciones() } });
    await server.connect();
    const cli = new ProxyOperaciones({ port: server.port });
    try {
      assert.equal(await cli.Sumar(3, 4), 7);
      assert.equal(await cli.Restar(10, 4), 6);
    } finally {
      await cli.disconnect();
      await server.disconnect();
    }
  });

  test("la config del servidor trae host, puerto y contrato", async () => {
    const config = await import(pathToFileURL(path.join(outDir, "server", "config.js")).href);
    assert.equal(config.host, "localhost");
    assert.equal(config.port, 2000);
    assert.deepEqual(Object.keys(config.contract), ["Operaciones", "Message"]);
    assert.deepEqual(config.contract.Operaciones.Sumar, {
      params: [{ name: "x", type: "int" }, { name: "y", type: "int" }],
      returns: "int",
    });
  });

  test("borra los proxies de clases que ya no están en el SDL", async () => {
    await writeFile(path.join(outDir, "client", "ProxyViejo.js"), "// viejo\n");
    await compile(SDL_FILE, outDir);
    assert.deepEqual((await readdir(path.join(outDir, "client"))).sort(), ["ProxyMessage.js", "ProxyOperaciones.js"]);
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
