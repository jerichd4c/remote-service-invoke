import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseSdl, parseSdlFile, SdlSyntaxError } from "../compiler/parser.js";

// Construye un SDL a partir de líneas (más fácil de leer en los tests)
const sdl = (...lines) => lines.join("\n");

// Comprueba que el SDL falle en una línea concreta y con un mensaje que contenga `texto`
function failsAt(text, line, texto) {
  assert.throws(() => parseSdl(text), (err) => {
    assert.ok(err instanceof SdlSyntaxError, `se esperaba SdlSyntaxError y llegó ${err.name}`);
    assert.equal(err.line, line);
    assert.match(err.message, texto);
    return true;
  });
}

describe("SDL válido", () => {
  test("el contrato del proyecto produce el AST esperado", async () => {
    const ast = await parseSdlFile(new URL("../contracts/operations.sdl", import.meta.url));
    assert.deepEqual(ast, {
      host: "localhost",
      port: 2000,
      classes: [
        {
          name: "Operaciones",
          methods: [
            { name: "Sumar", params: [{ name: "x", type: "int" }, { name: "y", type: "int" }], returns: "int" },
            { name: "Restar", params: [{ name: "x", type: "int" }, { name: "y", type: "int" }], returns: "int" },
            { name: "Dividir", params: [{ name: "x", type: "int" }, { name: "y", type: "int" }], returns: "float" },
          ],
        },
        {
          name: "Message",
          methods: [{ name: "showMessage", params: [{ name: "m", type: null }], returns: null }],
        },
      ],
    });
  });

  test("acepta CRLF, líneas vacías, comentarios y espacios extra", () => {
    const text = "# contrato de prueba\r\n\r\n@host : srv\r\n  @port:  3000  \r\n@class A\r\n@method\r\n  f( ) : void\r\n@endClass\r\n@endHost\r\n";
    assert.deepEqual(parseSdl(text), {
      host: "srv",
      port: 3000,
      classes: [{ name: "A", methods: [{ name: "f", params: [], returns: "void" }] }],
    });
  });

  test("normaliza los sinónimos de tipos", () => {
    const ast = parseSdl(sdl(
      "@host:h", "@port:1",
      "@class A", "@method", "f(integer a, number b, boolean c, string d) : float", "@endClass",
      "@endHost",
    ));
    assert.deepEqual(ast.classes[0].methods[0].params.map((p) => p.type), ["int", "float", "bool", "string"]);
    assert.equal(ast.classes[0].methods[0].returns, "float");
  });
});

describe("errores de estructura", () => {
  test("archivo vacío", () => {
    failsAt("\n\n", 3, /falta '@host'/);
  });

  test("contenido antes de @host", () => {
    failsAt(sdl("@port:2000"), 1, /se esperaba '@host/);
  });

  test("falta @port", () => {
    failsAt(sdl("@host:h", "@class A", "@method", "f()", "@endClass", "@endHost"), 6, /falta '@port'/);
  });

  test("@port repetido o fuera de rango", () => {
    failsAt(sdl("@host:h", "@port:1", "@port:2"), 3, /repetido/);
    failsAt(sdl("@host:h", "@port:70000"), 2, /fuera de rango/);
  });

  test("host sin clases", () => {
    failsAt(sdl("@host:h", "@port:1", "@endHost"), 3, /ninguna clase/);
  });

  test("falta @endClass", () => {
    failsAt(sdl("@host:h", "@port:1", "@class A", "@method", "f()", "@endHost"), 6, /falta '@endClass'.*'A'/);
    failsAt(sdl("@host:h", "@port:1", "@class A", "@method", "f()"), 5, /falta '@endClass'/);
  });

  test("falta @endHost", () => {
    failsAt(sdl("@host:h", "@port:1", "@class A", "@method", "f()", "@endClass"), 6, /falta '@endHost'/);
  });

  test("contenido después de @endHost", () => {
    failsAt(sdl("@host:h", "@port:1", "@class A", "@method", "f()", "@endClass", "@endHost", "@class B"), 8, /después de '@endHost'/);
  });

  test("método antes de @method", () => {
    failsAt(sdl("@host:h", "@port:1", "@class A", "f()"), 4, /se esperaba '@method'/);
  });

  test("clase sin métodos", () => {
    failsAt(sdl("@host:h", "@port:1", "@class A", "@method", "@endClass"), 5, /no tiene métodos/);
  });

  test("clase repetida", () => {
    failsAt(sdl("@host:h", "@port:1", "@class A", "@method", "f()", "@endClass", "@class A"), 7, /'A' está repetida/);
  });
});

describe("errores en las firmas de métodos", () => {
  const conMetodo = (...firmas) => sdl("@host:h", "@port:1", "@class A", "@method", ...firmas, "@endClass", "@endHost");

  test("firma mal escrita", () => {
    failsAt(conMetodo("Sumar(int x, int y"), 5, /firma de método inválida/);
  });

  test("tipo de parámetro desconocido", () => {
    failsAt(conMetodo("f(entero x)"), 5, /tipo desconocido 'entero'/);
  });

  test("tipo de retorno desconocido", () => {
    failsAt(conMetodo("f(int x) : entero"), 5, /tipo de retorno desconocido 'entero'/);
  });

  test("parámetro inválido o repetido", () => {
    failsAt(conMetodo("f(int x y)"), 5, /parámetro inválido/);
    failsAt(conMetodo("f(int x,)"), 5, /parámetro inválido/);
    failsAt(conMetodo("f(int x, int x)"), 5, /'x' está repetido/);
  });

  test("método repetido", () => {
    failsAt(conMetodo("f()", "f(int a)"), 6, /'f' está repetido/);
  });

  test("nombres reservados que la reflexión no debe exponer", () => {
    failsAt(conMetodo("constructor()"), 5, /reservado/);
    failsAt(conMetodo("toString()"), 5, /reservado/);
    failsAt(conMetodo("__proto__()"), 5, /reservado/);
  });
});
