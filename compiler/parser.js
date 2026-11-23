import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Parser del SDL: convierte el texto del contrato en un objeto JS (AST).
//
//   @host:localhost            ->  { host: "localhost", port: 2000, classes: [
//     @port:2000                      { name: "Operaciones", methods: [
//     @class Operaciones                  { name: "Sumar",
//       @method                             params: [{ name: "x", type: "int" }, ...],
//         Sumar(int x, int y) : integer     returns: "int" }, ...] }, ...] }
//     @endClass
//   @endHost

// Error de sintaxis con el número de línea donde ocurrió.
export class SdlSyntaxError extends Error {
  constructor(line, message) {
    super(`Línea ${line}: ${message}`);
    this.name = "SdlSyntaxError";
    this.line = line;
  }
}

// Tipos aceptados y su nombre normalizado. Un parámetro sin tipo queda con type: null (cualquiera).
const TYPES = {
  int: "int",
  integer: "int",
  float: "float",
  number: "float",
  string: "string",
  bool: "bool",
  boolean: "bool",
};
const RETURN_TYPES = { ...TYPES, void: "void" };

const IDENT = "[A-Za-z_][A-Za-z0-9_]*";
const RE = {
  host: /^@host\s*:\s*(\S+)$/,
  port: /^@port\s*:\s*(\d+)$/,
  class: new RegExp(`^@class\\s+(${IDENT})$`),
  method: /^@method$/,
  endClass: /^@endClass$/,
  endHost: /^@endHost$/,
  // Sumar(int x, int y) : integer     (el tipo de retorno es opcional)
  signature: new RegExp(`^(${IDENT})\\s*\\(([^)]*)\\)\\s*(?::\\s*(${IDENT}))?$`),
  // "int x" o sólo "m"
  param: new RegExp(`^(?:(${IDENT})\\s+)?(${IDENT})$`),
};

export function parseSdl(text) {
  const ast = { host: null, port: null, classes: [] };
  let state = "start"; // start -> host -> class -> methods -> host ... -> end
  let currentClass = null;
  let lineNo = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    lineNo++;
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue; // líneas vacías y comentarios

    const fail = (message) => {
      throw new SdlSyntaxError(lineNo, message);
    };

    switch (state) {
      case "start": {
        const m = line.match(RE.host);
        if (!m) fail(`se esperaba '@host:<nombre>' y se encontró '${line}'`);
        ast.host = m[1];
        state = "host";
        break;
      }

      case "host": {
        let m;
        if ((m = line.match(RE.port))) {
          if (ast.port !== null) fail("'@port' está repetido");
          const port = Number(m[1]);
          if (port < 1 || port > 65535) fail(`el puerto ${port} está fuera de rango (1-65535)`);
          ast.port = port;
        } else if ((m = line.match(RE.class))) {
          const name = m[1];
          if (ast.classes.some((c) => c.name === name)) fail(`la clase '${name}' está repetida`);
          currentClass = { name, methods: [] };
          ast.classes.push(currentClass);
          state = "class";
        } else if (RE.endHost.test(line)) {
          if (ast.port === null) fail("falta '@port' antes de '@endHost'");
          if (ast.classes.length === 0) fail("el host no declara ninguna clase");
          state = "end";
        } else {
          fail(`se esperaba '@port', '@class' o '@endHost' y se encontró '${line}'`);
        }
        break;
      }

      case "class":
      case "methods": {
        if (RE.method.test(line)) {
          state = "methods";
        } else if (RE.endClass.test(line)) {
          if (currentClass.methods.length === 0) fail(`la clase '${currentClass.name}' no tiene métodos`);
          currentClass = null;
          state = "host";
        } else if (state === "methods" && RE.signature.test(line)) {
          currentClass.methods.push(parseSignature(line, currentClass, fail));
        } else if (RE.class.test(line) || RE.endHost.test(line)) {
          fail(`falta '@endClass' para cerrar la clase '${currentClass.name}'`);
        } else if (state === "class") {
          fail(`se esperaba '@method' o '@endClass' y se encontró '${line}'`);
        } else {
          fail(`firma de método inválida: '${line}'`);
        }
        break;
      }

      case "end":
        fail(`no puede haber contenido después de '@endHost': '${line}'`);
    }
  }

  // Se acabó el archivo: revisar que todo quedó cerrado
  if (state === "start") throw new SdlSyntaxError(lineNo, "el archivo está vacío: falta '@host'");
  if (state === "class" || state === "methods") {
    throw new SdlSyntaxError(lineNo, `falta '@endClass' para cerrar la clase '${currentClass.name}'`);
  }
  if (state === "host") throw new SdlSyntaxError(lineNo, "falta '@endHost' al final del archivo");

  return ast;
}

// "Sumar(int x, int y) : integer" -> { name, params, returns }
function parseSignature(line, currentClass, fail) {
  const [, name, paramsText, returnsText] = line.match(RE.signature);

  // Nombres que la reflexión nunca debe exponer (constructor, toString, __proto__, ...)
  if (name === "constructor" || name in Object.prototype) {
    fail(`'${name}' es un nombre reservado y no puede usarse como método`);
  }
  if (currentClass.methods.some((m) => m.name === name)) {
    fail(`el método '${name}' está repetido en la clase '${currentClass.name}'`);
  }

  const params = [];
  if (paramsText.trim() !== "") {
    for (const part of paramsText.split(",")) {
      const m = part.trim().match(RE.param);
      if (!m) fail(`parámetro inválido '${part.trim()}' en '${name}'`);
      const [, typeText, paramName] = m;
      if (typeText !== undefined && !(typeText in TYPES)) {
        fail(`tipo desconocido '${typeText}' en el parámetro '${paramName}' de '${name}'`);
      }
      if (params.some((p) => p.name === paramName)) {
        fail(`el parámetro '${paramName}' está repetido en '${name}'`);
      }
      params.push({ name: paramName, type: typeText === undefined ? null : TYPES[typeText] });
    }
  }

  if (returnsText !== undefined && !(returnsText in RETURN_TYPES)) {
    fail(`tipo de retorno desconocido '${returnsText}' en '${name}'`);
  }
  const returns = returnsText === undefined ? null : RETURN_TYPES[returnsText];

  return { name, params, returns };
}

// Lee un archivo .sdl y lo parsea.
export async function parseSdlFile(path) {
  return parseSdl(await readFile(path, "utf8"));
}

// Uso directo para ver el AST: node compiler/parser.js contracts/operations.sdl
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error("Uso: node compiler/parser.js <archivo.sdl>");
    process.exit(1);
  }
  try {
    console.log(JSON.stringify(await parseSdlFile(file), null, 2));
  } catch (err) {
    console.error(err instanceof SdlSyntaxError ? `${file}: ${err.message}` : err.message);
    process.exit(1);
  }
}
