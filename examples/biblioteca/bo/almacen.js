// Datos compartidos por los Business Objects de la biblioteca.
// No es una clase del SDL: es código común del servidor (los clientes no lo ven).
export const libros = new Map(); // id -> { id, titulo, autor, prestadoA }

let siguienteId = 1;
export const nuevoId = () => siguienteId++;

export function buscarLibro(id) {
  const libro = libros.get(id);
  if (!libro) throw new Error(`No existe el libro ${id}`);
  return libro;
}
