// Business Object: conversión de unidades.
const redondear = (valor) => Math.round(valor * 100) / 100;

export class Conversor {
  celsiusAFahrenheit(c) {
    return redondear((c * 9) / 5 + 32);
  }

  kilometrosAMillas(km) {
    if (km < 0) throw new Error("La distancia no puede ser negativa");
    return redondear(km * 0.621371);
  }
}
