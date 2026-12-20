# Modelo local (Kaggle) — guía rápida

El chat del equipo puede responder con dos IAs:

- **Nube** (Groq): siempre disponible si hay internet.
- **Modelo local**: Qwen 3.5 35B-A3B servido con llama.cpp desde un notebook de
  Kaggle y expuesto con ngrok.

En el chat, arriba, cada persona elige **«Te responde: Nube / Modelo local»**. Cada
respuesta lleva una etiqueta (`nube` o `modelo local`) para que todo el equipo vea
cuál contestó. Si el modelo local no responde, contesta la nube y lo dice en el
mensaje: la demo nunca se queda sin respuesta.

## Cuando cambia la URL de ngrok

La URL cambia cada vez que se reinicia el notebook de Kaggle (o cuando Kaggle corta
la sesión, a las pocas horas). Para poner la nueva:

1. En Kaggle, abrí el notebook y ejecutá todas las celdas hasta que muestre la URL
   pública (algo como `https://xxxx.ngrok-free.dev`). Copiala.
2. En case-tool, entrá con la **cuenta administradora** (correo y contraseña en
   `.env.admin-local`, en la raíz del proyecto; ese archivo no se sube a git).
3. Arriba, botón de **Servicio de IA** (o `http://localhost:5173/admin/ia`).
4. Bajá hasta **Modelo local (Kaggle)**:
   - Pegá la URL en **URL del servidor**. No hace falta agregar `/v1`.
   - Tocá **Probar**: comprueba que responde y completa solo el nombre del modelo.
   - Tocá **Guardar**.
5. Listo. No hace falta reiniciar nada: la siguiente pregunta del chat ya usa la URL
   nueva.

Para dejar de usarlo, en la misma sección tocá **Quitar**: el chat vuelve a
ofrecer sólo la nube.

## Si algo falla

| Síntoma | Qué pasa | Qué hacer |
|---|---|---|
| «Probar» dice que no se pudo contactar, o responde 404 | La URL ya no existe: el notebook se apagó o se reinició | Volvé a ejecutar el notebook y pegá la URL nueva |
| Las respuestas dicen «El modelo local no respondió…» | El chat usó la nube como respaldo | Lo mismo: revisá que el notebook siga corriendo |
| «Modelo local» aparece gris en el chat | No hay URL guardada | Seguí los pasos de arriba |
| El modelo local tarda mucho | Kaggle atiende una pregunta a la vez | Preguntá de a una |

## Detalles técnicos

- La URL y el modelo se guardan en la tabla `ai_settings` (`local_base_url`,
  `local_model`).
- Al modelo local se le apaga el razonamiento (`enable_thinking: false`): con el
  razonamiento activo tardaba hasta 16 s y a veces no escribía nada.
- No se le envía la llave de Groq. Si alguna vez el servidor de Kaggle pide llave
  (llama.cpp con `--api-key`), se pone en `LOCAL_LLM_API_KEY` en `backend/.env`.
- El asistente del editor (voz, texto y foto → diagrama) sigue con Groq; el modelo
  local es para el chat del equipo.
