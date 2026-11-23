// Business Object: muestra el mensaje en la consola del servidor.
// No retorna nada, así que el cliente recibe "result": null.
export class Message {
  showMessage(m) {
    console.log(`[Message] ${m}`);
  }
}
