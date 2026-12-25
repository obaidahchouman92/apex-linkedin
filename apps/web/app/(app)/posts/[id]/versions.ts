type Version = { id: string; body: string };

/** The versions the user can switch to: each text once, without the one that is in the editor. The newest comes first. */
export function otherVersions<T extends Version>(versions: T[], inEditor: string): T[] {
  return versions.filter(({ body }, index) => body !== inEditor && versions.findIndex((other) => other.body === body) === index);
}
