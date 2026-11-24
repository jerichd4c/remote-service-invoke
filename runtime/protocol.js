// Reglas del protocolo RSI compartidas por cliente y servidor (ver docs/protocol.md).

export const ErrorCodes = Object.freeze({
  // Los envía el servidor
  PARSE_ERROR: "PARSE_ERROR",
  INVALID_REQUEST: "INVALID_REQUEST",
  OBJECT_NOT_FOUND: "OBJECT_NOT_FOUND",
  METHOD_NOT_FOUND: "METHOD_NOT_FOUND",
  INVALID_PARAMS: "INVALID_PARAMS",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  // Los genera el cliente (no viajan por la red)
  CONNECTION_ERROR: "CONNECTION_ERROR",
  TIMEOUT: "TIMEOUT",
});

// Error con un código del protocolo, para poder hacer `catch (e) { e.code }`.
export class RsiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "RsiError";
    this.code = code;
  }
}

// Convierte un mensaje en una línea lista para enviar por el socket.
export function encode(message) {
  return JSON.stringify(message) + "\n";
}

// Framing: TCP entrega trozos de texto arbitrarios. Esta función acumula los
// trozos y llama a onLine(linea) cada vez que se completa una línea.
// Si una línea supera maxLength caracteres, se descarta y se llama a onOverflow()
// (así un cliente no puede llenar la memoria mandando datos sin '\n').
export function createLineDecoder(onLine, { maxLength = Infinity, onOverflow = () => {} } = {}) {
  let buffer = "";
  return (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) !== -1) {
      if (index > maxLength) {
        buffer = "";
        onOverflow();
        return;
      }
      const line = buffer.slice(0, index).trim(); // trim también quita un \r final
      buffer = buffer.slice(index + 1);
      if (line) onLine(line); // las líneas vacías se ignoran
    }
    if (buffer.length > maxLength) {
      buffer = "";
      onOverflow();
    }
  };
}

// Validación contra los tipos del SDL (ya normalizados por el parser).
// type null = sin tipo en el SDL = acepta cualquier valor.
const TYPE_CHECKS = {
  int: (value) => Number.isInteger(value),
  float: (value) => typeof value === "number" && Number.isFinite(value),
  string: (value) => typeof value === "string",
  bool: (value) => typeof value === "boolean",
  void: (value) => value === undefined || value === null,
};

export function matchesType(type, value) {
  if (type === null) return true;
  return TYPE_CHECKS[type]?.(value) ?? false;
}

// Texto para mostrar un valor en un mensaje de error: null, "hola", 1.5, undefined...
export function describeValue(value) {
  return value === undefined ? "undefined" : JSON.stringify(value) ?? String(value);
}

// Revisa los params contra la firma del SDL. Retorna un texto con el problema, o null si están bien.
//   methodContract: { params: [{ name: "x", type: "int" }, ...], returns: "int" }
export function validateParams(methodName, methodContract, params) {
  const expected = methodContract.params;
  if (params.length !== expected.length) {
    return `'${methodName}' espera ${expected.length} parámetro(s) y recibió ${params.length}`;
  }
  for (let i = 0; i < expected.length; i++) {
    const { name, type } = expected[i];
    if (!matchesType(type, params[i])) {
      return `El parámetro '${name}' de '${methodName}' debe ser ${type} y se recibió ${describeValue(params[i])}`;
    }
  }
  return null;
}

// Revisa la forma de una solicitud. Retorna un texto con el problema, o null si está bien.
export function validateRequest(request) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) {
    return "La solicitud debe ser un objeto JSON";
  }
  if (!Number.isInteger(request.id) || request.id <= 0) {
    return "'id' debe ser un entero mayor que 0";
  }
  if (typeof request.nameObject !== "string" || request.nameObject === "") {
    return "'nameObject' debe ser un string no vacío";
  }
  if (typeof request.nameMethod !== "string" || request.nameMethod === "") {
    return "'nameMethod' debe ser un string no vacío";
  }
  if (!Array.isArray(request.params)) {
    return "'params' debe ser un array";
  }
  return null;
}

export function successResponse(id, result) {
  return { id, result: result === undefined ? null : result };
}

export function errorResponse(id, code, message) {
  return { id, error: { code, message } };
}
