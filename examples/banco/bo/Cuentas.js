// Business Object: cuentas bancarias.
import { cuentas, nuevoNumero, redondear, buscarCuenta, validarMonto, registrar } from "./almacen.js";

export class Cuentas {
  abrir(titular, saldoInicial) {
    if (saldoInicial < 0) throw new Error("El saldo inicial no puede ser negativo");
    const cuenta = { numero: nuevoNumero(), titular, saldo: redondear(saldoInicial) };
    cuentas.set(cuenta.numero, cuenta);
    registrar(cuenta, "apertura", cuenta.saldo);
    return cuenta.numero;
  }

  depositar(numero, monto) {
    validarMonto(monto);
    const cuenta = buscarCuenta(numero);
    cuenta.saldo = redondear(cuenta.saldo + monto);
    registrar(cuenta, "depósito", monto);
    return cuenta.saldo;
  }

  retirar(numero, monto) {
    validarMonto(monto);
    const cuenta = buscarCuenta(numero);
    if (monto > cuenta.saldo) {
      throw new Error(`Saldo insuficiente: la cuenta ${numero} tiene ${cuenta.saldo}`);
    }
    cuenta.saldo = redondear(cuenta.saldo - monto);
    registrar(cuenta, "retiro", monto);
    return cuenta.saldo;
  }

  // void en el SDL: no retorna nada (el cliente recibe null)
  transferir(origen, destino, monto) {
    if (origen === destino) throw new Error("La cuenta de origen y la de destino son la misma");
    buscarCuenta(destino); // validar el destino antes de tocar el origen
    this.retirar(origen, monto);
    this.depositar(destino, monto);
  }

  saldo(numero) {
    return buscarCuenta(numero).saldo;
  }
}
