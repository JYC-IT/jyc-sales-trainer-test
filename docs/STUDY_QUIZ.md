# Study Quiz (JYC Medical)

Módulo de estudio estilo Duolingo, integrado en la app. Mide el avance de cada asesor y se lo muestra a los supervisores en **Administración**.

## Cómo funciona

- **Fuente única de contenido:** `server/quiz/data/jyc_medical_master_kb.json` (Base Maestra de JYC Medical). Las preguntas se **generan** desde ese archivo; no hay preguntas escritas a mano.
- **Una lección por modalidad** (11), de hasta 8 preguntas. Tipos: por qué importa una pregunta de compra, significado de jerga, ordenar los pasos de un equipo y "¿qué Deal-Breaker falta preguntar?".
- **Idiomas:** la interfaz usa el sistema i18n existente (`src/i18n/translations.ts`). El contenido de la Base Maestra está en inglés; su traducción al español vive en `server/quiz/data/kb.es.json` (clave = hash del texto original).
- **Servidor como fuente de verdad:** el cliente nunca recibe la respuesta correcta. Cada intento es una *sesión* en el servidor: se inicia, se responde pregunta por pregunta (cada una se bloquea al responder) y se cierra. El servidor califica, mide la duración y calcula XP, racha y liga.

## Reglas de gamificación

| Regla | Valor |
|---|---|
| XP por respuesta correcta | 10 |
| Bono por lección perfecta | +20 |
| XP por lección | Solo el **primer intento del día** (hora de Bogotá) de cada lección |
| Racha | Días hábiles consecutivos con actividad (quiz **o** llamada simulada). Fines de semana y festivos colombianos no suman ni rompen la racha |
| Liga semanal | Igual que el panel actual: Bronce < 250 XP, Plata 250–499, Oro 500+ (XP de quiz + llamadas, semana lunes–domingo) |

## Actualizar el contenido

1. Reemplaza `server/quiz/data/jyc_medical_master_kb.json` (el servidor recarga el archivo al cambiar).
2. Genera las traducciones que falten (usa `GEMINI_API_KEY` del `.env`, solo traduce lo nuevo):

```powershell
npm run kb:translate
```

3. Ejecuta `npm test`: hay una prueba que falla si queda algún texto sin traducir.

## API (`/api/quiz/*`)

| Método y ruta | Rol |
|---|---|
| `GET /lessons?lang=es` | Cualquier usuario autenticado |
| `POST /lessons/:id/start` | Autenticado: crea el intento y devuelve preguntas sin respuestas |
| `POST /sessions/:id/answer` | Autenticado, dueño de la sesión |
| `POST /sessions/:id/finish` | Autenticado, dueño de la sesión |
| `GET /progress/me`, `GET /ranking` | Autenticado (solo su propio progreso; el ranking muestra nombre y XP semanal) |
| `GET /progress/team`, `GET /progress/team.csv` | **Solo `admin`** (supervisores), con filtros `modality`, `from`, `to` |

## Datos

Tablas `quiz_attempts` y `quiz_answers` (se crean solas en PostgreSQL). Sin base de datos, se usa `data/quiz.json`.

## Pruebas

```powershell
npm test               # pruebas
npm run test:coverage  # cobertura de server/quiz (umbral 80 %)
```
