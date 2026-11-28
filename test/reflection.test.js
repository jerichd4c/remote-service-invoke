import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { ServerSocket } from "../generated/server/ServerSocket.js";
import { ErrorCodes } from "../runtime/protocol.js";
import { Operaciones } from "../server/bo/Operaciones.js";
import { Message } from "../server/bo/Message.js";
import { ProxyOperaciones } from "../generated/client/ProxyOperaciones.js";

// Un B.O que falla, para probar INTERNAL_ERROR
class Fallador {
  Romper() {
    throw new Error("algo salió mal");
  }
}

const objects = {
  Operaciones: new Operaciones(),
  Message: new Message(),
  Fallador: new Fallador(),
};

// Ayuda: comprueba que una Promise falle con un código del protocolo
async function rejectsWith(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    return true;
  });
}

describe("toProcess (reflexión, sin red)", () => {
  const server = new ServerSocket({ objects, contract: null }); // sin contrato: sólo reflexión
  const call = (nameObject, nameMethod, params) => server.toProcess({ nameObject, nameMethod, params });

  test("invoca el método del B.O y retorna su resultado", async () => {
    assert.equal(await call("Operaciones", "Sumar", [3, 4]), 7);
    assert.equal(await call("Operaciones", "Restar", [10, 4]), 6);
  });

  test("un método sin return da undefined (en la respuesta será null)", async () => {
    assert.equal(await call("Message", "showMessage", ["hola"]), undefined);
  });

  test("objeto inexistente -> OBJECT_NOT_FOUND", async () => {
    await rejectsWith(call("Calculadora", "Sumar", [1, 2]), ErrorCodes.OBJECT_NOT_FOUND);
    await rejectsWith(call("toString", "call", []), ErrorCodes.OBJECT_NOT_FOUND);
    await rejectsWith(call("__proto__", "constructor", []), ErrorCodes.OBJECT_NOT_FOUND);
  });

  test("método inexistente o interno -> METHOD_NOT_FOUND", async () => {
    await rejectsWith(call("Operaciones", "Multiplicar", [2, 3]), ErrorCodes.METHOD_NOT_FOUND);
    await rejectsWith(call("Operaciones", "sumar", [2, 3]), ErrorCodes.METHOD_NOT_FOUND);
    await rejectsWith(call("Operaciones", "constructor", []), ErrorCodes.METHOD_NOT_FOUND);
    await rejectsWith(call("Operaciones", "toString", []), ErrorCodes.METHOD_NOT_FOUND);
    await rejectsWith(call("Operaciones", "__proto__", []), ErrorCodes.METHOD_NOT_FOUND);
  });

  test("cantidad de parámetros incorrecta -> INVALID_PARAMS", async () => {
    await rejectsWith(call("Operaciones", "Sumar", [3]), ErrorCodes.INVALID_PARAMS);
    await rejectsWith(call("Operaciones", "Sumar", [1, 2, 3]), ErrorCodes.INVALID_PARAMS);
  });
});

describe("de punta a punta (proxy -> red -> servidor -> B.O)", () => {
  const server = new ServerSocket({ host: "localhost", port: 0, objects, contract: null }); // puerto 0 = uno libre al azar
  let cli;

  before(async () => {
    await server.connect();
    cli = new ProxyOperaciones({ port: server.port });
  });

  after(async () => {
    await cli.disconnect();
    await server.disconnect();
  });

  test("cli.Sumar(3, 4) retorna 7", async () => {
    assert.equal(await cli.Sumar(3, 4), 7);
  });

  test("varias llamadas a la vez reciben cada una su resultado", async () => {
    const resultados = await Promise.all([cli.Sumar(1, 1), cli.Restar(9, 4), cli.Sumar(10, 20)]);
    assert.deepEqual(resultados, [2, 5, 30]);
  });

  test("los errores del servidor llegan como excepción con su código", async () => {
    await rejectsWith(
      cli.send({ nameObject: "Operaciones", nameMethod: "Sumar", params: [3] }),
      ErrorCodes.INVALID_PARAMS,
    );
    await rejectsWith(
      cli.send({ nameObject: "Operaciones", nameMethod: "Multiplicar", params: [2, 3] }),
      ErrorCodes.METHOD_NOT_FOUND,
    );
  });

  test("una excepción dentro del B.O llega como INTERNAL_ERROR", async () => {
    await rejectsWith(
      cli.send({ nameObject: "Fallador", nameMethod: "Romper", params: [] }),
      ErrorCodes.INTERNAL_ERROR,
    );
  });
});
