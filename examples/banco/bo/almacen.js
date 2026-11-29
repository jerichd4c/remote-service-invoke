// Datos compartidos por los Business Objects del banco (no es una clase del SDL).
export const cuentas = new Map(); // número -> { numero, titular, saldo }
export const movimientos = []; // { cuenta, tipo, monto, saldo }

let siguienteNumero = 1001;
export const nuevoNumero = () => siguienteNumero++;

// Redondea a 2 decimales para evitar cosas como 0.1 + 0.2 = 0.30000000000000004
export const redondear = (monto) => Math.round(monto * 100) / 100;

export function buscarCuenta(numero) {
  const cuenta = cuentas.get(numero);
  if (!cuenta) throw new Error(`No existe la cuenta ${numero}`);
  return cuenta;
}

export function validarMonto(monto) {
  if (monto <= 0) throw new Error("El monto debe ser mayor que 0");
}

export function registrar(cuenta, tipo, monto) {
  movimientos.push({ cuenta: cuenta.numero, tipo, monto, saldo: cuenta.saldo });
}
