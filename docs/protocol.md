# Protocolo RSI

Este documento define cómo se comunican el cliente (`SocketClient` y los proxies) y el servidor (`ServerSocket`). Si los dos lados respetan esta especificación, pueden implementarse por separado.

## 1. Transporte

| Aspecto | Decisión |
|---|---|
| Transporte | TCP |
| Dirección | `@host` y `@port` del contrato SDL (por defecto `localhost:2000`) |
| Codificación | UTF-8 |
| Conexión | **Persistente**: el cliente abre una conexión y puede enviar muchas solicitudes por ella |
| Formato | JSON |
| Framing | **Un mensaje JSON por línea** (NDJSON), terminado en `\n` |

### ¿Por qué hace falta framing?

TCP entrega un **flujo de bytes**, no mensajes separados. Un `write()` del cliente puede llegar al servidor partido en varios trozos, y dos `write()` seguidos pueden llegar pegados en un solo trozo.

La regla es esta: **cada mensaje termina en `\n`**. El receptor acumula los bytes en un buffer y, cada vez que encuentra un `\n`, corta ahí y parsea esa línea como un mensaje completo.

Esto es seguro porque `JSON.stringify` nunca produce un salto de línea literal: si un string contiene `\n`, lo escribe escapado como `\\n`.

## 2. Solicitud (cliente → servidor)

```json
{"id":1,"nameObject":"Operaciones","nameMethod":"Sumar","params":[3,4]}
```

| Campo | Tipo | Obligatorio | Descripción |
|---|---|---|---|
| `id` | entero > 0 | sí | Identificador de la solicitud, **único dentro de la conexión**. El cliente usa un contador que empieza en 1. |
| `nameObject` | string | sí | Nombre de la clase **tal como está en el SDL** (`"Operaciones"`). |
| `nameMethod` | string | sí | Nombre del método **tal como está en el SDL** (`"Sumar"`). |
| `params` | array | sí | Argumentos **en el mismo orden** que en el SDL. `[]` si el método no recibe parámetros. |

> **Los nombres distinguen mayúsculas.** `"Sumar"` y `"sumar"` son métodos distintos. El código de ejemplo del diagrama usa `"sumar"`, pero en este protocolo se usa exactamente el nombre declarado en el SDL.

## 3. Respuesta (servidor → cliente)

Cada respuesta lleva el **mismo `id`** de la solicitud que contesta y **exactamente uno** de estos dos campos: `result` o `error`.

### Éxito

```json
{"id":1,"result":7}
```

Si el método no retorna nada (por ejemplo `showMessage`), la respuesta es `"result": null`.

### Error

```json
{"id":1,"error":{"code":"METHOD_NOT_FOUND","message":"La clase 'Operaciones' no tiene el método 'Multiplicar'"}}
```

| Campo | Tipo | Descripción |
|---|---|---|
| `error.code` | string | Uno de los códigos de la tabla de abajo. Sirve para que el programa decida qué hacer. |
| `error.message` | string | Texto legible para humanos. Puede cambiar, así que el programa no debe depender de él. |

## 4. Códigos de error

### Los envía el servidor

| Código | Cuándo ocurre | `id` en la respuesta |
|---|---|---|
| `PARSE_ERROR` | La línea recibida no es JSON válido | `null` (no se pudo leer) |
| `INVALID_REQUEST` | Es JSON, pero falta un campo o tiene un tipo incorrecto. También si la línea supera el tamaño máximo (ver regla 7) | el `id` si se pudo leer, si no `null` |
| `OBJECT_NOT_FOUND` | `nameObject` no es una clase del SDL | el de la solicitud |
| `METHOD_NOT_FOUND` | `nameMethod` no es un método de esa clase en el SDL | el de la solicitud |
| `INVALID_PARAMS` | La cantidad o el tipo de los `params` no coincide con el SDL | el de la solicitud |
| `INTERNAL_ERROR` | El Business Object lanzó una excepción, o devolvió un valor que no cumple el tipo de retorno del SDL | el de la solicitud |

### Los genera el cliente (no viajan por la red)

| Código | Cuándo ocurre |
|---|---|
| `CONNECTION_ERROR` | No se pudo conectar, o la conexión se cerró con solicitudes pendientes |
| `TIMEOUT` | Pasó el tiempo límite sin respuesta para ese `id` |

En el cliente, un `error` se convierte en una excepción. Así quien llama puede usar `try/catch`:

```js
try {
  await cli.Sumar(3, "hola");
} catch (e) {
  console.log(e.code); // "INVALID_PARAMS"
}
```

## 5. Tipos del SDL y su equivalente en JSON

| Tipo en el SDL | Valor JSON aceptado | Validación |
|---|---|---|
| `int`, `integer` | número entero | `Number.isInteger(v)` |
| `float`, `number` | número finito | `typeof v === "number" && Number.isFinite(v)` |
| `string` | string | `typeof v === "string"` |
| `bool`, `boolean` | `true` / `false` | `typeof v === "boolean"` |
| `void` (sólo como retorno) | `null` | el método no retorna nada |
| sin tipo (ej. `showMessage(m)`) | cualquier valor JSON | no se valida |

El servidor valida los tipos en los dos sentidos:

- **Parámetros:** antes de invocar el método. Si no cumplen el SDL, responde `INVALID_PARAMS` y el Business Object no se ejecuta.
- **Resultado:** después de invocar el método. Si el Business Object devuelve algo que no cumple el tipo de retorno, responde `INTERNAL_ERROR`, porque el error es del servidor y no del cliente.

`null` no es un `int` ni un `float`. Por eso `cli.Sumar(3)`, que el proxy envía como `"params":[3,null]`, se rechaza con `INVALID_PARAMS`.

## 6. Reglas de comportamiento

1. **Una respuesta por solicitud.** El servidor responde exactamente una vez a cada solicitud que tenga un `id` válido.
2. **El orden no está garantizado.** El servidor puede responder en un orden distinto al de llegada. El cliente empareja cada respuesta con su solicitud usando el `id`.
3. **Un error no cierra la conexión.** Tras un `PARSE_ERROR`, un `METHOD_NOT_FOUND` o cualquier otro error, el servidor responde con el error y sigue atendiendo esa conexión. La única excepción es un mensaje demasiado grande (regla 7).
4. **Sólo se puede invocar lo declarado en el SDL.** La reflexión no acepta clases o métodos fuera del contrato, ni nombres internos de JavaScript como `constructor` o `__proto__`. Si un Business Object tiene métodos que no están en el SDL, no se pueden invocar desde la red.
5. **Líneas vacías.** El receptor ignora las líneas vacías.
6. **Cierre.** El cliente cierra la conexión con `disconnect()`. Si la conexión se cae, el cliente rechaza todas las solicitudes pendientes con `CONNECTION_ERROR`.
7. **Tamaño máximo.** Una línea no puede superar 1.000.000 caracteres. Si los supera, o si llegan más datos que eso sin un `\n`, el servidor responde `INVALID_REQUEST` con `id: null` y cierra la conexión. Sin este límite, un cliente podría llenar la memoria del servidor enviando datos sin terminar nunca la línea.
8. **Contrato al arrancar.** El servidor revisa al iniciar que cada clase y método del SDL exista en los Business Objects registrados, con la misma cantidad de parámetros. Si falta algo, no arranca.

## 7. Ejemplo de una sesión completa

Así se ve el flujo por el socket. `→` es lo que envía el cliente, `←` lo que responde el servidor, y cada línea termina en `\n`.

```
→ {"id":1,"nameObject":"Operaciones","nameMethod":"Sumar","params":[3,4]}
← {"id":1,"result":7}
→ {"id":2,"nameObject":"Operaciones","nameMethod":"Restar","params":[10,4]}
← {"id":2,"result":6}
→ {"id":3,"nameObject":"Message","nameMethod":"showMessage","params":["hola"]}
← {"id":3,"result":null}
→ {"id":4,"nameObject":"Operaciones","nameMethod":"Multiplicar","params":[2,3]}
← {"id":4,"error":{"code":"METHOD_NOT_FOUND","message":"La clase 'Operaciones' no tiene el método 'Multiplicar'"}}
→ {"id":5,"nameObject":"Operaciones","nameMethod":"Sumar","params":[3,"hola"]}
← {"id":5,"error":{"code":"INVALID_PARAMS","message":"El parámetro 'y' de 'Sumar' debe ser int"}}
→ esto no es json
← {"id":null,"error":{"code":"PARSE_ERROR","message":"La solicitud no es JSON válido"}}
```

```mermaid
sequenceDiagram
    participant C as Client
    participant P as ProxyOperaciones
    participant S as SocketClient
    participant SS as ServerSocket
    participant BO as Operaciones (B.O)

    C->>P: Sumar(3, 4)
    P->>S: send({nameObject, nameMethod, params})
    S->>SS: {"id":1,...,"params":[3,4]}\n
    SS->>SS: toProcess(): valida contra el SDL + reflexión
    SS->>BO: Sumar(3, 4)
    BO-->>SS: 7
    SS-->>S: {"id":1,"result":7}\n
    S-->>P: resuelve la Promise del id 1
    P-->>C: 7
```

## 8. Diferencias con el diagrama original

| En el diagrama | En este protocolo | Por qué |
|---|---|---|
| Sin `id` | Se agrega `id` | Para saber a qué solicitud corresponde cada respuesta cuando hay varias pendientes |
| La respuesta no tiene formato definido | `{id, result}` o `{id, error}` | Para distinguir un resultado de un error |
| `"sumar"` en minúscula | Nombre exacto del SDL (`"Sumar"`) | La reflexión distingue mayúsculas |
| `send()` sin retorno | `send()` retorna una Promise | Los sockets de Node son asíncronos |
| No se menciona el framing | Un JSON por línea | TCP no separa mensajes por sí solo |
