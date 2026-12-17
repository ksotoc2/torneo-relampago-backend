# Backend - Campeonato Relámpago (`torneo-relampago-backend`)

API REST en **NestJS** para la gestión de campeonatos relámpago con:

- **Autenticación de administradores**: verificación de tokens de Google Sign-In (Firebase Admin SDK) contra la lista de administradores en PostgreSQL. Las rutas `GET` de torneos son públicas (solo lectura).
- **Generador inteligente de fixture (todos contra todos por bolillos)**:
  - Distribución automática y editable de partidos por jornada.
  - División automática de horarios puntuales (`10:00`, `11:00`, `12:30`, etc.) a partir de la hora de inicio y la hora estimada de finalización del último encuentro.
  - Restricciones: cada equipo juega como primer partido del día **como máximo una vez**, **sin partidos seguidos** y priorizando **al menos 2 partidos de descanso**.
- **Sorteo de equipos reales**: vinculación de `Equipo 1..N` con los equipos inscritos reales.
- **Marcadores y Tabla de Posiciones**: cálculo automático de PJ, PG, PE, PP, GF, GC, DG y Puntos.
