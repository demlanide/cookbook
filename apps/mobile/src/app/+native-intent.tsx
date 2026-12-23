/** Widgets placed before the camera moved out of the sheet still ask for it the old way. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return /meals\/quick\?photo=1/.test(path) ? '/meals?snap=1' : path;
}
