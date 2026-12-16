/** Выбор формы слова по правилам русского языка: 1 заметка, 2 заметки, 5 заметок. */
export function pluralRu(count: number, one: string, few: string, many: string): string {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** «1 заметка», «2 заметки», «5 заметок» (именительный падеж). */
export const notesRu = (count: number) => `${count} ${pluralRu(count, "заметка", "заметки", "заметок")}`;
/** «1 заметку», «2 заметки», «5 заметок» (винительный падеж). */
export const notesAccRu = (count: number) => `${count} ${pluralRu(count, "заметку", "заметки", "заметок")}`;
/** «в 1 заметке», «в 5 заметках» (предложный падеж). */
export const notesPrepRu = (count: number) => `${count} ${pluralRu(count, "заметке", "заметках", "заметках")}`;
/** «из 1 заметки», «из 5 заметок» (родительный падеж). */
export const notesGenRu = (count: number) => `${count} ${pluralRu(count, "заметки", "заметок", "заметок")}`;
