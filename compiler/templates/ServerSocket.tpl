{{HEADER}}

import net from "node:net";
import {
  encode,
  createLineDecoder,
  validateRequest,
  validateParams,
  matchesType,
  describeValue,
  successResponse,
  errorResponse,
  RsiError,
  ErrorCodes,
} from {{PROTOCOL_IMPORT}};

// Datos del SDL: dónde escuchar y qué se puede invocar (clases, métodos y tipos)
export const SDL_HOST = {{HOST}};
export const SDL_PORT = {{PORT}};
export const SDL_CONTRACT = {{CONTRACT}};

// Servidor del diagrama: recibe solicitudes, las procesa con toProcess()
// (reflexión sobre los Business Objects registrados) y responde.
export class ServerSocket {
  // objects:  { NombreDeClase: instanciaDelBusinessObject, ... }
  // contract: por defecto el del SDL. Con contrato, el servidor sólo acepta lo declarado
  //           ahí y valida los tipos de params y resultados. Con null, no valida contra el SDL.
  // maxMessageLength: tamaño máximo de una línea; si se supera, se cierra la conexión.
  constructor({
    host = SDL_HOST,
    port = SDL_PORT,
    objects = {},
    contract = SDL_CONTRACT,
    maxMessageLength = 1_000_000,
  } = {}) {
    this.host = host;
    this.port = port;
    this.objects = new Map(Object.entries(objects)); // registro: nombre -> instancia
    this.contract = contract;
    this.maxMessageLength = maxMessageLength;
    this.server = null;
    this.connections = new Set();
  }

  // Revisa el contrato y empieza a escuchar en host:port.
  async connect() {
    this.#checkContract(); // si los B.O no cumplen el SDL, el servidor no arranca

    await new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => this.#handleConnection(socket));
      this.server.once("error", reject); // ej. EADDRINUSE: el puerto ya está ocupado
      this.server.listen(this.port, this.host, () => {
        this.port = this.server.address().port; // por si se pidió el puerto 0 (aleatorio)
        resolve();
      });
    });
  }

  // Deja de escuchar y cierra las conexiones abiertas.
  disconnect() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      for (const socket of this.connections) socket.destroy();
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }

  // Reflexión: con los nombres que llegan como texto se busca el objeto y el
  // método en tiempo de ejecución, y se invoca con los params.
  async toProcess({ nameObject, nameMethod, params }) {
    // 0. Con contrato: sólo se acepta lo declarado en el SDL, con los tipos correctos
    const methodContract = this.contract ? this.#lookupContract(nameObject, nameMethod, params) : null;

    // 1. Buscar el objeto en el registro (un Map: "toString" o "__proto__" no existen ahí)
    const target = this.objects.get(nameObject);
    if (!target) {
      throw new RsiError(ErrorCodes.OBJECT_NOT_FOUND, `No existe el objeto '${nameObject}'`);
    }

    // 2. Buscar el método: sólo los declarados en la propia clase del B.O,
    //    nunca "constructor" ni lo heredado de Object (toString, __proto__, ...)
    const prototype = Object.getPrototypeOf(target);
    const method = prototype[nameMethod];
    if (nameMethod === "constructor" || !Object.hasOwn(prototype, nameMethod) || typeof method !== "function") {
      throw new RsiError(
        ErrorCodes.METHOD_NOT_FOUND,
        `La clase '${nameObject}' no tiene el método '${nameMethod}'`,
      );
    }

    // 3. Revisar la cantidad de parámetros
    if (params.length !== method.length) {
      throw new RsiError(
        ErrorCodes.INVALID_PARAMS,
        `'${nameMethod}' espera ${method.length} parámetro(s) y recibió ${params.length}`,
      );
    }

    // 4. Invocar: equivale a target.Sumar(3, 4)
    const result = await method.apply(target, params);

    // 5. Con contrato: el resultado también tiene que cumplir el tipo de retorno del SDL
    if (methodContract && !matchesType(methodContract.returns, result)) {
      throw new RsiError(
        ErrorCodes.INTERNAL_ERROR,
        `'${nameObject}.${nameMethod}' devolvió ${describeValue(result)} y el SDL dice que retorna ${methodContract.returns}`,
      );
    }
    return result;
  }

  // Busca la firma del método en el contrato y valida los params contra ella.
  #lookupContract(nameObject, nameMethod, params) {
    // Object.hasOwn: el contrato es un objeto común, y "toString" existe en él por herencia
    const classContract = Object.hasOwn(this.contract, nameObject) ? this.contract[nameObject] : null;
    if (!classContract) {
      throw new RsiError(ErrorCodes.OBJECT_NOT_FOUND, `No existe el objeto '${nameObject}'`);
    }

    const methodContract = Object.hasOwn(classContract, nameMethod) ? classContract[nameMethod] : null;
    if (!methodContract) {
      throw new RsiError(
        ErrorCodes.METHOD_NOT_FOUND,
        `La clase '${nameObject}' no tiene el método '${nameMethod}'`,
      );
    }

    const problem = validateParams(nameMethod, methodContract, params);
    if (problem) throw new RsiError(ErrorCodes.INVALID_PARAMS, problem);

    return methodContract;
  }

  // Al arrancar: cada clase y método del SDL tiene que existir en los B.O registrados.
  #checkContract() {
    if (!this.contract) return;
    const problems = [];

    for (const [className, methods] of Object.entries(this.contract)) {
      const target = this.objects.get(className);
      if (!target) {
        problems.push(`la clase '${className}' del SDL no tiene un Business Object registrado`);
        continue;
      }
      const prototype = Object.getPrototypeOf(target);
      for (const [methodName, { params }] of Object.entries(methods)) {
        const method = Object.hasOwn(prototype, methodName) ? prototype[methodName] : undefined;
        if (typeof method !== "function") {
          problems.push(`'${className}.${methodName}' está en el SDL pero no en el Business Object`);
        } else if (method.length !== params.length) {
          problems.push(
            `'${className}.${methodName}' recibe ${method.length} parámetro(s) en el B.O y ${params.length} en el SDL`,
          );
        }
      }
    }

    if (problems.length > 0) {
      throw new Error(`Los Business Objects no cumplen el contrato:\n  - ${problems.join("\n  - ")}`);
    }
  }

  #handleConnection(socket) {
    const label = `${socket.remoteAddress}:${socket.remotePort}`;
    this.connections.add(socket);
    socket.setEncoding("utf8");
    console.log(`[server] cliente conectado ${label}`);

    const onLine = async (line) => {
      const response = await this.#handleLine(line);
      if (socket.writable) socket.write(encode(response));
    };

    // Mensaje demasiado grande: se avisa con un error y se cierra la conexión
    const onOverflow = () => {
      if (!socket.writable) return;
      console.error(`[server] ${label} superó ${this.maxMessageLength} caracteres en un mensaje: se cierra la conexión`);
      socket.end(encode(errorResponse(
        null,
        ErrorCodes.INVALID_REQUEST,
        `El mensaje supera el máximo de ${this.maxMessageLength} caracteres`,
      )));
    };

    socket.on("data", createLineDecoder(onLine, { maxLength: this.maxMessageLength, onOverflow }));

    socket.on("error", (err) => console.error(`[server] error en ${label}: ${err.message}`));

    socket.on("close", () => {
      this.connections.delete(socket);
      console.log(`[server] cliente desconectado ${label}`);
    });
  }

  // Convierte una línea recibida en la respuesta que hay que devolver.
  async #handleLine(line) {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      return errorResponse(null, ErrorCodes.PARSE_ERROR, "La solicitud no es JSON válido");
    }

    const problem = validateRequest(request);
    if (problem) {
      const id = Number.isInteger(request?.id) ? request.id : null;
      return errorResponse(id, ErrorCodes.INVALID_REQUEST, problem);
    }

    try {
      const result = await this.toProcess(request);
      return successResponse(request.id, result);
    } catch (err) {
      if (err instanceof RsiError) return errorResponse(request.id, err.code, err.message);
      return errorResponse(request.id, ErrorCodes.INTERNAL_ERROR, err.message);
    }
  }
}
