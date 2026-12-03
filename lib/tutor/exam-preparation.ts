export function remainingExamQuestionIndexes(preparedClientIds: string[], questionCount: number) {
  const preparedCount = Math.min(new Set(preparedClientIds).size, Math.max(0, questionCount));
  return Array.from({ length: Math.max(0, questionCount - preparedCount) }, (_, index) => preparedCount + index);
}
