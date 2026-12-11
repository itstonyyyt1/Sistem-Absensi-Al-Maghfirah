import { getDb } from '@/lib/db';
import { CreateQuizInput, UpdateQuizInput } from '@/validations/quiz.validation';

export type Quiz = {
  id: string;
  pertanyaan: string;
  opsiA: string;
  opsiB: string;
  opsiC: string;
  opsiD: string;
  status: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type QuizWithAnswers = Quiz & { kunci: string; pembahasan: string };

export async function getActiveQuizzes() {
  const db = getDb();
  return await db.quizzes.findMany({
    where: {
      status: 'aktif',
      deletedAt: null,
    },
    orderBy: {
      createdAt: 'asc',
    },
  });
}

export async function getActiveQuiz() {
  const quizzes = await getActiveQuizzes();

  if (quizzes.length === 0) {
    return null;
  }

  const randomIndex = Math.floor(Math.random() * quizzes.length);
  return quizzes[randomIndex];
}

/**
 * Pilih kuis aktif secara acak, aman ditampilkan ke karyawan
 * (tanpa kunci jawaban). Mengembalikan null jika tidak ada kuis aktif.
 */
export async function getRandomActiveQuizSafe() {
  const quiz = await getActiveQuiz();

  if (!quiz) {
    return null;
  }

  return {
    id: quiz.id,
    pertanyaan: quiz.pertanyaan,
    opsiA: quiz.opsiA,
    opsiB: quiz.opsiB,
    opsiC: quiz.opsiC,
    opsiD: quiz.opsiD,
    status: quiz.status,
  };
}

export async function getQuizById(id: string, includeAnswerKey = false) {
  const db = getDb();
  if (includeAnswerKey) {
    return await db.quizzes.findUnique({
      where: { id },
    });
  }

  return await db.quizzes.findUnique({
    where: { id },
    select: {
      id: true,
      pertanyaan: true,
      opsiA: true,
      opsiB: true,
      opsiC: true,
      opsiD: true,
      status: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

export async function createQuiz(data: CreateQuizInput) {
  const db = getDb();
  return await db.quizzes.create({
    data: {
      ...data,
      pembahasan: data.pembahasan ?? '',
    },
  });
}

export async function updateQuiz(id: string, data: UpdateQuizInput) {
  const db = getDb();
  return await db.quizzes.update({
    where: { id },
    data,
  });
}

export async function softDeleteQuiz(id: string) {
  const db = getDb();
  return await db.quizzes.update({
    where: { id },
    data: { deletedAt: new Date() },
  });
}

export async function getAllQuizzes(page = 1, pageSize = 10, search = '', status = '') {
  const db = getDb();
  const skip = (page - 1) * pageSize;

  const where: any = {
    deletedAt: null,
  };

  if (search) {
    where.pertanyaan = { contains: search, mode: 'insensitive' };
  }

  if (status) {
    where.status = status;
  }

  const [data, total] = await Promise.all([
    db.quizzes.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: 'desc' },
    }),
    db.quizzes.count({ where }),
  ]);

  return {
    data,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

export async function getQuizSubmissions(employeeId: string, limit = 10) {
  const db = getDb();
  return await db.quiz_submissions.findMany({
    where: {
      employeeId,
    },
    orderBy: {
      tanggal: 'desc',
    },
    take: limit,
    include: {
      quizzes: {
        select: {
          id: true,
          pertanyaan: true,
          opsiA: true,
          opsiB: true,
          opsiC: true,
          opsiD: true,
          kunci: true,
        },
      },
    },
  });
}

export async function getQuizStatistics(employeeId: string) {
  const db = getDb();
  const submissions = await getQuizSubmissions(employeeId);

  const total = submissions.length;
  const benar = submissions.filter(s => s.isBenar).length;
  const salah = total - benar;

  return {
    total,
    benar,
    salah,
    persentase: total > 0 ? ((benar / total) * 100).toFixed(2) : '0',
  };
}

export async function getAllQuizStats() {
  const db = getDb();
  const [totalQuizzes, activeQuizzes, inactiveQuizzes, totalSubmissions, correctAnswers] =
    await Promise.all([
      db.quizzes.count({ where: { deletedAt: null } }),
      db.quizzes.count({ where: { status: 'aktif', deletedAt: null } }),
      db.quizzes.count({ where: { status: 'tidak_aktif', deletedAt: null } }),
      db.quiz_submissions.count(),
      db.quiz_submissions.count({ where: { isBenar: true } }),
    ]);

  return {
    totalQuizzes,
    activeQuizzes,
    inactiveQuizzes,
    totalSubmissions,
    correctAnswers,
    wrongAnswers: totalSubmissions - correctAnswers,
  };
}

export interface QuizSubmissionHistory {
  id: string;
  nama: string;
  tanggal: string;
  soal: string;
  jawaban: string;
  isBenar: boolean;
}

export async function getAllQuizSubmissionsHistory(
  page = 1,
  pageSize = 10,
  search = ''
): Promise<{ data: QuizSubmissionHistory[]; total: number; totalPages: number }> {
  const db = getDb();
  const skip = (page - 1) * pageSize;

  const where: any = {
    quizzes: {
      deletedAt: null,
    },
  };

  if (search) {
    where.employees = {
      name: { contains: search, mode: 'insensitive' },
    };
    where.OR = [
      { quizzes: { pertanyaan: { contains: search, mode: 'insensitive' } } },
      { soal: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [data, total] = await Promise.all([
    db.quiz_submissions.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { tanggal: 'desc' },
      include: {
        quizzes: {
          select: {
            pertanyaan: true,
          },
        },
        employees: {
          select: {
            name: true,
          },
        },
      },
    }),
    db.quiz_submissions.count({ where }),
  ]);

  const formattedData: QuizSubmissionHistory[] = data.map((s) => ({
    id: s.id,
    nama: s.employees.name,
    tanggal: new Date(s.tanggal).toLocaleDateString('id-ID'),
    soal: s.quizzes.pertanyaan,
    jawaban: s.jawaban,
    isBenar: s.isBenar,
  }));

  return {
    data: formattedData,
    total,
    totalPages: Math.ceil(total / pageSize),
  };
}