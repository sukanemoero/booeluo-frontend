// The viewer requires a non-empty token, but page one has no API cursor.
const first = '@first';
export function postCursors(history: readonly string[]) {
  const current = history.at(-1);
  const previous = (index: number) => index < 0 ? null : index === 0 ? first : history[index - 1]!;
  return {
    page: history.length + 1,
    current,
    previous: previous(history.length - 1),
    viewer(token: string) {
      const index = token === first ? 0 : history.indexOf(token) + 1;
      return { cursor: token === first ? undefined : token, previous: previous(index - 1) };
    },
  };
}
