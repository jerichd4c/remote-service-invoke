// rsic: el compilador del RSI. Lee un .sdl y escribe el código generado.
//
//   node compiler/rsic.js contracts/operations.sdl --out generated

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseSdlFile, SdlSyntaxError } from "./parser.js";
import { generate, GeneratorError } from "./generator.js";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME_PROTOCOL = path.join(PROJECT_ROOT, "runtime", "protocol.js");
const BO_DIR = path.join(PROJECT_ROOT, "server", "bo");
const GENERATED_MARK = "// Generado automáticamente por compiler/rsic.js";
const USAGE = "Uso: node compiler/rsic.js <archivo.sdl> [--out <carpeta>]";

// Ruta de import desde una carpeta generada hasta un archivo del proyecto
function importPath(fromDir, target) {
  const relative = path.relative(fromDir, target).split(path.sep).join("/");
  return relative.startsWith(".") ? relative : `./${relative}`;
}

// Borra los archivos que generó rsic antes (por si una clase se quitó del SDL).
// Sólo borra archivos que empiezan con la marca de "Generado automáticamente".
async function removeGenerated(dir) {
  await mkdir(dir, { recursive: true });
  for (const name of await readdir(dir)) {
    const file = path.join(dir, name);
    if (!name.endsWith(".js")) continue;
    if ((await readFile(file, "utf8")).startsWith(GENERATED_MARK)) await rm(file);
  }
}

// Compila un .sdl: parsea, genera y escribe los archivos en outDir.
export async function compile(input, outDir = "generated") {
  const ast = await parseSdlFile(input);
  const clientDir = path.resolve(outDir, "client");
  const serverDir = path.resolve(outDir, "server");

  const files = generate(ast, {
    source: input.split(path.sep).join("/"),
    clientProtocolImport: importPath(clientDir, RUNTIME_PROTOCOL),
    serverProtocolImport: importPath(serverDir, RUNTIME_PROTOCOL),
    boImportDir: importPath(serverDir, BO_DIR),
  });

  await removeGenerated(clientDir);
  await removeGenerated(serverDir);
  for (const file of files) {
    const target = path.join(outDir, file.path);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content, "utf8");
  }

  // Avisos: clases del SDL sin su Business Object en server/bo/
  const warnings = ast.classes
    .filter((cls) => !existsSync(path.join(BO_DIR, `${cls.name}.js`)))
    .map((cls) => `falta server/bo/${cls.name}.js: el servidor no va a poder arrancar`);

  return { ast, files, warnings };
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
    const { ast, files, warnings } = await compile(args.input, args.out);
    console.log(`[rsic] ${args.input} -> ${args.out}/ (${ast.classes.length} clase(s))`);
    for (const file of files) console.log(`  + ${args.out}/${file.path}`);
    for (const warning of warnings) console.warn(`[rsic] aviso: ${warning}`);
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
