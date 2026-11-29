// Business Object: operaciones con texto.
export class Texto {
  mayusculas(s) {
    return s.toUpperCase();
  }

  invertir(s) {
    return [...s].reverse().join("");
  }

  contarPalabras(s) {
    const palabras = s.trim().split(/\s+/);
    return palabras[0] === "" ? 0 : palabras.length;
  }

  // Ignora mayúsculas, espacios, signos y tildes: "Anita lava la tina" es palíndromo
  esPalindromo(s) {
    const limpio = s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9ñ]/g, "");
    return limpio.length > 0 && limpio === [...limpio].reverse().join("");
  }
}
