// Business Object: la lógica real. No sabe nada de red ni de JSON.
export class Operaciones {
  Sumar(x, y) {
    return x + y;
  }

  Restar(x, y) {
    return x - y;
  }

  Dividir(x, y) {
    if (y === 0) {
      throw new Error("No se puede dividir por cero");
    }
    return x / y;
  }
}
