// Business Object: catálogo de libros.
import { libros, nuevoId } from "./almacen.js";

export class Libros {
  agregar(titulo, autor) {
    if (titulo.trim() === "") throw new Error("El título no puede estar vacío");
    const id = nuevoId();
    libros.set(id, { id, titulo, autor, prestadoA: null });
    return id;
  }

  // Sin tipo de retorno en el SDL: puede devolver cualquier valor JSON (aquí, un arreglo)
  buscarPorAutor(autor) {
    const buscado = autor.toLowerCase();
    return [...libros.values()]
      .filter((libro) => libro.autor.toLowerCase().includes(buscado))
      .map(({ id, titulo, autor, prestadoA }) => ({ id, titulo, autor, disponible: prestadoA === null }));
  }

  disponibles() {
    return [...libros.values()].filter((libro) => libro.prestadoA === null).length;
  }
}
