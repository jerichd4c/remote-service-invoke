import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { matchesType, validateParams, createLineDecoder, ErrorCodes } from "../runtime/protocol.js";
import { ServerSocket } from "../runtime/ServerSocket.js";
import { Operaciones } from "../server/bo/Operaciones.js";
import { Message } from "../server/bo/Message.js";
import { contract } from "../generated/server/config.js";
import { ProxyOperaciones } from "../generated/client/ProxyOperaciones.js";

// Comprueba que una Promise falle con un código del protocolo (y opcionalmente un mensaje)
async function rejectsWith(promise, code, message = /./) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    assert.match(err.message, message);
    return true;
  });
}

describe("matchesType", () => {
  test("int: sólo enteros", () => {
    assert.ok(matchesType("int", 3));
    assert.ok(matchesType("int", -7));
    for (const v of [1.5, "3", null, true, undefined, [3]]) assert.ok(!matchesType("int", v), `${v}`);
  });

  test("float: cualquier número finito", () => {
    assert.ok(matchesType("float", 3));
    assert.ok(matchesType("float", 3.5));
    for (const v of [Infinity, NaN, "3.5", null]) assert.ok(!matchesType("float", v), `${v}`);
  });

  test("string, bool y void", () => {
    assert.ok(matchesType("string", "hola"));
    assert.ok(!matchesType("string", 3));
    assert.ok(matchesType("bool", false));
    assert.ok(!matchesType("bool", 0));
    assert.ok(matchesType("void", undefined));
    assert.ok(matchesType("void", null));
    assert.ok(!matchesType("void", 0));
  });

  test("sin tipo (null) acepta cualquier valor", () => {
    for (const v of [1, "a", null, true, [1], { a: 1 }]) assert.ok(matchesType(null, v));
  });
});

describe("validateParams", () => {
  const sumar = { params: [{ name: "x", type: "int" }, { name: "y", type: "int" }], returns: "int" };

  test("params correctos -> null", () => {
    assert.equal(validateParams("Sumar", sumar, [3, 4]), null);
  });

  test("cantidad incorrecta", () => {
    assert.match(validateParams("Sumar", sumar, [3]), /espera 2 parámetro\(s\) y recibió 1/);
  });

  test("tipo incorrecto: dice qué parámetro y qué se recibió", () => {
    assert.equal(validateParams("Sumar", sumar, [3, null]), "El parámetro 'y' de 'Sumar' debe ser int y se recibió null");
    assert.match(validateParams("Sumar", sumar, [3, "4"]), /'y' .* debe ser int y se recibió "4"/);
    assert.match(validateParams("Sumar", sumar, [1.5, 2]), /'x' .* debe ser int y se recibió 1\.5/);
  });
});

describe("createLineDecoder con límite de tamaño", () => {
  test("llama a onOverflow si llegan demasiados datos sin '\\n'", () => {
    let overflows = 0;
    const lines = [];
    const feed = createLineDecoder((l) => lines.push(l), { maxLength: 10, onOverflow: () => overflows++ });
    feed("12345");
    feed("678901234"); // 14 caracteres sin '\n'
    assert.equal(overflows, 1);
    feed("ok\n"); // después del desborde, el buffer quedó vacío
    assert.deepEqual(lines, ["ok"]);
  });

  test("también si una línea completa es más larga que el máximo", () => {
    let overflows = 0;
    const feed = createLineDecoder(() => assert.fail("no debería entregar la línea"), {
      maxLength: 5,
      onOverflow: () => overflows++,
    });
    feed("1234567890\n");
    assert.equal(overflows, 1);
  });
});

// B.O de prueba con un método fuera del SDL y otro que no cumple su tipo de retorno
class OperacionesTramposas {
  Sumar(x, y) {
    return x + y;
  }

  Restar(x, y) {
    return `${x - y}`; // devuelve un string aunque el SDL dice int
  }

  Dividir(x, y) {
    return x / y;
  }

  Secreto() {
    return "esto no está en el SDL";
  }
}

describe("toProcess con contrato", () => {
  const server = new ServerSocket({
    contract,
    objects: { Operaciones: new OperacionesTramposas(), Message: new Message() },
  });
  const call = (nameObject, nameMethod, params) => server.toProcess({ nameObject, nameMethod, params });

  test("llamadas válidas funcionan", async () => {
    assert.equal(await call("Operaciones", "Sumar", [3, 4]), 7);
    assert.equal(await call("Operaciones", "Dividir", [7, 2]), 3.5);
    assert.equal(await call("Message", "showMessage", [{ cualquier: "cosa" }]), undefined);
  });

  test("tipos incorrectos -> INVALID_PARAMS", async () => {
    await rejectsWith(call("Operaciones", "Sumar", [3, null]), ErrorCodes.INVALID_PARAMS, /'y'.*int.*null/);
    await rejectsWith(call("Operaciones", "Sumar", [3, "4"]), ErrorCodes.INVALID_PARAMS);
    await rejectsWith(call("Operaciones", "Dividir", [1.5, 2]), ErrorCodes.INVALID_PARAMS);
  });

  test("un método del B.O que no está en el SDL -> METHOD_NOT_FOUND", async () => {
    await rejectsWith(call("Operaciones", "Secreto", []), ErrorCodes.METHOD_NOT_FOUND);
  });

  test("nombres heredados del objeto contrato -> OBJECT_NOT_FOUND / METHOD_NOT_FOUND", async () => {
    await rejectsWith(call("toString", "call", []), ErrorCodes.OBJECT_NOT_FOUND);
    await rejectsWith(call("Operaciones", "hasOwnProperty", ["x"]), ErrorCodes.METHOD_NOT_FOUND);
  });

  test("un resultado que no cumple el tipo de retorno -> INTERNAL_ERROR", async () => {
    await rejectsWith(call("Operaciones", "Restar", [10, 4]), ErrorCodes.INTERNAL_ERROR, /devolvió "6".*retorna int/);
  });
});

describe("chequeo del contrato al arrancar", () => {
  const sdlContract = {
    Calc: { Sumar: { params: [{ name: "x", type: "int" }, { name: "y", type: "int" }], returns: "int" } },
  };

  test("falta el Business Object de una clase del SDL", async () => {
    const server = new ServerSocket({ port: 0, contract: sdlContract, objects: {} });
    await assert.rejects(server.connect(), /'Calc' del SDL no tiene un Business Object/);
  });

  test("falta un método del SDL en el Business Object", async () => {
    class Calc {}
    const server = new ServerSocket({ port: 0, contract: sdlContract, objects: { Calc: new Calc() } });
    await assert.rejects(server.connect(), /'Calc\.Sumar' está en el SDL pero no en el Business Object/);
  });

  test("la cantidad de parámetros no coincide", async () => {
    class Calc {
      Sumar(x) {
        return x;
      }
    }
    const server = new ServerSocket({ port: 0, contract: sdlContract, objects: { Calc: new Calc() } });
    await assert.rejects(server.connect(), /recibe 1 parámetro\(s\) en el B\.O y 2 en el SDL/);
  });
});

describe("de punta a punta con el contrato real", () => {
  const server = new ServerSocket({
    host: "localhost",
    port: 0,
    contract,
    maxMessageLength: 1000,
    objects: { Operaciones: new Operaciones(), Message: new Message() },
  });
  let cli;

  before(async () => {
    await server.connect();
    cli = new ProxyOperaciones({ port: server.port });
  });

  after(async () => {
    await cli.disconnect();
    await server.disconnect();
  });

  test("cli.Sumar(3) y cli.Dividir(5) ya no devuelven valores falsos", async () => {
    await rejectsWith(cli.Sumar(3), ErrorCodes.INVALID_PARAMS, /'y'.*int.*null/);
    await rejectsWith(cli.Dividir(5), ErrorCodes.INVALID_PARAMS, /'y'.*int.*null/);
  });

  test("las llamadas válidas siguen funcionando", async () => {
    assert.equal(await cli.Sumar(3, 4), 7);
    assert.equal(await cli.Dividir(7, 2), 3.5);
    await rejectsWith(cli.Dividir(5, 0), ErrorCodes.INTERNAL_ERROR, /dividir por cero/);
  });

  test("un mensaje demasiado grande recibe INVALID_REQUEST y se cierra la conexión", async () => {
    const reply = await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: "localhost", port: server.port });
      let data = "";
      socket.setEncoding("utf8");
      socket.on("connect", () => socket.write("x".repeat(5000))); // sin '\n'
      socket.on("data", (chunk) => (data += chunk));
      socket.on("close", () => resolve(data));
      socket.on("error", reject);
    });
    const response = JSON.parse(reply.trim());
    assert.equal(response.id, null);
    assert.equal(response.error.code, ErrorCodes.INVALID_REQUEST);
    assert.match(response.error.message, /supera el máximo de 1000/);
  });
});
