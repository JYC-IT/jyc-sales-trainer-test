import { getAuthHeaders } from '../services/api';

export type QuizQuestionType = 'mcq-why' | 'mcq-jargon' | 'deal-breaker' | 'order';
export type LeagueId = 'bronce' | 'plata' | 'oro';

export interface QuizOption {
  id: string;
  text: string;
}

export interface QuizQuestionPublic {
  id: string;
  type: QuizQuestionType;
  modalityId: string;
  subject: string;
  askedCategories: string[];
  options: QuizOption[]; // opciones (opción única) o pasos a ordenar
  buyerType: string;
}

export interface LessonSummary {
  id: string;
  name: string;
  fullName: string;
  tagline: string;
  accent: string;
  questionCount: number;
}

export interface StartedLesson {
  sessionId: string;
  lesson: Omit<LessonSummary, 'questionCount'>;
  questions: QuizQuestionPublic[];
}

export interface GradedAnswer {
  questionId: string;
  correct: boolean;
  correctOptionId?: string;
  correctOrder?: string[];
  explanation: string;
}

export interface RankingEntry {
  rank: number;
  name: string;
  weeklyXP: number;
  league: LeagueId;
  isMe: boolean;
}

export interface UserStats {
  streak: number;
  activeToday: boolean;
  weeklyXP: number;
  league: LeagueId;
}

export interface AttemptResult extends UserStats {
  attemptId: string;
  score: number;
  total: number;
  accuracy: number;
  xpEarned: number;
  xpReason: 'ok' | 'invalid' | 'repeat';
  results: GradedAnswer[];
  ranking: RankingEntry[];
}

export interface MyProgress extends UserStats {
  lessonsCompleted: number;
  attempts: number;
  accuracy: number;
  lastAttemptAt: number | null;
  quizXP: number;
  perLesson: { lessonId: string; attempts: number; bestScore: number; total: number }[];
}

export interface TeamRow extends UserStats {
  userId: string;
  name: string;
  username: string;
  lessonsCompleted: number;
  attempts: number;
  accuracy: number;
  lastAttemptAt: number | null;
  quizXP: number;
}

export interface TeamFilters {
  modality?: string;
  from?: string;
  to?: string;
}

export type AnswerPayload = { questionId: string; selectedOptionId?: string; order?: string[] };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', headers: getAuthHeaders(), ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Error ${res.status}`);
  return data as T;
}

const query = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => value && search.set(key, value));
  const text = search.toString();
  return text ? `?${text}` : '';
};

export const quizApi = {
  listLessons: (lang: string) => request<{ lessons: LessonSummary[] }>(`/api/quiz/lessons${query({ lang })}`).then((r) => r.lessons),

  startLesson: (lessonId: string, lang: string) =>
    request<StartedLesson>(`/api/quiz/lessons/${encodeURIComponent(lessonId)}/start${query({ lang })}`, { method: 'POST', body: '{}' }),

  answer: (sessionId: string, payload: AnswerPayload, lang: string) =>
    request<GradedAnswer>(`/api/quiz/sessions/${encodeURIComponent(sessionId)}/answer${query({ lang })}`, { method: 'POST', body: JSON.stringify(payload) }),

  finish: (sessionId: string) =>
    request<AttemptResult>(`/api/quiz/sessions/${encodeURIComponent(sessionId)}/finish`, { method: 'POST', body: '{}' }),

  myProgress: () => request<MyProgress>('/api/quiz/progress/me'),

  teamProgress: (filters: TeamFilters) => request<{ rows: TeamRow[] }>(`/api/quiz/progress/team${query({ ...filters })}`).then((r) => r.rows),

  /** Descarga el CSV con la sesión actual (cabecera Bearer o cookie). */
  async downloadTeamCsv(filters: TeamFilters): Promise<void> {
    const res = await fetch(`/api/quiz/progress/team.csv${query({ ...filters })}`, { credentials: 'same-origin', headers: getAuthHeaders() });
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || `Error ${res.status}`);
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'study-quiz-equipo.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
