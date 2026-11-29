// Business Object: préstamos y devoluciones.
import { libros, buscarLibro } from "./almacen.js";

export class Prestamos {
  // true si se prestó; false si ya estaba prestado
  prestar(libroId, socio) {
    const libro = buscarLibro(libroId);
    if (libro.prestadoA !== null) return false;
    libro.prestadoA = socio;
    return true;
  }

  // true si se devolvió; false si no estaba prestado
  devolver(libroId) {
    const libro = buscarLibro(libroId);
    if (libro.prestadoA === null) return false;
    libro.prestadoA = null;
    return true;
  }

  prestadosA(socio) {
    return [...libros.values()].filter((libro) => libro.prestadoA === socio).map((libro) => libro.titulo);
  }
}
