import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, createLineDecoder, validateRequest } from "../runtime/protocol.js";

test("encode termina en \\n y no deja saltos de línea internos", () => {
  const line = encode({ id: 1, params: ["a\nb"] });
  assert.equal(line.indexOf("\n"), line.length - 1);
});

test("une un mensaje que llega partido en varios trozos", () => {
  const lines = [];
  const feed = createLineDecoder((line) => lines.push(line));
  feed('{"id":1,"res');
  feed('ult":7}\n');
  assert.deepEqual(lines, ['{"id":1,"result":7}']);
});

test("separa dos mensajes que llegan pegados", () => {
  const lines = [];
  const feed = createLineDecoder((line) => lines.push(line));
  feed('{"id":1}\n{"id":2}\n');
  assert.deepEqual(lines, ['{"id":1}', '{"id":2}']);
});

test("ignora líneas vacías y quita el \\r de CRLF", () => {
  const lines = [];
  const feed = createLineDecoder((line) => lines.push(line));
  feed('\n{"id":1}\r\n\n');
  assert.deepEqual(lines, ['{"id":1}']);
});

test("validateRequest acepta una solicitud correcta", () => {
  const ok = { id: 1, nameObject: "Operaciones", nameMethod: "Sumar", params: [3, 4] };
  assert.equal(validateRequest(ok), null);
});

test("validateRequest rechaza solicitudes mal formadas", () => {
  assert.match(validateRequest([]), /objeto/);
  assert.match(validateRequest({ id: 0, nameObject: "A", nameMethod: "b", params: [] }), /'id'/);
  assert.match(validateRequest({ id: 1, nameMethod: "b", params: [] }), /'nameObject'/);
  assert.match(validateRequest({ id: 1, nameObject: "A", params: [] }), /'nameMethod'/);
  assert.match(validateRequest({ id: 1, nameObject: "A", nameMethod: "b", params: "x" }), /'params'/);
});
