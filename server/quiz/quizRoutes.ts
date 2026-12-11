import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import { QuizError, type QuizService, type QuizUser } from './quizService';

export interface QuizRouteDeps {
  service: QuizService;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  limiter: RequestHandler;
}

const asString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

function currentUser(req: Request): QuizUser {
  const { id, name, username, role } = (req as Request & { user: QuizUser }).user;
  return { id, name, username, role };
}

/** Envuelve un handler: traduce QuizError a su código HTTP y oculta errores internos. */
function handle(fn: (req: Request, res: Response) => Promise<void> | void): RequestHandler {
  return async (req: Request, res: Response, _next: NextFunction) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      await fn(req, res);
    } catch (error) {
      if (error instanceof QuizError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      console.error('[Quiz] Error inesperado:', error);
      res.status(500).json({ error: 'Error interno en el Study Quiz.' });
    }
  };
}

/**
 * Registra las rutas del Study Quiz.
 * - Asesores y supervisores: lecciones, enviar intento, progreso propio, ranking.
 * - Solo supervisores (admin): progreso del equipo y exportación CSV.
 */
export function registerQuizRoutes(app: Express, deps: QuizRouteDeps): void {
  const { service, requireAuth, requireAdmin, limiter } = deps;

  app.get('/api/quiz/lessons', requireAuth, handle((req, res) => {
    res.json({ lessons: service.listLessons(req.query.lang) });
  }));

  // Un intento = iniciar (preguntas sin respuestas) -> responder cada pregunta -> cerrar
  app.post('/api/quiz/lessons/:lessonId/start', requireAuth, limiter, handle((req, res) => {
    res.status(201).json(service.startLesson(req.params.lessonId, currentUser(req), req.query.lang, req.query.seed));
  }));

  app.post('/api/quiz/sessions/:sessionId/answer', requireAuth, limiter, handle((req, res) => {
    res.json(service.answerQuestion(currentUser(req), req.params.sessionId, req.body, req.query.lang));
  }));

  app.post('/api/quiz/sessions/:sessionId/finish', requireAuth, limiter, handle(async (req, res) => {
    res.json(await service.finishSession(currentUser(req), req.params.sessionId));
  }));

  app.get('/api/quiz/progress/me', requireAuth, handle(async (req, res) => {
    res.json(await service.getMyProgress(currentUser(req)));
  }));

  app.get('/api/quiz/ranking', requireAuth, handle(async (req, res) => {
    res.json({ ranking: await service.getRanking(currentUser(req)) });
  }));

  const teamFilters = (req: Request) => ({
    modality: asString(req.query.modality),
    from: asString(req.query.from),
    to: asString(req.query.to),
  });

  app.get('/api/quiz/progress/team', requireAdmin, handle(async (req, res) => {
    res.json({ rows: await service.getTeamProgress(teamFilters(req)) });
  }));

  app.get('/api/quiz/progress/team.csv', requireAdmin, handle(async (req, res) => {
    const csv = await service.getTeamCsv(teamFilters(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="study-quiz-equipo.csv"');
    res.send(csv);
  }));
}
