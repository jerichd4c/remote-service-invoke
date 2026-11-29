// Business Object: consulta de movimientos (sólo lectura).
import { movimientos, buscarCuenta } from "./almacen.js";

export class Auditoria {
  movimientos(numero) {
    buscarCuenta(numero);
    return movimientos.filter((m) => m.cuenta === numero);
  }

  totalOperaciones() {
    return movimientos.length;
  }
}
