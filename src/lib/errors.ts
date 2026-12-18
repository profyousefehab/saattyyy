export class AppError extends Error {}

export function getErrorMessage(error: unknown): string {
  if (error instanceof AppError) {
    return error.message;
  }

  if (error && typeof error === 'object') {
    const err = error as { name?: string; message?: string };
    switch (err.name) {
      case 'QuotaExceededError':
        return 'مساحة التخزين اتملت، فضّي شوية مساحة على جهازك';
      case 'DatabaseClosedError':
        return 'قاعدة البيانات قفلت، اقفلي التطبيق وافتحيه تاني';
      case 'ConstraintError':
        return 'حصل تعارض في البيانات، متحفظتش';
      case 'SecurityError':
        return 'المتصفح مانع التخزين على الجهاز (اقفلي وضع التصفح الخاص)';
      case 'VersionError':
        return 'إصدار قاعدة البيانات غير متوافق';
      case 'NotFoundError':
        return 'السجل المطلوب مش موجود';
      case 'TransactionInactiveError':
      case 'AbortError':
        return 'الحفظ ملحقش يكمل، حاولي تاني عشان نضمن بياناتك مظبوطة';
    }

    if (err.message && typeof err.message === 'string' && err.message.length < 120) {
      // If it has a specific message that isn't too long or cryptic
      if (/indexeddb|dexie|quota|storage/i.test(err.message)) {
        return 'معرفناش نحفظ على جهازك، جربي تاني';
      }
    }
  }

  return 'حصلت مشكلة وإحنا بنحفظ البيانات، جربي تاني';
}
