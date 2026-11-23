// Generador: convierte el AST del SDL en código JavaScript.
// No toca el disco: retorna una lista de { path, content } que rsic.js escribe.
//
//   AST ──▶ client/Proxy<Clase>.js   (un proxy por cada @class)
//      └──▶ server/config.js         (host, puerto y contrato para el servidor)

export class GeneratorError extends Error {
  constructor(message) {
    super(message);
    this.name = "GeneratorError";
  }
}

// Métodos que ya existen en SocketClient: si el SDL los declara, el proxy los pisaría.
const PROXY_RESERVED = new Set(["connect", "disconnect", "send"]);

// Escribe un valor como literal de JS ("Operaciones" -> "\"Operaciones\"")
const literal = (value) => JSON.stringify(value);

const header = (source) =>
  `// Generado automáticamente por compiler/rsic.js desde ${source}.\n` +
  "// No editar a mano: los cambios se pierden al volver a compilar.\n";

// { name: "Sumar", params: [...], returns: "int" } -> "Sumar(int x, int y) : int"
function signature(method) {
  const params = method.params.map((p) => (p.type ? `${p.type} ${p.name}` : p.name)).join(", ");
  return `${method.name}(${params})${method.returns ? ` : ${method.returns}` : ""}`;
}

export function generate(ast, { source = "contrato.sdl", runtimeImport = "../../runtime/SocketClient.js" } = {}) {
  const files = ast.classes.map((cls) => ({
    path: `client/Proxy${cls.name}.js`,
    content: generateProxy(ast, cls, { source, runtimeImport }),
  }));
  files.push({ path: "server/config.js", content: generateServerConfig(ast, { source }) });
  return files;
}

// Proxy del cliente: una clase que hereda de SocketClient con un método por cada método del SDL.
export function generateProxy(ast, cls, { source, runtimeImport }) {
  const methods = cls.methods.map((method) => {
    if (PROXY_RESERVED.has(method.name)) {
      throw new GeneratorError(
        `El método '${cls.name}.${method.name}' choca con un método de SocketClient (connect, disconnect, send)`,
      );
    }
    const args = method.params.map((p) => p.name).join(", ");
    return [
      `  // ${signature(method)}`,
      `  ${method.name}(${args}) {`,
      `    return this.send({ nameObject: ${literal(cls.name)}, nameMethod: ${literal(method.name)}, params: [${args}] });`,
      "  }",
    ].join("\n");
  });

  return `${header(source)}
import { SocketClient } from ${literal(runtimeImport)};

// Proxy (stub) de la clase ${cls.name} del SDL.
export class Proxy${cls.name} extends SocketClient {
  constructor(options = {}) {
    super({ host: ${literal(ast.host)}, port: ${ast.port}, ...options });
  }

${methods.join("\n\n")}
}
`;
}

// Config del servidor: dónde escuchar y el contrato completo (lo usa la validación de la Fase 6).
export function generateServerConfig(ast, { source }) {
  const contract = Object.fromEntries(
    ast.classes.map((cls) => [
      cls.name,
      Object.fromEntries(cls.methods.map((m) => [m.name, { params: m.params, returns: m.returns }])),
    ]),
  );

  return `${header(source)}
// Datos del contrato para el servidor: dónde escuchar y qué se puede invocar.
export const host = ${literal(ast.host)};
export const port = ${ast.port};

export const contract = ${JSON.stringify(contract, null, 2)};
`;
}
