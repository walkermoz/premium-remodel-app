type VersionedPaperwork = {
  id: string;
  status: string;
  supersedesId?: string;
  configuration: { documentKind: string };
};

/** Input is newest first. Keep one current MSA/quote; retain independent custom forms. */
export function groupPaperworkVersions<T extends VersionedPaperwork>(
  documents: T[],
) {
  const byId = new Map(documents.map((document) => [document.id, document]));
  const replaced = new Set<string>();
  for (const document of documents.filter(
    (document) => document.status !== "void",
  )) {
    const visited = new Set([document.id]);
    let previous = document.supersedesId;
    while (previous && !visited.has(previous)) {
      visited.add(previous);
      replaced.add(previous);
      previous = byId.get(previous)?.supersedesId;
    }
  }
  const seenBuiltins = new Set<string>();
  const current: T[] = [];
  const history: T[] = [];
  for (const document of documents) {
    const kind = document.configuration.documentKind;
    const builtin = kind === "premium_msa" || kind === "current_quote";
    if (
      document.status === "void" ||
      replaced.has(document.id) ||
      (builtin && seenBuiltins.has(kind))
    )
      history.push(document);
    else {
      current.push(document);
      if (builtin) seenBuiltins.add(kind);
    }
  }
  return { current, history };
}
