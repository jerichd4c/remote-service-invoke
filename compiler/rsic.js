// rsic: el compilador del RSI. Lee un .sdl y escribe el código generado.
//
//   node compiler/rsic.js contracts/operations.sdl --out generated

import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseSdlFile, SdlSyntaxError } from "./parser.js";
import { generate, GeneratorError } from "./generator.js";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME_CLIENT = path.join(PROJECT_ROOT, "runtime", "SocketClient.js");
const USAGE = "Uso: node compiler/rsic.js <archivo.sdl> [--out <carpeta>]";

// Ruta de import desde la carpeta de los proxies hasta runtime/SocketClient.js
function importPath(fromDir, target) {
  const relative = path.relative(fromDir, target).split(path.sep).join("/");
  return relative.startsWith(".") ? relative : `./${relative}`;
}

// Compila un .sdl: parsea, genera y escribe los archivos en outDir.
export async function compile(input, outDir = "generated") {
  const ast = await parseSdlFile(input);
  const clientDir = path.join(outDir, "client");

  const files = generate(ast, {
    source: input.split(path.sep).join("/"),
    runtimeImport: importPath(path.resolve(clientDir), RUNTIME_CLIENT),
  });

  // Borrar los proxies viejos, por si una clase se quitó del SDL
  await mkdir(clientDir, { recursive: true });
  for (const name of await readdir(clientDir)) {
    if (/^Proxy.*\.js$/.test(name)) await rm(path.join(clientDir, name));
  }

  for (const file of files) {
    const target = path.join(outDir, file.path);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content, "utf8");
  }

  return { ast, files };
}

function parseArgs(argv) {
  let input = null;
  let out = "generated";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out") {
      out = argv[++i];
      if (!out) throw new Error("falta el valor de --out");
    } else if (arg.startsWith("--")) {
      throw new Error(`opción desconocida '${arg}'`);
    } else if (input === null) {
      input = arg;
    } else {
      throw new Error(`argumento de más '${arg}'`);
    }
  }
  if (!input) throw new Error("falta el archivo .sdl");
  return { input, out };
}

// Uso directo desde la terminal
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[rsic] ${err.message}\n${USAGE}`);
    process.exit(1);
  }

  try {
    const { ast, files } = await compile(args.input, args.out);
    console.log(`[rsic] ${args.input} -> ${args.out}/ (${ast.classes.length} clase(s))`);
    for (const file of files) console.log(`  + ${args.out}/${file.path}`);
  } catch (err) {
    if (err instanceof SdlSyntaxError) {
      console.error(`[rsic] ${args.input}: ${err.message}`);
    } else if (err instanceof GeneratorError) {
      console.error(`[rsic] ${err.message}`);
    } else {
      console.error(`[rsic] no se pudo compilar ${args.input}: ${err.message}`);
    }
    process.exit(1);
  }
}
