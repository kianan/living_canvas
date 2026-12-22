/**
 * GitHub's machines have no graphics card: the 3D scene runs in slow motion
 * there. Time limits in display tests are multiplied by this.
 */
export const PATIENCE = process.env.GITHUB_ACTIONS ? 5 : 1;

export function patient(milliseconds: number): number {
  return milliseconds * PATIENCE;
}
