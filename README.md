# Refri y despensa

App web para saber qué hay en casa, qué vence y qué falta comprar. La web vive en GitHub Pages y los datos en una hoja de **Google Sheets** (se descarga como Excel desde **Archivo > Descargar**).

- `index.html`: la app completa.
- `Codigo.gs`: el script de Google que guarda los datos en la hoja.
- `manifest.webmanifest`, `sw.js` e íconos: permiten instalarla en el celular, abrirla sin internet y recibir avisos.

Este repositorio es público, pero **no contiene alimentos, clave ni URL del script**. No subas aquí tu `Codigo.gs` con la clave puesta.

## Conectarla a Google Sheets

### 1. Crear la hoja y el script
1. Crea una hoja en https://sheets.new (por ejemplo, "Refri y despensa").
2. Abre **Extensiones > Apps Script**, borra lo que aparece y pega todo `Codigo.gs`.
3. Cambia `CAMBIA-ESTA-CLAVE` por una clave larga. Mientras no la cambies, el script no guarda nada.
4. Guarda.

### 2. Publicar el script
1. **Implementar > Nueva implementación**, engranaje, **Aplicación web**.
2. **Ejecutar como:** Yo. **Quién tiene acceso:** Cualquier persona.
3. **Implementar** y autoriza con tu cuenta. Si sale "Google no verificó esta app": **Configuración avanzada > Ir a … (no seguro)**. Es tu propio script.
4. Copia la **URL de la aplicación web** (termina en `/exec`).

"Cualquier persona" solo permite que la app hable con el script: sin la clave no muestra ni guarda nada.

### 3. Conectar cada aparato
Abre la app, toca **Conectar mi hoja** y escribe la URL y la clave. Quedan guardadas solo en ese aparato.

Para los demás, toca **Invitar** y abre ese enlace en el otro aparato: se conecta solo. El enlace incluye la clave; compártelo solo en privado.

## Instalarla en el celular
- **iPhone (Safari):** Compartir > Agregar a inicio.
- **Android (Chrome):** menú > Instalar app.

## Avisos
Desde la app instalada, toca el botón de estado (arriba a la derecha) > **Activar avisos**. Cada mañana, a partir de las 9 a. m., avisa:
- lo que vence en 2 días o menos (7 en la despensa);
- lo que llegó a su mínimo o se acabó, una sola vez por alimento.

La hora y los días se cambian al inicio de `Codigo.gs`. En iPhone requiere iOS 16.4 o más nuevo.

## Recetas con IA
La pestaña **Recetas** propone desayuno, almuerzo y cena con lo que hay en casa. Todo lo responde la IA, así que necesita una llave:
1. Consigue una llave: **OpenAI** (https://platform.openai.com/api-keys, pago por uso, aparte de ChatGPT Plus) o **Gemini** (https://aistudio.google.com/apikey, con nivel gratuito).
2. En Apps Script: **Configuración del proyecto > Propiedades del script > Agregar propiedad**. Nombre `OPENAI_KEY` o `GEMINI_KEY`, valor tu llave.
3. Ejecuta **probarIA** desde el editor y autoriza. En el registro debe salir "IA lista".

La llave se queda en tu script: nunca va en la web ni en este repositorio. A la IA se le envían tu pregunta y la lista de alimentos.

Las fotos de las recetas son de referencia: salen de [Wikimedia Commons](https://commons.wikimedia.org) y [Openverse](https://openverse.org), imágenes con licencia libre, sin llave ni costo.

## Editar en la hoja
Todo está en la pestaña **Alimentos**, una fila por alimento. Puedes corregir o agregar filas a mano: deja `id` vacío y la app lo completa. Las fechas pueden ir como `2026-12-31` o `31/12/2026`.

## Si cambias algo
- **`Codigo.gs`:** Implementar > Administrar implementaciones > lápiz > Nueva versión. La URL no cambia.
- **`index.html`:** sube el número de `VERSION` en `sw.js`.
