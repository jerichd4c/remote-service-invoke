// Generador: convierte el AST del SDL en código JavaScript (todo lo verde del diagrama).
// No escribe en el disco: retorna una lista de { path, content } que rsic.js escribe.
//
//   AST ──▶ client/SocketClient.js     clase base del cliente (host y puerto del SDL)
//      ├──▶ client/Proxy<Clase>.js     un proxy por cada @class
//      ├──▶ client/ProxyCli.js         cliente definitivo: todos los métodos en una clase
//      ├──▶ server/ServerSocket.js     toProcess + reflexión + contrato del SDL
//      └──▶ server/main.js             registra un B.O por cada @class y arranca

import { readFileSync } from "node:fs";

export class GeneratorError extends Error {
  constructor(message) {
    super(message);
    this.name = "GeneratorError";
  }
}

// Plantillas de SocketClient y ServerSocket (código fijo con huecos {{...}})
const TEMPLATES = {
  socketClient: readFileSync(new URL("./templates/SocketClient.tpl", import.meta.url), "utf8"),
  serverSocket: readFileSync(new URL("./templates/ServerSocket.tpl", import.meta.url), "utf8"),
};

// Métodos que ya existen en SocketClient: si el SDL los declara, el proxy los pisaría.
const PROXY_RESERVED = new Set(["connect", "disconnect", "send"]);

// Nombres de clase que chocarían con lo generado (ProxyCli, ServerSocket, SocketClient)
const CLASS_RESERVED = new Set(["Cli", "ServerSocket", "SocketClient"]);

// Escribe un valor como literal de JS ("Operaciones" -> "\"Operaciones\"")
const literal = (value) => JSON.stringify(value);

const header = (source) =>
  `// Generado automáticamente por compiler/rsic.js desde ${source}.\n` +
  "// No editar a mano: los cambios se pierden al volver a compilar.";

// Rellena los huecos {{NOMBRE}} de una plantilla
function fillTemplate(template, values) {
  let code = template;
  for (const [key, value] of Object.entries(values)) {
    code = code.replaceAll(`{{${key}}}`, () => value);
  }
  const missing = code.match(/\{\{[A-Z_]+\}\}/);
  if (missing) throw new GeneratorError(`La plantilla tiene un hueco sin rellenar: ${missing[0]}`);
  return code;
}

// { name: "Sumar", params: [...], returns: "int" } -> "Sumar(int x, int y) : int"
function signature(method) {
  const params = method.params.map((p) => (p.type ? `${p.type} ${p.name}` : p.name)).join(", ");
  return `${method.name}(${params})${method.returns ? ` : ${method.returns}` : ""}`;
}

// El código de un método del proxy: arma el jsonData y lo envía
function methodCode(cls, method, { withClassName = false } = {}) {
  if (PROXY_RESERVED.has(method.name)) {
    throw new GeneratorError(
      `El método '${cls.name}.${method.name}' choca con un método de SocketClient (connect, disconnect, send)`,
    );
  }
  const args = method.params.map((p) => p.name).join(", ");
  return [
    `  // ${withClassName ? `${cls.name}.` : ""}${signature(method)}`,
    `  ${method.name}(${args}) {`,
    `    return this.send({ nameObject: ${literal(cls.name)}, nameMethod: ${literal(method.name)}, params: [${args}] });`,
    "  }",
  ].join("\n");
}

export function generate(ast, {
  source = "contrato.sdl",
  clientProtocolImport = "../../runtime/protocol.js",
  serverProtocolImport = "../../runtime/protocol.js",
  boImportDir = "../../server/bo",
} = {}) {
  for (const cls of ast.classes) {
    if (CLASS_RESERVED.has(cls.name)) {
      throw new GeneratorError(`'${cls.name}' es un nombre reservado por el generador y no puede usarse como clase`);
    }
  }

  return [
    { path: "client/SocketClient.js", content: generateSocketClient(ast, { source, protocolImport: clientProtocolImport }) },
    ...ast.classes.map((cls) => ({ path: `client/Proxy${cls.name}.js`, content: generateProxy(cls, { source }) })),
    { path: "client/ProxyCli.js", content: generateProxyCli(ast, { source }) },
    { path: "server/ServerSocket.js", content: generateServerSocket(ast, { source, protocolImport: serverProtocolImport }) },
    { path: "server/main.js", content: generateServerMain(ast, { source, boImportDir }) },
  ];
}

// SocketClient: la plantilla con el host y el puerto del SDL.
export function generateSocketClient(ast, { source, protocolImport }) {
  return fillTemplate(TEMPLATES.socketClient, {
    HEADER: header(source),
    PROTOCOL_IMPORT: literal(protocolImport),
    HOST: literal(ast.host),
    PORT: String(ast.port),
  });
}

// Proxy de una clase: hereda de SocketClient, con un método por cada método del SDL.
export function generateProxy(cls, { source }) {
  return `${header(source)}

import { SocketClient } from "./SocketClient.js";

// Proxy (stub) de la clase ${cls.name} del SDL.
export class Proxy${cls.name} extends SocketClient {
${cls.methods.map((m) => methodCode(cls, m)).join("\n\n")}
}
`;
}

// ProxyCli: el cliente definitivo. Reúne los métodos de todas las clases del SDL.
export function generateProxyCli(ast, { source }) {
  const owner = new Map(); // nombre de método -> clase que lo declara
  const methods = [];
  for (const cls of ast.classes) {
    for (const method of cls.methods) {
      if (owner.has(method.name)) {
        throw new GeneratorError(
          `El método '${method.name}' está en '${owner.get(method.name)}' y en '${cls.name}': ` +
          "ProxyCli no sabría a cuál llamar",
        );
      }
      owner.set(method.name, cls.name);
      methods.push(methodCode(cls, method, { withClassName: true }));
    }
  }

  return `${header(source)}

import { SocketClient } from "./SocketClient.js";

// Cliente definitivo: reúne en una sola clase los métodos de todas las clases del SDL.
//   let cli = new ProxyCli();
//   console.log(await cli.Sumar(3, 4));
export class ProxyCli extends SocketClient {
${methods.join("\n\n")}
}
`;
}

// ServerSocket: la plantilla con el host, el puerto y el contrato del SDL.
export function generateServerSocket(ast, { source, protocolImport }) {
  const contract = Object.fromEntries(
    ast.classes.map((cls) => [
      cls.name,
      Object.fromEntries(cls.methods.map((m) => [m.name, { params: m.params, returns: m.returns }])),
    ]),
  );

  return fillTemplate(TEMPLATES.serverSocket, {
    HEADER: header(source),
    PROTOCOL_IMPORT: literal(protocolImport),
    HOST: literal(ast.host),
    PORT: String(ast.port),
    CONTRACT: JSON.stringify(contract, null, 2),
  });
}

// main.js del servidor: importa el B.O de cada @class (server/bo/<Clase>.js) y arranca.
export function generateServerMain(ast, { source, boImportDir }) {
  const imports = ast.classes
    .map((cls) => `import { ${cls.name} } from ${literal(`${boImportDir}/${cls.name}.js`)};`)
    .join("\n");
  const objects = ast.classes.map((cls) => `    ${cls.name}: new ${cls.name}(),`).join("\n");

  return `${header(source)}

import { ServerSocket } from "./ServerSocket.js";
${imports}

// Un Business Object por cada @class del SDL (los escribe la persona en server/bo/)
const server = new ServerSocket({
  objects: {
${objects}
  },
});

try {
  await server.connect();
  console.log(\`[server] escuchando en \${server.host}:\${server.port} (Ctrl+C para salir)\`);
  console.log(\`[server] objetos registrados: \${[...server.objects.keys()].join(", ")}\`);
} catch (err) {
  console.error(\`[server] no se pudo iniciar: \${err.message}\`);
  process.exit(1);
}

process.on("SIGINT", async () => {
  console.log("\\n[server] cerrando...");
  await server.disconnect();
  process.exit(0);
});
`;
}
